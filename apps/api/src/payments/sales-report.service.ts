import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { validateCashSummaryDate } from './cash-summary.service';
import { deliveryQrProvider } from './delivery-payment-policy';

export const SALE_PAYMENTS = ['QR', 'CASH', 'DRIVER_CASH'] as const;
export const SALE_FULFILLMENTS = [
  'LOCAL',
  'DELIVERY',
  'SHIPPING',
  'PICKUP',
] as const;
export const SALE_ORIGINS = [
  'CAJA',
  'ONLINE',
  'LIVE',
  'TABLE',
  'COURIER',
] as const;
export const SALES_PAGE = 50;
export const SALES_EXPORT_LIMIT = 10_000;
const MAX_DAYS = 366;

export interface SalesReportQuery {
  from: string;
  to: string;
  payment: string | null;
  fulfillment: string | null;
  origin: string | null;
  offset: number;
  limit: number;
}

function option(value: unknown, allowed: readonly string[], label: string) {
  if (value === undefined || value === '') return null;
  if (typeof value !== 'string' || !allowed.includes(value))
    throw new BadRequestException(`El filtro de ${label} no es válido.`);
  return value;
}

export function salesReportQuery(
  query: Record<string, unknown>,
): SalesReportQuery {
  const from = validateCashSummaryDate(query.from);
  const to = validateCashSummaryDate(query.to);
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days < 1)
    throw new BadRequestException(
      'La fecha «Desde» no puede ser posterior a «Hasta».',
    );
  if (days > MAX_DAYS)
    throw new BadRequestException('Elige un periodo de un año como máximo.');
  const rawOffset = query.offset ?? '0';
  if (typeof rawOffset !== 'string' || !/^\d{1,7}$/.test(rawOffset))
    throw new BadRequestException('La página no es válida.');
  const all = query.all === '1';
  return {
    from,
    to,
    payment: option(query.payment, SALE_PAYMENTS, 'pago'),
    fulfillment: option(query.fulfillment, SALE_FULFILLMENTS, 'entrega'),
    origin: option(query.origin, SALE_ORIGINS, 'origen'),
    offset: all ? 0 : Number(rawOffset),
    limit: all ? SALES_EXPORT_LIMIT : SALES_PAGE,
  };
}

/**
 * One row per order with a confirmed payment, by the Bolivian day it was paid. QR payments count only
 * from the provider of this environment, as in the cash summary, so test payments never look like sales.
 */
const SALES = `
  with sales as (
    select o.id, o.order_number, p.paid_at, p.amount, o.delivery_fee,
           o.status='CANCELLED' as cancelled, o.table_code,
           coalesce(r.amount, case when p.status='REFUNDED' then p.amount end, 0) as refunded,
           case when p.method='QR' then 'QR' when p.provider='DRIVER_COD' then 'DRIVER_CASH' else 'CASH' end as payment,
           case when o.order_origin='OPS_STAFF' then 'CAJA'
                when o.order_origin='COURIER_REQUEST' then 'COURIER'
                when o.live_session_id is not null or o.order_origin in ('LIVE_AUCTION','LIVE_HOLD') then 'LIVE'
                when o.order_origin in ('TABLE_QR','RESERVATION_PREORDER','RESERVATION_CHECKIN') then 'TABLE'
                else 'ONLINE' end as origin,
           case when exists (select 1 from public.order_shipments h where h.tenant_id=o.tenant_id and h.order_id=o.id) then 'SHIPPING'
                when o.order_type='DELIVERY' then 'DELIVERY'
                when o.order_type='DINE_IN' or o.order_origin='OPS_STAFF' then 'LOCAL'
                else 'PICKUP' end as fulfillment
      from public.order_payments p
      join public.orders o on o.id=p.order_id and o.tenant_id=p.tenant_id and o.branch_id=p.branch_id
      left join public.order_refunds r on r.order_id=o.id and r.tenant_id=o.tenant_id
     where p.tenant_id=$1::uuid and p.branch_id=$2::uuid
       and p.status in ('PAID','REFUND_PENDING','REFUNDED')
       and o.payment_status in ('PAID','REFUND_PENDING','REFUNDED')
       and p.currency='BOB' and p.verified_at is not null
       and (p.method='CASH' or (p.method='QR' and p.provider in ('BCP_QR',$5)))
       and p.paid_at >= ($3::date::timestamp at time zone 'America/La_Paz')
       and p.paid_at < (($4::date+1)::timestamp at time zone 'America/La_Paz')
  ), filtered as (
    select * from sales
     where ($6::text is null or payment=$6) and ($7::text is null or fulfillment=$7) and ($8::text is null or origin=$8)
  )`;

