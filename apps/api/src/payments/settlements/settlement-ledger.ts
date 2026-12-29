import { ConflictException } from '@nestjs/common';

import { lastDigits } from './settlement-rules';

export type Query = {
  query: <R = unknown>(
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: R[]; rowCount: number | null }>;
};

export type AccountStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED';

export interface BankAccountView {
  bank: string;
  accountType: 'SAVINGS' | 'CHECKING';
  accountNumber: string;
  lastDigits: string;
  holderName: string;
  holderDocument: string;
  status: AccountStatus;
  rejectReason: string | null;
  updatedAt: string;
}

export interface SettlementDay {
  date: string;
  orders: number;
  sales: number;
  commission: number;
  net: number;
  /** E5: tariffs a fleet earned that day and its deliveries. */
  fleetFees: number;
  fleetDeliveries: number;
  status: 'PENDING' | 'PAID';
  paidAt: string | null;
}

export interface SettlementOrder {
  date: string;
  orderNumber: string;
  summary: string;
  live: boolean;
  /** LQ5: a return of this order, taken from the balance. */
  refund: boolean;
  sales: number;
  commission: number;
  net: number;
}

const n = (v: unknown) => Number(v ?? 0);

/**
 * The version of an account the operator has on screen, as the API sent it. The review only counts for that
 * one: without it, or if the account changed meanwhile, nobody has seen what would be approved.
 */
export function reviewedVersion(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\d[ T][\d:.]+(Z|[+-]\d\d(:?\d\d)?)$/.test(value)
  )
    throw new ConflictException(ACCOUNT_CHANGED);
  return value;
}
export const ACCOUNT_CHANGED =
  'La cuenta cambió desde que la abriste. Recarga la página y revisa los datos nuevos.';

/**
 * One cut at a time: a cut takes all earlier days too, so two dates also compete for the same entries. Whoever settles deliveries with a driver outside the cut takes it too, so the same
 * delivery is never paid by both.
 */
export const CUT_LOCK = "select pg_advisory_xact_lock(hashtext('payout_cut'))";

export async function bankAccount(
  client: Query,
  tenantId: string,
): Promise<BankAccountView | null> {
  const r = await client.query<Record<string, string>>(
    `select bank, account_type, account_number, holder_name, holder_document, status, reject_reason, updated_at::text
       from public.tenant_bank_accounts where tenant_id=$1::uuid`,
    [tenantId],
  );
  const a = r.rows[0];
  if (!a) return null;
  return {
    bank: a.bank,
    accountType: a.account_type as BankAccountView['accountType'],
    accountNumber: a.account_number,
    lastDigits: lastDigits(a.account_number),
    holderName: a.holder_name,
    holderDocument: a.holder_document,
    status: a.status as AccountStatus,
    rejectReason: a.reject_reason,
    updatedAt: a.updated_at,
  };
}

/**
 * LQ1: the business's settlement ledger summarized per sale day (last `days` days), with the balance
 * still owed (everything not yet in a paid batch), its orders, deposits and commission rates.
 */
export async function settlementOverview(
  client: Query,
  tenantId: string,
  since: string,
) {
  const days = await client.query<Record<string, string>>(
    `select e.sale_date::text as date,
            count(distinct e.order_id) filter (where e.kind='SALE')::int as orders,
            coalesce(sum(e.amount) filter (where e.kind in ('SALE','REFUND')),0)::text as sales,
            coalesce(-sum(e.amount) filter (where e.kind in ('COMMISSION','REFUND_FEE')),0)::text as commission,
            coalesce(sum(e.amount) filter (where e.kind='FLEET_FEE' and e.amount > 0),0)::text as fleet_fees,
            count(distinct e.fleet_delivery_id) filter (where e.kind='FLEET_FEE' and e.amount > 0)::int as fleet_deliveries,
            sum(e.amount)::text as net,
            bool_and(b.status is not distinct from 'PAID') as paid,
            max(b.paid_at)::text as paid_at
       from public.tenant_ledger_entries e
       left join public.payout_items i on i.id=e.payout_item_id
       left join public.payout_batches b on b.id=i.batch_id
      where e.tenant_id=$1::uuid and e.sale_date >= $2::date
      group by e.sale_date order by e.sale_date desc`,
    [tenantId, since],
  );
  const orders = await client.query<Record<string, string>>(
    `select e.sale_date::text as date, o.order_number::text as number, (o.live_session_id is not null) as live,
            (e.refund_id is not null) as refund,
            coalesce(sum(e.amount) filter (where e.kind in ('SALE','REFUND')),0)::text as sales,
            coalesce(-sum(e.amount) filter (where e.kind in ('COMMISSION','REFUND_FEE')),0)::text as commission,
            sum(e.amount)::text as net,
            (select string_agg(it.name_snapshot, ', ' order by it.name_snapshot)
               from (select distinct name_snapshot from public.order_items where order_id=o.id limit 3) it) as summary
       from public.tenant_ledger_entries e
       join public.orders o on o.id=e.order_id
      where e.tenant_id=$1::uuid and e.sale_date >= $2::date
      group by e.sale_date, o.id, (e.refund_id is not null) order by e.sale_date desc, o.order_number, (e.refund_id is not null)`,
    [tenantId, since],
  );
  const balance = await client.query<{ owed: string; first: string | null }>(
    `select coalesce(sum(e.amount),0)::text as owed, min(e.sale_date)::text as first
       from public.tenant_ledger_entries e
       left join public.payout_items i on i.id=e.payout_item_id
       left join public.payout_batches b on b.id=i.batch_id
      where e.tenant_id=$1::uuid and (b.status is null or b.status <> 'PAID')`,
    [tenantId],
  );
  const deposits = await client.query<Record<string, string>>(
    `select b.paid_at::text as paid_at, b.cut_date::text as cut_date, i.amount::text as amount
       from public.payout_items i join public.payout_batches b on b.id=i.batch_id
      where i.tenant_id=$1::uuid and i.driver_id is null and i.refund_id is null and b.status='PAID' order by b.paid_at desc limit 10`,
    [tenantId],
  );
  const rates = await client.query<{ store: string; live: string }>(
    'select public.settlement_commission_rate($1::uuid,false)::text as store, public.settlement_commission_rate($1::uuid,true)::text as live',
    [tenantId],
  );
  return {
    currency: 'BOB',
    balance: n(balance.rows[0]?.owed),
    owedSince: balance.rows[0]?.first ?? null,
    rates: { store: n(rates.rows[0]?.store), live: n(rates.rows[0]?.live) },
    days: days.rows.map((d): SettlementDay => ({
      date: d.date,
      orders: n(d.orders),
      sales: n(d.sales),
      commission: n(d.commission),
      net: n(d.net),
      fleetFees: n(d.fleet_fees),
      fleetDeliveries: n(d.fleet_deliveries),
      status: (d.paid as unknown) === true ? 'PAID' : 'PENDING',
      paidAt: d.paid_at ?? null,
    })),
    orders: orders.rows.map((o): SettlementOrder => ({
      date: o.date,
      orderNumber: o.number,
      summary: o.summary ?? '',
      live: (o.live as unknown) === true,
      refund: (o.refund as unknown) === true,
      sales: n(o.sales),
      commission: n(o.commission),
      net: n(o.net),
    })),
    deposits: deposits.rows.map((d) => ({
      paidAt: d.paid_at,
      cutDate: d.cut_date,
      amount: n(d.amount),
    })),
    account: await bankAccount(client, tenantId),
  };
}
