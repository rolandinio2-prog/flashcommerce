import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import {
  BILLING_TIMEZONE,
  addMonths,
  commission,
  commissionDueDate,
  monthStart,
  todayIn,
} from './billing-rules';
import type { PlatformPrincipal } from './platform-auth.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const METHODS = ['CASH', 'TRANSFER', 'QR', 'OTHER'] as const;
// Online sales only: in-person POS sales and courier-only shipments carry no commission.
const COMMISSIONED_ORIGINS = [
  'PUBLIC_MENU',
  'TABLE_QR',
  'BRANCH_QR',
  'RESERVATION_PREORDER',
  'RESERVATION_CHECKIN',
  'LIVE_AUCTION',
];
/** Live holds paid in cash count from this month on: earlier months were not announced to the stores. */
const LIVE_HOLD_SINCE = '2027-01-01';

/** Which orders carry the monthly commission; `period` is the first day of the month they were paid. */
export const commissionedOrigins = (period: string): string[] =>
  period >= LIVE_HOLD_SINCE
    ? [...COMMISSIONED_ORIGINS, 'LIVE_HOLD']
    : COMMISSIONED_ORIGINS;

type Query = {
  query: <R = unknown>(
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: R[]; rowCount: number | null }>;
};

function rate(value: unknown, field: string): number | null {
  if (value === null || value === '' || value === undefined) return null;
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 50)
    throw new BadRequestException(`${field}: de 0 a 50 %.`);
  return Math.round(n * 100) / 100;
}

export interface CommissionStatement {
  id: string | null;
  period: string;
  orderCount: number;
  storeSales: number;
  liveSales: number;
  storeRate: number;
  liveRate: number;
  storeCommission: number;
  liveCommission: number;
  totalCommission: number;
  status: 'OPEN' | 'DUE' | 'PAID' | 'WAIVED';
  dueDate: string | null;
  paidAt: string | null;
  method: string | null;
  reference: string | null;
  waiveReason: string | null;
}

/**
 * R4e: commission on online sales. The current month is an estimate computed live; each closed month
 * becomes a frozen statement for billed businesses, due COMMISSION_DUE_DAYS after the month ends.
 */
@Injectable()
export class PlatformCommissionsService {
  constructor(private readonly db: DatabaseService) {}

  private id(value: string) {
    if (!UUID.test(value)) throw new BadRequestException('id no es válido.');
    return value;
  }

  /** Effective rates for a business: its override, else the product rate. */
  async rates(client: Query, tenantId: string) {
    const r = await client.query<{ store: string; live: string }>(
      `select coalesce(s.commerce_commission_override, c.commission_rate)::text as store,
              coalesce(s.live_commission_override, l.commission_rate)::text as live
         from public.platform_product_prices c
         join public.platform_product_prices l on l.product='LIVE'
         left join public.tenant_subscriptions s on s.tenant_id=$1::uuid
        where c.product='COMMERCE'`,
      [tenantId],
    );
    return {
      store: Number(r.rows[0]?.store ?? 0),
      live: Number(r.rows[0]?.live ?? 0),
    };
  }

  /**
   * Online sales paid in one month, whenever they were ordered: a month is closed right after it ends, so a
   * sale paid later belongs to the month it was paid (product amounts net of discounts, without delivery fees).
   */
  async sales(client: Query, tenantId: string, period: string) {
    const r = await client.query<{ n: number; store: string; live: string }>(
      `select count(*)::int as n,
              coalesce(sum(o.subtotal - o.discount_total) filter (where o.live_session_id is null), 0)::text as store,
              coalesce(sum(o.subtotal - o.discount_total) filter (where o.live_session_id is not null), 0)::text as live
         from public.orders o
        where o.tenant_id=$1::uuid and o.payment_status='PAID' and o.status <> 'CANCELLED'
          and o.order_origin = any($3::text[])
          -- LQ1: QR sales already paid their commission in the settlement ledger.
          and not exists (select 1 from public.tenant_ledger_entries e where e.order_id = o.id and e.kind = 'COMMISSION')
          and exists (select 1 from public.order_payments p
                       where p.tenant_id = o.tenant_id and p.order_id = o.id and p.status = 'PAID'
                         and p.paid_at >= ($2::date)::timestamp at time zone $4
                         and p.paid_at < (($2::date + interval '1 month'))::timestamp at time zone $4)`,
      [tenantId, period, commissionedOrigins(period), BILLING_TIMEZONE],
    );
    const row = r.rows[0];
    return {
      orderCount: row.n,
      store: Number(row.store),
      live: Number(row.live),
    };
  }

