import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import { DriverPayoutAccountService } from '../delivery/driver-payout-account.service';
import {
  addDriversToBatch,
  closeDriverDay,
  driverBatchItems,
  driverOpenRows,
} from '../payments/settlements/driver-settlement';
import {
  addRefundsToBatch,
  refundBatchItems,
  refundOpenRows,
} from '../payments/settlements/refund-settlement';
import {
  settlementOverview,
  type Query,
} from '../payments/settlements/settlement-ledger';
import {
  addDays,
  BALANCES_CHANGED,
  entriesMatch,
  lastDigits,
  money,
  toCsv,
  todayLaPaz,
} from '../payments/settlements/settlement-rules';
import type { PlatformPrincipal } from './platform-auth.service';
import { PlatformReconciliationService } from './platform-reconciliation.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type Row = Record<string, string | number | boolean | null>;

/** One business in a cut: what it sold, FastPay's commission and what is deposited (or held). */
export interface CutRow {
  tenantId: string;
  tenantName: string;
  sales: number;
  commission: number;
  amount: number;
  account: string | null;
  state:
    | 'READY'
    | 'ACCOUNT_PENDING'
    | 'ACCOUNT_REJECTED'
    | 'NO_ACCOUNT'
    | 'IN_BATCH';
}

const n = (v: unknown) => Number(v ?? 0);
/** One lock for every cut: a cut takes all earlier days too, so two dates also compete for the same entries. */
const CUT_LOCK = "select pg_advisory_xact_lock(hashtext('payout_cut'))";
const accountLabel = (bank: string | null, num: string | null) =>
  bank && num ? `${bank}, terminada en ${lastDigits(num)}` : null;

/**
 * LQ2: daily cut of the settlement ledger. Everything owed up to the cut date of businesses with a
 * confirmed account goes into one batch; two different platform users approve it, then the bank file is
 * downloaded and the batch is marked paid. Held amounts stay open and join the next cut.
 */