interface TotalRow {
  payment: string | null;
  fulfillment: string | null;
  count: string;
  amount: string;
  refunded: string;
  refundedCount: string;
}
interface SaleRow {
  id: string;
  orderNumber: string;
  day: string;
  time: string;
  amount: string;
  deliveryFee: string;
  refunded: string;
  cancelled: boolean;
  tableCode: string | null;
  payment: string;
  fulfillment: string;
  origin: string;
  seller: string | null;
  items: { name: string; quantity: number }[];
}

/** R1 «Ventas» in Caja: what was sold, how it was paid and how it was handed over. Read only. */
@Injectable()
export class SalesReportService {
  constructor(private readonly database: DatabaseService) {}

  async getSales(
    staff: Pick<StaffSessionPrincipal, 'tenantId' | 'branchId'>,
    query: Record<string, unknown>,
  ) {
    const q = salesReportQuery(query);
    const params = [
      staff.tenantId,
      staff.branchId,
      q.from,
      q.to,
      deliveryQrProvider(),
      q.payment,
      q.fulfillment,
      q.origin,
    ];
    return this.database.withTransaction(async (client) => {
      // The totals and the list must come from the same moment.
      await client.query(
        'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY',
      );
      const totals = await client.query<TotalRow>(
        `${SALES}
         select payment, fulfillment, count(*)::text as count, coalesce(sum(amount),0)::text as amount,
                coalesce(sum(refunded),0)::text as refunded, (count(*) filter (where refunded>0))::text as "refundedCount"
           from filtered group by grouping sets ((), (payment), (fulfillment))`,
        params,
      );
      const rows = await client.query<SaleRow>(
        `${SALES}, page as (
           select * from filtered order by paid_at desc, order_number desc limit $9 offset $10
         )
         select s.id::text, s.order_number::text as "orderNumber",
                to_char(s.paid_at at time zone 'America/La_Paz','YYYY-MM-DD') as day,
                to_char(s.paid_at at time zone 'America/La_Paz','HH24:MI') as time,
                s.amount::text, s.delivery_fee::text as "deliveryFee", s.refunded::text, s.cancelled,
                s.table_code as "tableCode", s.payment, s.fulfillment, s.origin,
                (select nullif(trim(u.first_name||' '||left(u.last_name,1)),'')
                   from public.pos_drafts d join public.staff_users u on u.id=d.staff_user_id and u.tenant_id=d.tenant_id
                  where d.order_id=s.id) as seller,
                (select coalesce(jsonb_agg(jsonb_build_object('name',i.name_snapshot,'quantity',i.quantity) order by i.created_at,i.id),'[]'::jsonb)
                   from public.order_items i where i.tenant_id=$1::uuid and i.order_id=s.id) as items
           from page s order by s.paid_at desc, s.order_number desc`,
        [...params, q.limit, q.offset],
      );
      const pick = (r: TotalRow) => ({
        count: Number(r.count),
        amount: Number(r.amount),
      });
      const all = totals.rows.find((r) => !r.payment && !r.fulfillment);
      const count = Number(all?.count ?? 0);
      return {
        from: q.from,
        to: q.to,
        total: {
          count,
          amount: Number(all?.amount ?? 0),
          refunded: Number(all?.refunded ?? 0),
          refundedCount: Number(all?.refundedCount ?? 0),
        },
        byPayment: SALE_PAYMENTS.flatMap((code) =>
          totals.rows
            .filter((r) => r.payment === code)
            .map((r) => ({ code, ...pick(r) })),
        ),
        byFulfillment: SALE_FULFILLMENTS.flatMap((code) =>
          totals.rows
            .filter((r) => r.fulfillment === code)
            .map((r) => ({ code, ...pick(r) })),
        ),
        sales: rows.rows.map((r) => ({
          ...r,
          amount: Number(r.amount),
          deliveryFee: Number(r.deliveryFee),
          refunded: Number(r.refunded),
        })),
        hasMore: q.offset + rows.rows.length < count,
      };
    });
  }
}