  private async compute(client: Query, tenantId: string, period: string) {
    const [rates, sales] = await Promise.all([
      this.rates(client, tenantId),
      this.sales(client, tenantId, period),
    ]);
    const c = commission(sales.store, sales.live, rates.store, rates.live);
    return {
      orderCount: sales.orderCount,
      storeSales: sales.store,
      liveSales: sales.live,
      storeRate: rates.store,
      liveRate: rates.live,
      storeCommission: c.store,
      liveCommission: c.live,
      totalCommission: c.total,
    };
  }

  /** The current month's estimate plus the last 12 statements. */
  async overview(tenantIdInput: string) {
    const tenantId = this.id(tenantIdInput);
    const t = await this.db.query(
      'select 1 from public.tenants where id=$1::uuid',
      [tenantId],
    );
    if (!t.rowCount) throw new NotFoundException('Negocio no encontrado.');
    const period = monthStart(todayIn());
    const current: CommissionStatement = {
      id: null,
      period,
      ...(await this.compute(this.db as unknown as Query, tenantId, period)),
      status: 'OPEN',
      dueDate: commissionDueDate(period),
      paidAt: null,
      method: null,
      reference: null,
      waiveReason: null,
    };
    const rows = await this.db.query<Record<string, string | number | null>>(
      `select id::text, period::text, order_count, store_sales::text, live_sales::text, store_rate::text, live_rate::text,
              store_commission::text, live_commission::text, total_commission::text, status, due_date::text,
              paid_at::text, method, reference, waive_reason
         from public.tenant_commission_statements where tenant_id=$1::uuid order by period desc limit 12`,
      [tenantId],
    );
    const sub = await this.db.query<{ c: string | null; l: string | null }>(
      'select commerce_commission_override::text as c, live_commission_override::text as l from public.tenant_subscriptions where tenant_id=$1::uuid',
      [tenantId],
    );
    return {
      currency: 'BOB',
      billed: (sub.rowCount ?? 0) > 0,
      overrides: {
        commerce: sub.rows[0]?.c == null ? null : Number(sub.rows[0].c),
        live: sub.rows[0]?.l == null ? null : Number(sub.rows[0].l),
      },
      current,
      statements: rows.rows.map((s): CommissionStatement => ({
        id: s.id as string,
        period: s.period as string,
        orderCount: Number(s.order_count),
        storeSales: Number(s.store_sales),
        liveSales: Number(s.live_sales),
        storeRate: Number(s.store_rate),
        liveRate: Number(s.live_rate),
        storeCommission: Number(s.store_commission),
        liveCommission: Number(s.live_commission),
        totalCommission: Number(s.total_commission),
        status: s.status as CommissionStatement['status'],
        dueDate: s.due_date as string,
        paidAt: s.paid_at as string | null,
        method: s.method as string | null,
        reference: s.reference as string | null,
        waiveReason: s.waive_reason as string | null,
      })),
    };
  }

  /** A business's own commission overrides (null = use the product rate). Needs a subscription. */
  async setOverrides(
    actor: PlatformPrincipal,
    tenantIdInput: string,
    input: { commerce?: unknown; live?: unknown },
  ) {
    const tenantId = this.id(tenantIdInput);
    const commerce = rate(input?.commerce, 'Comisión de tienda');
    const live = rate(input?.live, 'Comisión en vivo');
    await this.db.withTransaction(async (client) => {
      const r = await client.query(
        `update public.tenant_subscriptions set commerce_commission_override=$2, live_commission_override=$3, updated_at=now()
          where tenant_id=$1::uuid`,
        [tenantId, commerce, live],
      );
      if (!r.rowCount)
        throw new ConflictException(
          'Asigna primero la suscripción a este negocio.',
        );
      await client.query(
        "insert into public.platform_audit_events (actor_user_id, action, tenant_id, details) values ($1::uuid,'COMMISSION_OVERRIDE_SET',$2::uuid,$3::jsonb)",
        [actor.userId, tenantId, JSON.stringify({ commerce, live })],
      );
    });
    return this.overview(tenantId);
  }