@Injectable()
export class PlatformPayoutsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly reconciliation: PlatformReconciliationService,
    private readonly driverAccounts: DriverPayoutAccountService,
  ) {}

  private q(c?: unknown) {
    return (c ?? this.db) as Query;
  }

  private audit(
    c: Query,
    actor: PlatformPrincipal,
    action: string,
    tenantId: string | null,
    details: object,
  ) {
    return c.query(
      'insert into public.platform_audit_events (actor_user_id, action, tenant_id, details) values ($1::uuid,$2,$3::uuid,$4::jsonb)',
      [actor.userId, action, tenantId, JSON.stringify(details)],
    );
  }

  /** Open balances up to the cut date, per business, with their account state. */
  private async openRows(
    c: Query,
    cutDate: string,
    lock = false,
  ): Promise<CutRow[]> {
    // Locked before adding them up, so the amounts are the ones that end in the batch.
    if (lock)
      await c.query(
        'select id from public.tenant_ledger_entries where payout_item_id is null and sale_date <= $1::date order by id for update',
        [cutDate],
      );
    const r = await c.query<Row>(
      `select t.id::text as tenant_id, t.name as tenant_name,
              coalesce(sum(e.amount) filter (where e.kind in ('SALE','REFUND')),0)::text as sales,
              coalesce(-sum(e.amount) filter (where e.kind in ('COMMISSION','REFUND_FEE')),0)::text as commission,
              sum(e.amount)::text as amount,
              a.bank, a.account_number, a.status as account_status
         from public.tenant_ledger_entries e
         join public.tenants t on t.id=e.tenant_id
         left join public.tenant_bank_accounts a on a.tenant_id=e.tenant_id
        where e.payout_item_id is null and e.sale_date <= $1::date
        group by t.id, t.name, a.bank, a.account_number, a.status
        order by t.name`,
      [cutDate],
    );
    return r.rows.map((x) => ({
      tenantId: String(x.tenant_id),
      tenantName: String(x.tenant_name),
      sales: n(x.sales),
      commission: n(x.commission),
      amount: n(x.amount),
      account: accountLabel(
        x.bank as string | null,
        x.account_number as string | null,
      ),
      state:
        x.account_status === 'CONFIRMED'
          ? 'READY'
          : x.account_status === 'PENDING'
            ? 'ACCOUNT_PENDING'
            : x.account_status === 'REJECTED'
              ? 'ACCOUNT_REJECTED'
              : 'NO_ACCOUNT',
    }));
  }

  private async batchView(c: Query, cutDate: string) {
    const b = await c.query<Row>(
      `select b.id::text, b.cut_date::text, b.status, b.first_approved_at::text, f.display_name as first_name,
              b.first_approved_by::text as first_id, b.second_approved_at::text, s.display_name as second_name,
              b.downloaded_at::text, b.paid_at::text
         from public.payout_batches b
         join public.platform_users f on f.id=b.first_approved_by
         left join public.platform_users s on s.id=b.second_approved_by
        where b.cut_date=$1::date`,
      [cutDate],
    );
    const x = b.rows[0];
    if (!x) return null;
    const items = await c.query<Row>(
      `select i.tenant_id::text, t.name, i.sales::text, i.commission::text, i.amount::text, i.bank, i.account_number
         from public.payout_items i join public.tenants t on t.id=i.tenant_id
        where i.batch_id=$1::uuid and i.driver_id is null and i.refund_id is null order by t.name`,
      [x.id],
    );
    return {
      id: String(x.id),
      cutDate: String(x.cut_date),
      status: x.status as 'APPROVING' | 'APPROVED' | 'PAID',
      firstApproval: {
        by: String(x.first_name),
        byId: String(x.first_id),
        at: String(x.first_approved_at),
      },
      secondApproval: x.second_approved_at
        ? { by: String(x.second_name), at: String(x.second_approved_at) }
        : null,
      downloadedAt: (x.downloaded_at as string) ?? null,
      paidAt: (x.paid_at as string) ?? null,
      items: items.rows.map((i): CutRow => ({
        tenantId: String(i.tenant_id),
        tenantName: String(i.name),
        sales: n(i.sales),
        commission: n(i.commission),
        amount: n(i.amount),
        account: accountLabel(i.bank as string, i.account_number as string),
        state: 'IN_BATCH',
      })),
      drivers: await driverBatchItems(c, String(x.id)),
      refunds: await refundBatchItems(c, String(x.id)),
    };
  }

  /** The «Depósitos» page: accounts to review, yesterday's cut and recent batches. */
  async overview(cutInput?: string) {
    const today = todayLaPaz();
    const cutDate =
      cutInput && DATE.test(cutInput) && cutInput < today
        ? cutInput
        : addDays(today, -1);
    const c = this.q();
    // LQ4b: the drivers' side of a closed day is recorded when the platform opens it.
    await this.db.withTransaction(async (client) => {
      await this.q(client).query(CUT_LOCK);
      await closeDriverDay(this.q(client), cutDate);
    });
    const accounts = await c.query<Row>(
      `select a.tenant_id::text, t.name, a.bank, a.account_type, a.account_number, a.holder_name, a.holder_document, a.updated_at::text
         from public.tenant_bank_accounts a join public.tenants t on t.id=a.tenant_id
        where a.status='PENDING' order by a.updated_at`,
    );
    const batch = await this.batchView(c, cutDate);
    const open = await this.openRows(c, cutDate);
    const recent = await c.query<Row>(
      `select b.cut_date::text, b.status, coalesce(sum(i.amount),0)::text as amount, count(i.id)::int as businesses
         from public.payout_batches b left join public.payout_items i on i.batch_id=b.id
        group by b.id order by b.cut_date desc limit 10`,
    );
    return {
      today,
      cutDate,
      accountsToReview: accounts.rows.map((a) => ({
        tenantId: String(a.tenant_id),
        tenantName: String(a.name),
        bank: String(a.bank),
        accountType: String(a.account_type),
        accountNumber: String(a.account_number),
        holderName: String(a.holder_name),
        holderDocument: String(a.holder_document),
        updatedAt: String(a.updated_at),
      })),
      // LQ4a: driver accounts sent from the driver app, reviewed here too.
      driverAccountsToReview: await this.driverAccounts.queue(),
      batch,
      // Without a batch these are the candidates; with one, the amounts left open (held or late).
      open,
      drivers: await driverOpenRows(c, cutDate),
      // LQ5: returns FastPay transfers to customers in this cut.
      refunds: await refundOpenRows(c, cutDate),
      recent: recent.rows.map((r) => ({
        cutDate: String(r.cut_date),
        status: String(r.status),
        amount: n(r.amount),
        businesses: n(r.businesses),
      })),
    };
  }

  /** First approval creates the batch (and freezes it); a second, different person completes it. */
  async approve(actor: PlatformPrincipal, input: { cutDate?: unknown }) {
    const cutDate = typeof input?.cutDate === 'string' ? input.cutDate : '';
    if (!DATE.test(cutDate) || cutDate >= todayLaPaz())
      throw new BadRequestException(
        'Solo se aprueban cortes de días cerrados.',
      );
    await this.db.withTransaction(async (client) => {
      const c = this.q(client);
      await c.query(CUT_LOCK);
      // LQ3: a cut is approved only when its day is reconciled with the BCP statement.
      await this.reconciliation.assertReconciled(client, cutDate);
      const b = await c.query<Row>(
        'select id::text, status, first_approved_by::text as first from public.payout_batches where cut_date=$1::date for update',
        [cutDate],
      );
      const existing = b.rows[0];
      if (existing) {
        if (existing.status !== 'APPROVING')
          throw new ConflictException('Este corte ya está aprobado.');
        if (existing.first === actor.userId)
          throw new ConflictException(
            'Ya aprobaste este corte. Falta la aprobación de otra persona.',
          );
        await this.assertBatchReconciled(c, existing.id, cutDate);
        await c.query(
          `update public.payout_batches set second_approved_by=$2::uuid, second_approved_at=now(), status='APPROVED' where id=$1::uuid`,
          [existing.id, actor.userId],
        );
        await this.audit(c, actor, 'PAYOUT_APPROVED', null, {
          cutDate,
          step: 2,
        });
        return;
      }
      await closeDriverDay(c, cutDate);
      const ready = (await this.openRows(c, cutDate, true)).filter(
        (r) => r.state === 'READY' && r.amount > 0,
      );
      const readyDrivers = (await driverOpenRows(c, cutDate)).filter(
        (r) => r.state === 'READY' && r.amount > 0,
      );
      const readyRefunds = await refundOpenRows(c, cutDate);
      if (!ready.length && !readyDrivers.length && !readyRefunds.length)
        throw new ConflictException(
          'No hay nada para depositar en este corte.',
        );
      const nb = await c.query<{ id: string }>(
        'insert into public.payout_batches (cut_date, first_approved_by) values ($1::date,$2::uuid) returning id::text',
        [cutDate, actor.userId],
      );
      for (const r of ready) {
        const it = await c.query<{ id: string }>(
          `insert into public.payout_items (batch_id, tenant_id, sales, commission, amount, bank, account_type, account_number, holder_name, holder_document)
           select $1::uuid, a.tenant_id, $3::numeric, $4::numeric, $5::numeric, a.bank, a.account_type, a.account_number, a.holder_name, a.holder_document
             from public.tenant_bank_accounts a where a.tenant_id=$2::uuid and a.status='CONFIRMED'
           returning id::text`,
          [nb.rows[0].id, r.tenantId, r.sales, r.commission, r.amount],
        );
        if (!it.rows[0]) throw new ConflictException(BALANCES_CHANGED);
        const taken = await c.query<{ amount: string }>(
          'update public.tenant_ledger_entries set payout_item_id=$1::uuid where tenant_id=$2::uuid and payout_item_id is null and sale_date <= $3::date returning amount::text',
          [it.rows[0].id, r.tenantId, cutDate],
        );
        if (!entriesMatch(taken.rows, r.amount))
          throw new ConflictException(BALANCES_CHANGED);
      }
      const drivers = await addDriversToBatch(c, nb.rows[0].id, cutDate);
      const refunds = await addRefundsToBatch(c, nb.rows[0].id, cutDate);
      await this.assertBatchReconciled(c, nb.rows[0].id, cutDate);
      await this.audit(c, actor, 'PAYOUT_APPROVED', null, {
        cutDate,
        step: 1,
        businesses: ready.length,
        drivers,
        refunds,
      });
    });
    return this.overview(cutDate);
  }

  /**
   * A cut also takes what earlier days left open (a day nobody approved, a business without an account),
   * so every day with money in the batch must be reconciled, not only the cut date.
   */
  private async assertBatchReconciled(
    c: Query,
    batchId: unknown,
    cutDate: string,
  ) {
    const days = await c.query<{ day: string }>(
      `select distinct x.day::text as day from (
         select e.sale_date as day from public.tenant_ledger_entries e
           join public.payout_items i on i.id=e.payout_item_id where i.batch_id=$1::uuid
         union
         select e.entry_date from public.driver_ledger_entries e
           join public.payout_items i on i.id=e.payout_item_id where i.batch_id=$1::uuid) x
        where x.day <> $2::date order by day`,
      [batchId, cutDate],
    );
    for (const d of days.rows)
      await this.reconciliation.assertReconciled(c, d.day);
  }

  /** The bank file, only after two approvals. */
  async file(actor: PlatformPrincipal, cutDate: string) {
    if (!DATE.test(cutDate)) throw new BadRequestException('Fecha no válida.');
    const c = this.q();
    const b = await c.query<Row>(
      'select id::text, status from public.payout_batches where cut_date=$1::date',
      [cutDate],
    );
    const batch = b.rows[0];
    if (!batch) throw new NotFoundException('Corte no encontrado.');
    if (batch.status === 'APPROVING')
      throw new ConflictException('Falta la segunda aprobación.');
    const items = await c.query<Row>(
      `select coalesce(dr.display_name || ', repartidor de ' || t.name, f.holder_name || ', devolución del #' || o.order_number, t.name) as name,
              i.bank, i.account_type, i.account_number, i.holder_name, i.holder_document, i.amount::text,
              (i.driver_id is not null) as driver, o.order_number::text as refund_order
         from public.payout_items i join public.tenants t on t.id=i.tenant_id
         left join public.delivery_drivers dr on dr.id=i.driver_id
         left join public.order_refunds f on f.id=i.refund_id
         left join public.orders o on o.id=f.order_id
        where i.batch_id=$1::uuid order by t.name, i.driver_id nulls first, i.refund_id nulls first, dr.display_name`,
      [batch.id],
    );
    await c.query(
      'update public.payout_batches set downloaded_at=coalesce(downloaded_at, now()), downloaded_by=coalesce(downloaded_by, $2::uuid) where id=$1::uuid',
      [batch.id, actor.userId],
    );
    await this.audit(c, actor, 'PAYOUT_FILE_DOWNLOADED', null, { cutDate });
    const glosa = `FastPay ventas ${cutDate}`;
    const glosaDriver = `FastPay envíos ${cutDate}`;
    return toCsv([
      [
        'Negocio, repartidor o cliente',
        'Banco',
        'Tipo de cuenta',
        'Cuenta',
        'Titular',
        'CI o NIT',
        'Monto',
        'Moneda',
        'Glosa',
      ],
      ...items.rows.map((i) => [
        String(i.name),
        String(i.bank),
        i.account_type === 'CHECKING' ? 'Cuenta corriente' : 'Caja de ahorro',
        String(i.account_number),
        String(i.holder_name),
        String(i.holder_document),
        money(n(i.amount)),
        'BOB',
        i.refund_order
          ? `FastPay devolución pedido ${String(i.refund_order)}`
          : i.driver === true
            ? glosaDriver
            : glosa,
      ]),
    ]);
  }

  async markPaid(actor: PlatformPrincipal, input: { cutDate?: unknown }) {
    const cutDate = typeof input?.cutDate === 'string' ? input.cutDate : '';
    const c = this.q();
    const r = await c.query<Row>(
      `update public.payout_batches set status='PAID', paid_at=now(), paid_by=$2::uuid
        where cut_date=$1::date and status='APPROVED' and downloaded_at is not null returning id`,
      [cutDate, actor.userId],
    );
    if (!r.rowCount)
      throw new ConflictException(
        'Primero aprueben el corte dos personas y descarguen el archivo.',
      );
    await this.audit(c, actor, 'PAYOUT_PAID', null, { cutDate });
    return this.overview(cutDate);
  }

  async reviewAccount(
    actor: PlatformPrincipal,
    tenantId: string,
    input: { decision?: unknown; reason?: unknown },
  ) {
    if (!UUID.test(tenantId)) throw new BadRequestException('id no es válido.');
    const confirm = input?.decision === 'CONFIRM';
    const reason =
      typeof input?.reason === 'string'
        ? input.reason.trim().slice(0, 300)
        : '';
    if (!confirm && input?.decision !== 'REJECT')
      throw new BadRequestException('Elige confirmar o rechazar.');
    if (!confirm && reason.length < 5)
      throw new BadRequestException('Escribe el motivo para el negocio.');
    const c = this.q();
    const r = await c.query(
      `update public.tenant_bank_accounts set status=$2, reject_reason=$3, reviewed_by_platform_user_id=$4::uuid, reviewed_at=now()
        where tenant_id=$1::uuid and status='PENDING'`,
      [
        tenantId,
        confirm ? 'CONFIRMED' : 'REJECTED',
        confirm ? null : reason,
        actor.userId,
      ],
    );
    if (!r.rowCount)
      throw new ConflictException('La cuenta ya fue revisada o cambió.');
    await this.audit(
      c,
      actor,
      confirm ? 'BANK_ACCOUNT_CONFIRMED' : 'BANK_ACCOUNT_REJECTED',
      tenantId,
      confirm ? {} : { reason },
    );
    return { ok: true };
  }

  /** The «Saldo por depositar» card on the business page. */
  async tenantSummary(tenantId: string) {
    if (!UUID.test(tenantId)) throw new BadRequestException('id no es válido.');
    const today = todayLaPaz();
    return {
      today,
      ...(await settlementOverview(this.q(), tenantId, addDays(today, -30))),
    };
  }
}
