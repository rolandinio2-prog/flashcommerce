import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../../core/database/database.service';
import type { StaffSessionPrincipal } from '../../core/staff/staff.types';
import { PlatformCommissionsService } from '../../platform/platform-commissions.service';
import {
  addDays,
  daysBetween,
  extendPaidUntil,
  GRACE_DAYS,
  subscriptionState,
  todayIn,
} from '../../platform/billing-rules';
import { Mailer } from '../../signup/mailer';
import { isPaymentTestStore } from '../admin-dev-qr-payment.service';
import { BcpQrProvider } from '../bcp-qr.provider';
import { MockQrProvider } from '../mock-qr.provider';
import type { PaymentProvider } from '../payment-provider';
import { confirmedPaidAt } from '../payment-shared';

const ALL_PRODUCTS = ['COMMERCE', 'DELIVERY', 'LIVE'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QR_MINUTES = 15;
/** How long a QR that was not paid is asked about; the bank closes it minutes after it expires. */
const RECOVERY_WINDOW = "interval '2 days'";
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/**
 * V6: moving up to a pricier plan while the store is paid. It pays the price difference for every day
 * already paid (today included), also when it paid several months ahead, and the new plan is active at
 * once; paid_until does not move. Each day costs its share of its own calendar month, so a full month
 * is always the full difference. `monthDays` is the length of the calendar month of today.
 */
export function upgradeQuote(
  currentPrice: number,
  newPrice: number,
  paidUntil: string,
  today: string,
) {
  if (newPrice <= currentPrice || paidUntil < today) return null;
  const [y, m, d] = today.split('-').map(Number);
  const monthDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const daysLeft = daysBetween(today, paidUntil) + 1;
  const [endY, endM, endD] = paidUntil.split('-').map(Number);
  const endMonthDays = new Date(Date.UTC(endY, endM, 0)).getUTCDate();
  // Whole months between both dates, plus the paid part of the last month, minus the days before today.
  const months =
    (endY - y) * 12 + endM - m + endD / endMonthDays - (d - 1) / monthDays;
  const amount = Math.round((newPrice - currentPrice) * months * 100) / 100;
  return amount > 0
    ? {
        amount,
        daysLeft,
        monthDays,
        difference: newPrice - currentPrice,
        from: today,
        to: paidUntil,
      }
    : null;
}

type Plan = {
  code: string;
  name: string;
  description: string;
  monthlyPrice: number;
  /** Products the plan brings (COMMERCE, DELIVERY, LIVE): Mi plan offers the drivers by product, never by code. */
  products: string[];
  /** E6: STORE or FLEET. A business only sees and moves between plans of its kind. */
  kind: string;
  /** E6: the most drivers (active plus invited) the plan allows; null = no cap. */
  maxDrivers: number | null;
};

export interface PlanPaymentView {
  id: string;
  status: 'CREATED' | 'PAID' | 'EXPIRED' | 'CANCELLED';
  planName: string;
  amount: number;
  periodFrom: string;
  periodTo: string;
  qrPayload: string | null;
  qrContentType: string | null;
  qrMimeType: string | null;
  expiresAt: string;
  paidAt: string | null;
  email: string | null;
  /** V6: MONTH pays one month; UPGRADE pays the difference for the days left of the paid month. */
  kind: 'MONTH' | 'UPGRADE';
}

interface PlanPaymentRow {
  id: string;
  status: PlanPaymentView['status'];
  plan_code: string;
  amount: string;
  period_from: string;
  period_to: string;
  qr_payload: string | null;
  qr_content_type: string | null;
  qr_mime_type: string | null;
  expires_at: string;
  paid_at: string | null;
  provider: string;
  provider_payment_id: string | null;
  /** The provider said the QR can no longer be paid; until then a closed one may still turn out paid. */
  provider_closed_at: string | null;
  plan_name: string;
  email: string | null;
  kind: 'MONTH' | 'UPGRADE';
}

/**
 * The plan a payment is for: an upgrade names it; without a name (one month, or an older page) it is
 * the plan chosen for the next payment, or the current one.
 */
export function paymentPlanCode(
  body: unknown,
  current: string,
  next: string | null,
) {
  const b = (body ?? {}) as { upgrade?: unknown; plan?: unknown };
  return (b.upgrade === true && str(b.plan)) || next || current;
}

/**
 * A4 «Mi plan»: the seller sees the plan and the trial, changes plan (applied at once while nothing
 * was paid, otherwise from the next payment) and pays one month with a FastPay QR. The payment is
 * confirmed by asking the provider while the payment screen waits, and by PlanPaymentRecoveryService when
 * nobody is waiting (screen closed, QR expired or replaced); once PAID it extends paid_until
 * exactly like a payment recorded in the platform console.
 */
@Injectable()
export class SellerPlanService {
  private readonly logger = new Logger(SellerPlanService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
    private readonly mock: MockQrProvider,
    private readonly bcp: BcpQrProvider,
    private readonly mailer: Mailer,
  ) {}

  private provider(): PaymentProvider {
    const name = String(this.config.get<string>('PAYMENT_PROVIDER') ?? '')
      .trim()
      .toUpperCase();
    if (name === 'MOCK') return this.mock;
    if (name === 'BCP_QR') return this.bcp;
    throw new ConflictException('El pago con QR no está disponible ahora.');
  }

  private async plans(): Promise<Plan[]> {
    const r = await this.db.query<{
      code: string;
      name: string;
      description: string;
      monthly_price: string;
      products: string[] | null;
      kind: string;
      max_drivers: number | null;
    }>(
      'select code, name, description, monthly_price::text, products, kind, max_drivers from public.platform_plans order by sort',
    );
    return r.rows.map((p) => ({
      kind: p.kind,
      maxDrivers: p.max_drivers,
      code: p.code,
      name: p.name,
      description: p.description,
      monthlyPrice: Number(p.monthly_price),
      products: p.products ?? [],
    }));
  }

  /** E6: the drivers a business has against its plan (active plus invited). */
  private async driverRoom(tenantId: string) {
    const r = await this.db.query<{ used: number }>(
      'select used from public.tenant_driver_room_v1($1::uuid)',
      [tenantId],
    );
    return r.rows[0]?.used ?? 0;
  }

  /** E6: a plan of another kind, or one too small for the drivers the fleet has, cannot be chosen. */
  private async assertPlanFits(
    tenantId: string,
    current: Plan | undefined,
    plan: Plan,
  ) {
    if (current && current.kind !== plan.kind)
      throw new BadRequestException('Elige un plan de la lista.');
    if (plan.maxDrivers === null) return;
    const used = await this.driverRoom(tenantId);
    if (used > plan.maxDrivers)
      throw new ConflictException(
        `Tu flota tiene ${used} repartidores, contando las invitaciones. ${plan.name} permite hasta ${plan.maxDrivers}. Retira repartidores o cancela invitaciones antes de cambiar.`,
      );
  }

  async get(staff: StaffSessionPrincipal) {
    const [allPlans, sub, payments, tenant, drivers] = await Promise.all([
      this.plans(),
      this.db.query<{
        paid_until: string;
        plan_code: string | null;
        next_plan_code: string | null;
        paid: boolean;
      }>(
        `select ts.paid_until::text, ts.plan_code, ts.next_plan_code,
                exists (select 1 from public.tenant_subscription_payments p
                         where p.tenant_id = ts.tenant_id and p.voided_at is null) as paid
           from public.tenant_subscriptions ts where ts.tenant_id = $1::uuid`,
        [staff.tenantId],
      ),
      this.db.query<{ amount: string; paid_at: string; plan_code: string }>(
        `select amount::text, paid_at::text, plan_code from public.tenant_plan_payments
          where tenant_id = $1::uuid and status = 'PAID' order by paid_at desc limit 12`,
        [staff.tenantId],
      ),
      this.db.query<{ status: string }>(
        'select status from public.tenants where id = $1::uuid',
        [staff.tenantId],
      ),
      this.driverRoom(staff.tenantId),
    ]);
    const s = sub.rows[0];
    if (!s?.plan_code)
      throw new NotFoundException(
        'Tu tienda no tiene un plan. Escríbenos para revisarlo.',
      );
    const kind = allPlans.find((p) => p.code === s.plan_code)?.kind ?? 'STORE';
    const plans = allPlans.filter((p) => p.kind === kind);
    const today = todayIn();
    const state = subscriptionState(s.paid_until, today).state;
    const current = plans.find((p) => p.code === s.plan_code);
    // V6: pricier plans the store can move up to today by paying the difference.
    const upgrades: Record<string, ReturnType<typeof upgradeQuote>> = {};
    if (s.paid && current)
      for (const p of plans) {
        const q = upgradeQuote(
          current.monthlyPrice,
          p.monthlyPrice,
          s.paid_until,
          today,
        );
        if (q) upgrades[p.code] = q;
      }
    return {
      plans,
      upgrades,
      planCode: s.plan_code,
      nextPlanCode: s.next_plan_code,
      /** E6: drivers counted against the plan (active plus invited). */
      drivers,
      paidUntil: s.paid_until,
      trial: !s.paid,
      state: tenant.rows[0]?.status === 'SUSPENDED' ? 'SUSPENDED' : state,
      nextPeriod: this.period(s.paid_until, today),
      canSimulatePayment: await this.devTools(staff.tenantId),
      payments: payments.rows.map((p) => ({
        amount: Number(p.amount),
        paidAt: p.paid_at,
        planName:
          plans.find((x) => x.code === p.plan_code)?.name ?? p.plan_code,
      })),
    };
  }

  /** The month a payment made today covers. */
  private period(paidUntil: string, today: string) {
    const to = extendPaidUntil(paidUntil, today, 1);
    const from = paidUntil >= today ? addDays(paidUntil, 1) : today;
    return { from, to };
  }

  async changePlan(staff: StaffSessionPrincipal, body: unknown) {
    const code = str((body as { plan?: unknown })?.plan);
    const plans = await this.plans();
    const plan = plans.find((p) => p.code === code);
    if (!plan) throw new BadRequestException('Elige un plan de la lista.');
    const currentCode = await this.db.query<{ plan_code: string }>(
      'select plan_code from public.tenant_subscriptions where tenant_id = $1::uuid',
      [staff.tenantId],
    );
    await this.assertPlanFits(
      staff.tenantId,
      plans.find((p) => p.code === currentCode.rows[0]?.plan_code),
      plan,
    );
    await this.db.withTransaction(async (client) => {
      const s = await client.query<{ plan_code: string; paid: boolean }>(
        `select ts.plan_code, exists (select 1 from public.tenant_subscription_payments p
                 where p.tenant_id = ts.tenant_id and p.voided_at is null) as paid
           from public.tenant_subscriptions ts where ts.tenant_id = $1::uuid for update`,
        [staff.tenantId],
      );
      const row = s.rows[0];
      if (!row?.plan_code)
        throw new NotFoundException('Tu tienda no tiene un plan.');
      if (row.paid) {
        // Already paying: the new plan and price start with the next payment.
        await client.query(
          'update public.tenant_subscriptions set next_plan_code = $2, updated_at = now() where tenant_id = $1::uuid',
          [staff.tenantId, code === row.plan_code ? null : code],
        );
      } else {
        // Still in the free trial: the plan changes now.
        await this.applyPlan(client, staff.tenantId, plan);
      }
      await client.query(
        `insert into public.platform_audit_events (actor_user_id, action, tenant_id, details)
         values (null, 'TENANT_PLAN_CHANGED', $1::uuid, $2::jsonb)`,
        [
          staff.tenantId,
          JSON.stringify({
            from: row.plan_code,
            to: code,
            when: row.paid ? 'NEXT_PAYMENT' : 'NOW',
            staffUserId: staff.userId,
          }),
        ],
      );
    });
    return this.get(staff);
  }

  private async applyPlan(client: PoolClient, tenantId: string, plan: Plan) {
    const products = await client.query<{ products: string[] }>(
      'select products from public.platform_plans where code = $1',
      [plan.code],
    );
    for (const p of ALL_PRODUCTS)
      await client.query(
        `insert into public.tenant_products (tenant_id, product, status) values ($1::uuid,$2,$3)
         on conflict (tenant_id, product) do update set status = excluded.status, updated_at = now()`,
        [
          tenantId,
          p,
          products.rows[0].products.includes(p) ? 'ACTIVE' : 'INACTIVE',
        ],
      );
    await client.query(
      `update public.tenant_subscriptions set plan_code = $2, next_plan_code = null,
         monthly_price_override = $3, updated_at = now() where tenant_id = $1::uuid`,
      [tenantId, plan.code, plan.monthlyPrice],
    );
  }

  /**
   * Opens (or returns the open) QR for one month of the plan that the payment will activate.
   * An upgrade names its plan in `plan`: nothing changes in the subscription until it is paid.
   */
  async createPayment(
    staff: StaffSessionPrincipal,
    body: unknown,
  ): Promise<PlanPaymentView> {
    const provider = this.provider();
    const phoneInput = str((body as { phone?: unknown })?.phone).trim();
    // V6: «Pagar … y activar» pays only the difference for the days left; otherwise one month.
    const wantUpgrade = (body as { upgrade?: unknown })?.upgrade === true;
    const kind = wantUpgrade ? 'UPGRADE' : 'MONTH';
    const info = await this.db.query<{
      paid_until: string;
      plan_code: string;
      next_plan_code: string | null;
      phone: string | null;
      branch_name: string | null;
    }>(
      `select ts.paid_until::text, ts.plan_code, ts.next_plan_code,
              nullif(u.phone, '') as phone, b.name as branch_name
         from public.tenant_subscriptions ts
         left join public.staff_users u on u.id = $2::uuid
         left join public.branches b on b.tenant_id = ts.tenant_id and b.id = $3::uuid
        where ts.tenant_id = $1::uuid`,
      [staff.tenantId, staff.userId, staff.branchId],
    );
    const s = info.rows[0];
    if (!s?.plan_code)
      throw new NotFoundException('Tu tienda no tiene un plan.');
    const allPlans = await this.plans();
    const planCode = paymentPlanCode(body, s.plan_code, s.next_plan_code);
    const plan = allPlans.find((p) => p.code === planCode);
    if (!plan) throw new BadRequestException('Elige un plan de la lista.');
    await this.assertPlanFits(
      staff.tenantId,
      allPlans.find((p) => p.code === s.plan_code),
      plan,
    );

    // The open QR is reused only for the same plan and kind of payment; another one is closed. First the
    // provider is asked about every QR it may still have collected, so the store never pays twice.
    const previous = await this.db.query<{
      id: string;
      kind: string;
      plan_code: string;
    }>(
      `select id::text, kind, plan_code from public.tenant_plan_payments
        where tenant_id = $1::uuid
          and (status = 'CREATED'
               or (status <> 'PAID' and provider_closed_at is null and provider_payment_id is not null
                   and created_at > now() - ${RECOVERY_WINDOW}))
        order by created_at desc limit 3`,
      [staff.tenantId],
    );
    for (const p of previous.rows) {
      const view = await this.payment(staff, p.id);
      if (view.status === 'PAID') return view;
      if (view.status !== 'CREATED') continue;
      if (p.kind === kind && p.plan_code === plan.code) return view;
      await this.replace(p.id, provider);
    }

    const current = allPlans.find((p) => p.code === s.plan_code)!;
    const paid = await this.db.query<{ paid: boolean }>(
      'select exists (select 1 from public.tenant_subscription_payments where tenant_id=$1::uuid and voided_at is null) as paid',
      [staff.tenantId],
    );
    const upgrade =
      wantUpgrade && paid.rows[0]?.paid
        ? upgradeQuote(
            current.monthlyPrice,
            plan.monthlyPrice,
            s.paid_until,
            todayIn(),
          )
        : null;
    if (wantUpgrade && !upgrade)
      throw new BadRequestException(
        'Elige primero el plan al que subes; si tu mes ya venció, paga el mes del plan nuevo.',
      );
    const phone = phoneInput || s.phone || '';
    if (
      provider.name === 'BCP_QR' &&
      !/^[0-9]{7,15}$/.test(phone.replace(/\D/g, ''))
    )
      throw new BadRequestException(
        'Escribe tu número de celular para generar el QR.',
      );
    const period = upgrade
      ? { from: upgrade.from, to: upgrade.to }
      : this.period(s.paid_until, todayIn());
    const amount = upgrade ? upgrade.amount : plan.monthlyPrice;
    const expiresAt = new Date(Date.now() + QR_MINUTES * 60_000);
    const reference = `PLAN-${randomBytes(6).toString('hex').toUpperCase()}`;
    const created = await this.db.query<{ id: string }>(
      `insert into public.tenant_plan_payments
         (tenant_id, plan_code, amount, period_from, period_to, provider, external_reference, expires_at, created_by_staff_user_id, kind)
       values ($1::uuid,$2,$3,$4::date,$5::date,$6,$7,$8,$9::uuid,$10)
       on conflict (tenant_id) where status = 'CREATED' do nothing
       returning id::text`,
      [
        staff.tenantId,
        plan.code,
        amount,
        period.from,
        period.to,
        provider.name,
        reference,
        expiresAt,
        staff.userId,
        upgrade ? 'UPGRADE' : 'MONTH',
      ],
    );
    if (!created.rows[0]) {
      // An expired QR is still open: close it and try again.
      await this.db.query(
        `update public.tenant_plan_payments set status = 'EXPIRED'
          where tenant_id = $1::uuid and status = 'CREATED' and expires_at <= now()`,
        [staff.tenantId],
      );
      return this.createPayment(staff, body);
    }
    const id = created.rows[0].id;
    try {
      const qr = await provider.createQrPayment({
        paymentId: id,
        orderId: id,
        externalReference: reference,
        amount: amount.toFixed(2),
        currency: 'BOB',
        customerPhone: phone || null,
        branchOffice: s.branch_name ?? 'FastPay',
        expiresAt,
      });
      await this.db.query(
        `update public.tenant_plan_payments set provider_payment_id = $2, qr_payload = $3,
           qr_content_type = $4, qr_mime_type = $5, expires_at = $6 where id = $1::uuid`,
        [
          id,
          qr.providerPaymentId,
          qr.qrPayload,
          qr.qrContentType,
          qr.qrMimeType,
          qr.expiresAt,
        ],
      );
    } catch (e) {
      await this.db.query(
        "update public.tenant_plan_payments set status = 'CANCELLED' where id = $1::uuid",
        [id],
      );
      throw e;
    }
    return this.payment(staff, id);
  }

  /** Closes an open QR that another one replaces, here and at the bank, so only one can be paid. */
  private async replace(id: string, provider: PaymentProvider) {
    const r = await this.db.query<{ provider_payment_id: string | null }>(
      `update public.tenant_plan_payments set status = 'CANCELLED'
        where id = $1::uuid and status = 'CREATED' returning provider_payment_id`,
      [id],
    );
    const providerPaymentId = r.rows[0]?.provider_payment_id;
    if (!providerPaymentId) return;
    try {
      await provider.cancelQrPayment({
        providerPaymentId,
        reason: 'Reemplazado por otro pago del plan',
      });
      await this.db.query(
        "update public.tenant_plan_payments set provider_closed_at = now() where id = $1::uuid and status <> 'PAID'",
        [id],
      );
    } catch (e) {
      // It may still be paid: the recovery job keeps asking about it.
      this.logger.warn(
        `PLAN_PAYMENT_CANCEL_FAILED payment=${id} ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /**
   * Asks the provider about a payment that is not PAID yet and applies the answer. A QR whose time passed
   * is shown as expired, but it stays unsettled (and is asked again) until the provider says it can no
   * longer be paid.
   */
  private async settle(row: PlanPaymentRow) {
    if (row.status === 'PAID' || row.provider_closed_at) return;
    if (!row.provider_payment_id) return;
    let closed = false;
    try {
      const provider = this.provider();
      if (provider.name === row.provider) {
        const st = await provider.getPaymentStatus(row.provider_payment_id);
        if (st.status === 'PAID') {
          await this.markPaid(
            row.id,
            confirmedPaidAt(st.paidAt, row.expires_at),
          );
          return;
        }
        closed = st.status === 'EXPIRED' || st.status === 'CANCELLED';
      }
    } catch (e) {
      this.logger.warn(
        `PLAN_PAYMENT_STATUS_FAILED payment=${row.id} ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    if (new Date(row.expires_at) > new Date()) return;
    await this.db.query(
      `update public.tenant_plan_payments
          set status = case when status = 'CREATED' then 'EXPIRED' else status end,
              provider_closed_at = case when $2::boolean then now() else provider_closed_at end
        where id = $1::uuid and status <> 'PAID'`,
      [row.id, closed],
    );
  }

  /**
   * Payments nobody is waiting for: paid after the screen was closed or the QR expired. Rows are claimed
   * in one statement, so two API instances never ask about the same one, and the bank is asked outside
   * any transaction.
   */
  async recoverUnsettled(limit = 10): Promise<number> {
    const name = String(this.config.get<string>('PAYMENT_PROVIDER') ?? '');
    if (name.trim().toUpperCase() !== 'BCP_QR') return 0;
    const claimed = await this.db.query<{ id: string; tenant_id: string }>(
      `update public.tenant_plan_payments p set provider_checked_at = now()
         from (select id from public.tenant_plan_payments
                where status <> 'PAID' and provider_closed_at is null and provider_payment_id is not null
                  and provider = 'BCP_QR' and created_at > now() - ${RECOVERY_WINDOW}
                  and (provider_checked_at is null or provider_checked_at < now() - interval '50 seconds')
                order by provider_checked_at nulls first, created_at
                limit $1 for update skip locked) x
        where p.id = x.id returning p.id::text, p.tenant_id::text`,
      [limit],
    );
    let paid = 0;
    for (const x of claimed.rows) {
      await this.settle(await this.loadPayment(x.tenant_id, x.id));
      if ((await this.loadPayment(x.tenant_id, x.id)).status === 'PAID') paid++;
    }
    return paid;
  }

  /** The payment screen polls this; it asks the provider until the payment is settled. */
  async payment(
    staff: StaffSessionPrincipal,
    id: string,
  ): Promise<PlanPaymentView> {
    if (!UUID.test(id)) throw new NotFoundException('Pago no encontrado.');
    await this.settle(await this.loadPayment(staff.tenantId, id));
    return this.view(await this.loadPayment(staff.tenantId, id));
  }

  /** The sandbox never pays, so the dev tools mark the QR as paid: only for test stores, like the orders' ones. */
  private async devTools(tenantId: string) {
    const env = String(this.config.get<string>('BCP_QR_ENVIRONMENT') ?? '')
      .trim()
      .toLowerCase();
    const tools =
      String(this.config.get<string>('PAYMENT_DEV_TOOLS_ENABLED') ?? '')
        .trim()
        .toLowerCase() === 'true';
    return (
      tools &&
      env === 'sandbox' &&
      (await isPaymentTestStore(this.db, this.config, tenantId))
    );
  }

  async simulatePaid(staff: StaffSessionPrincipal, id: string) {
    if (!(await this.devTools(staff.tenantId)))
      throw new NotFoundException('Development payment tools are unavailable');
    const row = await this.loadPayment(staff.tenantId, id);
    if (row.status === 'CREATED') await this.markPaid(id, new Date());
    return this.payment(staff, id);
  }

  /** Records the payment once, also when the QR was already closed here: the money arrived. */
  private async markPaid(id: string, paidAt: Date) {
    const plans = await this.plans();
    const result = await this.db.withTransaction(async (client) => {
      const p = await client.query<{
        tenant_id: string;
        plan_code: string;
        amount: string;
        external_reference: string;
        status: string;
        kind: 'MONTH' | 'UPGRADE';
      }>(
        `select tenant_id::text, plan_code, amount::text, external_reference, status, kind
           from public.tenant_plan_payments where id = $1::uuid for update`,
        [id],
      );
      const pay = p.rows[0];
      if (!pay || pay.status === 'PAID') return null;
      // The store already paid a newer QR: this money counts, but the plan it chose last stays.
      const superseded = await client.query<{ newer: boolean }>(
        `select exists (select 1 from public.tenant_plan_payments o
                  join public.tenant_plan_payments me on me.id = $1::uuid
                 where o.tenant_id = me.tenant_id and o.status = 'PAID' and o.created_at > me.created_at) as newer`,
        [id],
      );
      const keepPlan = superseded.rows[0]?.newer === true;
      const s = await client.query<{ paid_until: string; plan_code: string }>(
        'select paid_until::text, plan_code from public.tenant_subscriptions where tenant_id = $1::uuid for update',
        [pay.tenant_id],
      );
      const today = todayIn();
      const before = s.rows[0].paid_until;
      // An upgrade pays the days left of the month already paid: the date does not move.
      const upgrade = pay.kind === 'UPGRADE';
      const after = upgrade ? before : extendPaidUntil(before, today, 1);
      const sp = await client.query<{ id: string }>(
        `insert into public.tenant_subscription_payments
           (tenant_id, amount, months, method, reference, paid_until_before, paid_until_after)
         values ($1::uuid,$2,$6,'QR',$3,$4::date,$5::date) returning id::text`,
        [
          pay.tenant_id,
          pay.amount,
          pay.external_reference,
          before,
          after,
          upgrade ? 0 : 1,
        ],
      );
      await client.query(
        `update public.tenant_plan_payments set status = 'PAID', paid_at = $2::timestamptz,
           subscription_payment_id = $3::uuid where id = $1::uuid`,
        [id, paidAt.toISOString(), sp.rows[0].id],
      );
      await client.query(
        'update public.tenant_subscriptions set paid_until = $2::date, updated_at = now() where tenant_id = $1::uuid',
        [pay.tenant_id, after],
      );
      if (keepPlan) {
        this.logger.error(
          `PLAN_PAYMENT_SUPERSEDED payment=${id} kind=${pay.kind}: paid after a newer one, check if it must be returned`,
        );
      } else if (pay.plan_code !== s.rows[0].plan_code) {
        const plan = plans.find((x) => x.code === pay.plan_code)!;
        await this.applyPlan(client, pay.tenant_id, plan);
      } else {
        await client.query(
          'update public.tenant_subscriptions set next_plan_code = null where tenant_id = $1::uuid',
          [pay.tenant_id],
        );
      }
      await client.query(
        `insert into public.platform_audit_events (actor_user_id, action, tenant_id, details)
         values (null, 'PAYMENT_RECORDED', $1::uuid, $2::jsonb)`,
        [
          pay.tenant_id,
          JSON.stringify({
            amount: Number(pay.amount),
            months: upgrade ? 0 : 1,
            method: 'QR',
            paidUntil: after,
            source: 'SELLER_PLAN_QR',
            ...(pay.status === 'CREATED' ? {} : { recoveredFrom: pay.status }),
            ...(keepPlan ? { supersededByNewerPayment: true } : {}),
          }),
        ],
      );
      await this.reactivateIfAutoSuspended(client, pay.tenant_id, after);
      const mail = await client.query<{ email: string; name: string }>(
        `select ss.email, t.name from public.tenants t
           left join public.seller_signups ss on ss.tenant_id = t.id and ss.status = 'CONFIRMED'
          where t.id = $1::uuid`,
        [pay.tenant_id],
      );
      return { ...mail.rows[0], amount: Number(pay.amount), after };
    });
    if (result?.email)
      await this.mailer.send({
        to: result.email,
        subject: `Recibimos tu pago de ${result.name}`,
        text: `Pagaste Bs ${result.amount}. Tu plan está activo hasta el ${result.after}.`,
        html: `<p>Pagaste <strong>Bs ${result.amount}</strong>. Tu plan está activo hasta el ${result.after}.</p>`,
      });
  }

  /** Same rule as the console: only a billing (automatic) suspension is lifted by a payment. */
  private async reactivateIfAutoSuspended(
    client: PoolClient,
    tenantId: string,
    paidUntil: string,
  ) {
    const r = await client.query<{ status: string; last: string | null }>(
      `select t.status, (select e.action from public.platform_audit_events e
                          where e.tenant_id = t.id and e.action in ('TENANT_STATUS_CHANGED','TENANT_AUTO_SUSPENDED')
                          order by e.created_at desc limit 1) as last
         from public.tenants t where t.id = $1::uuid for update of t`,
      [tenantId],
    );
    const row = r.rows[0];
    if (row?.status !== 'SUSPENDED' || row.last !== 'TENANT_AUTO_SUSPENDED')
      return;
    if (subscriptionState(paidUntil, todayIn()).state === 'OVERDUE') return;
    // Unpaid commissions keep the store closed, as in the console.
    const owes = await client.query<{ owes: boolean }>(
      `select ${PlatformCommissionsService.overdueSql('t', '$2')} as owes from public.tenants t where t.id = $1::uuid`,
      [tenantId, addDays(todayIn(), -GRACE_DAYS)],
    );
    if (owes.rows[0]?.owes) return;
    await client.query(
      "update public.tenants set status = 'ACTIVE', updated_at = now() where id = $1::uuid",
      [tenantId],
    );
    await client.query(
      `insert into public.platform_audit_events (actor_user_id, action, tenant_id, details)
       values (null, 'TENANT_AUTO_REACTIVATED', $1::uuid, '{"reason":"Pago del plan con QR"}'::jsonb)`,
      [tenantId],
    );
  }

  private async loadPayment(tenantId: string, id: string) {
    const r = await this.db.query<PlanPaymentRow>(
      `select p.id::text, p.status, p.plan_code, p.amount::text, p.period_from::text, p.period_to::text,
              p.qr_payload, p.qr_content_type, p.qr_mime_type, p.expires_at::text, p.paid_at::text,
              p.provider, p.provider_payment_id, p.provider_closed_at::text, pp.name as plan_name, ss.email, p.kind
         from public.tenant_plan_payments p
         join public.platform_plans pp on pp.code = p.plan_code
         left join public.seller_signups ss on ss.tenant_id = p.tenant_id and ss.status = 'CONFIRMED'
        where p.id = $1::uuid and p.tenant_id = $2::uuid`,
      [id, tenantId],
    );
    if (!r.rows[0]) throw new NotFoundException('Pago no encontrado.');
    return r.rows[0];
  }

  private view(r: PlanPaymentRow): PlanPaymentView {
    const expired =
      r.status === 'CREATED' && new Date(r.expires_at) <= new Date();
    return {
      id: r.id,
      status: expired ? 'EXPIRED' : r.status,
      planName: r.plan_name,
      amount: Number(r.amount),
      periodFrom: r.period_from,
      periodTo: r.period_to,
      qrPayload: r.status === 'CREATED' ? r.qr_payload : null,
      qrContentType: r.qr_content_type,
      qrMimeType: r.qr_mime_type,
      expiresAt: r.expires_at,
      paidAt: r.paid_at,
      email: r.email,
      kind: r.kind,
    };
  }
}