  /**
   * Freezes the statements of every closed month not yet closed, for billed businesses. Idempotent;
   * runs with the hourly billing job. Only months from the business's subscription start are closed.
   */
  async closeMonths(client: Query, today = todayIn()): Promise<number> {
    const lastClosed = addMonths(monthStart(today), -1);
    const tenants = await client.query<{ id: string; since: string }>(
      `select s.tenant_id::text as id, to_char(date_trunc('month', s.created_at at time zone $1), 'YYYY-MM-DD') as since
         from public.tenant_subscriptions s`,
      [BILLING_TIMEZONE],
    );
    let created = 0;
    for (const t of tenants.rows) {
      for (
        let p = lastClosed;
        p >= t.since && p >= addMonths(lastClosed, -2);
        p = addMonths(p, -1)
      ) {
        const c = await this.compute(client, t.id, p);
        const r = await client.query(
          `insert into public.tenant_commission_statements
             (tenant_id, period, order_count, store_sales, live_sales, store_rate, live_rate,
              store_commission, live_commission, total_commission, status, due_date)
           values ($1::uuid,$2::date,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::date)
           on conflict (tenant_id, period) do nothing`,
          [
            t.id,
            p,
            c.orderCount,
            c.storeSales,
            c.liveSales,
            c.storeRate,
            c.liveRate,
            c.storeCommission,
            c.liveCommission,
            c.totalCommission,
            c.totalCommission > 0 ? 'DUE' : 'PAID',
            commissionDueDate(p),
          ],
        );
        created += r.rowCount ?? 0;
      }
    }
    return created;
  }

  /** Marks a statement paid or waived. Returns the tenant id so billing can lift an automatic suspension. */
  async resolve(
    client: Query,
    actor: PlatformPrincipal,
    tenantIdInput: string,
    statementIdInput: string,
    input: {
      action?: unknown;
      method?: unknown;
      reference?: unknown;
      reason?: unknown;
    },
  ) {
    const tenantId = this.id(tenantIdInput);
    const statementId = this.id(statementIdInput);
    const s = await client.query<{
      status: string;
      total: string;
      period: string;
    }>(
      `select status, total_commission::text as total, period::text from public.tenant_commission_statements
        where id=$1::uuid and tenant_id=$2::uuid for update`,
      [statementId, tenantId],
    );
    if (!s.rowCount)
      throw new NotFoundException('Cuenta de comisión no encontrada.');
    if (s.rows[0].status !== 'DUE')
      throw new ConflictException('Esta cuenta ya está cerrada.');
    const text = (v: unknown, max: number) =>
      typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
    if (input?.action === 'PAY') {
      if (!(METHODS as readonly unknown[]).includes(input.method))
        throw new BadRequestException('Forma de pago no válida.');
      await client.query(
        `update public.tenant_commission_statements set status='PAID', paid_at=now(), method=$2, reference=$3,
                resolved_by_platform_user_id=$4::uuid where id=$1::uuid`,
        [statementId, input.method, text(input.reference, 120), actor.userId],
      );
    } else if (input?.action === 'WAIVE') {
      const reason = text(input.reason, 300);
      if (!reason) throw new BadRequestException('Indica el motivo.');
      await client.query(
        `update public.tenant_commission_statements set status='WAIVED', waive_reason=$2,
                resolved_by_platform_user_id=$3::uuid where id=$1::uuid`,
        [statementId, reason, actor.userId],
      );
    } else throw new BadRequestException('Acción no válida.');
    await client.query(
      'insert into public.platform_audit_events (actor_user_id, action, tenant_id, details) values ($1::uuid,$2,$3::uuid,$4::jsonb)',
      [
        actor.userId,
        input.action === 'PAY' ? 'COMMISSION_PAID' : 'COMMISSION_WAIVED',
        tenantId,
        JSON.stringify({
          period: s.rows[0].period,
          amount: Number(s.rows[0].total),
        }),
      ],
    );
    return tenantId;
  }

  /** True when the business has a commission statement unpaid past due date + grace. */
  static overdueSql(alias: string, graceCutoffParam: string) {
    return `exists (select 1 from public.tenant_commission_statements cs
                     where cs.tenant_id=${alias}.id and cs.status='DUE' and cs.due_date < ${graceCutoffParam}::date)`;
  }
}
