import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { DatabaseService } from '../../core/database/database.service';
import type { StaffSessionPrincipal } from '../../core/staff/staff.types';
import {
  CANCELLED_REASON,
  computeCancelledRefund,
  computeRefund,
  REFUND_DAYS,
  REFUND_REASONS,
  refundDeadline,
  type RefundPick,
} from '../../payments/settlements/refund-rules';
import {
  lastDigits,
  todayLaPaz,
} from '../../payments/settlements/settlement-rules';

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);
/**
 * Only money FastPay really holds: the order's sale is in the ledger. A test store (simulated payments) may
 * still practise the return, but nothing of it enters the ledger or is ever transferred.
 */
const REFUNDABLE = `(exists (select 1 from public.tenant_ledger_entries e where e.order_id=o.id and e.kind='SALE')
                 or exists (select 1 from public.tenants t where t.id=o.tenant_id and t.payment_test))`;
const str = (v: unknown, max: number) =>
  typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';

/**
 * LQ5 «Registrar devolución» in Ops (Pencil hbQQN / EN8v4 / aJ6AY): QR-paid orders delivered or
 * completed in the last 7 days, and the return the business registers for one of them. Also the
 * orders cancelled after being paid: those have no deadline and everything paid goes back.
 */
@Injectable()
export class OrderRefundService {
  constructor(private readonly db: DatabaseService) {}

  private async orders(
    c: { query: DatabaseService['query'] },
    staff: StaffSessionPrincipal,
    orderId: string | null,
  ) {
    const r = await c.query<Row>(
      `with done as (
         select o.id, false as cancelled,
                coalesce((select max(h.changed_at) from public.order_status_history h where h.order_id=o.id and h.status='COMPLETED'),
                         (select max(a.completed_at) from public.delivery_order_memberships m
                            join public.delivery_assignments a on a.tenant_id=m.tenant_id and a.delivery_id=m.delivery_id and a.status='COMPLETED'
                           where m.tenant_id=o.tenant_id and m.order_id=o.id)) as done_at
           from public.orders o
          where o.tenant_id=$1::uuid and o.branch_id=$2::uuid and ($3::uuid is null or o.id=$3::uuid)
            and o.status <> 'CANCELLED'
            and ${REFUNDABLE}
         union all
         select o.id, true, coalesce((select max(h.changed_at) from public.order_status_history h where h.order_id=o.id and h.status='CANCELLED'), o.updated_at)
           from public.orders o
          where o.tenant_id=$1::uuid and o.branch_id=$2::uuid and ($3::uuid is null or o.id=$3::uuid)
            and o.status = 'CANCELLED'
            and ${REFUNDABLE})
       select o.id::text, o.order_number::text, o.order_type, o.customer_name, o.customer_phone, o.delivery_address,
              o.subtotal::text, o.discount_total::text, o.delivery_fee::text, o.total::text, o.currency,
              d.done_at::text, ((d.done_at at time zone 'America/La_Paz')::date)::text as done_date,
              d.cancelled, p.paid_at::text, p.amount::text as paid_amount,
              (select dr.display_name from public.delivery_order_memberships m
                 join public.delivery_assignments a on a.tenant_id=m.tenant_id and a.delivery_id=m.delivery_id and a.status='COMPLETED'
                 join public.delivery_drivers dr on dr.id=a.driver_id
                where m.tenant_id=o.tenant_id and m.order_id=o.id order by a.completed_at desc limit 1) as driver_name,
              coalesce((select -sum(e.amount) from public.tenant_ledger_entries e where e.order_id=o.id and e.kind='COMMISSION'),0)::text as commission,
              (select coalesce(jsonb_agg(jsonb_build_object('id', oi.id::text, 'name', oi.name_snapshot, 'quantity', oi.quantity, 'lineTotal', oi.line_total) order by oi.created_at), '[]'::jsonb)
                 from public.order_items oi where oi.tenant_id=o.tenant_id and oi.order_id=o.id) as items,
              (select jsonb_agg(jsonb_build_object('at', h.changed_at, 'status', h.status) order by h.changed_at)
                 from public.order_status_history h where h.order_id=o.id) as history,
              f.id::text as refund_id, f.amount::text as refund_amount, f.commission_returned::text as refund_commission,
              f.reason as refund_reason, f.items as refund_items, f.holder_name, f.bank, f.account_number,
              f.created_at::text as refund_at, f.created_by_name, b.status as batch_status, b.paid_at::text as refund_paid_at
         from done d
         join public.orders o on o.id=d.id
         join lateral (select q.paid_at, q.amount from public.order_payments q
                        where q.order_id=o.id and q.method='QR' and q.status='PAID' order by q.paid_at limit 1) p on true
         left join public.order_refunds f on f.order_id=o.id
         left join public.payout_items i on i.id=f.payout_item_id
         left join public.payout_batches b on b.id=i.batch_id
        where d.done_at is not null
          and ($3::uuid is not null or d.done_at > now() - make_interval(days => $4::int + 1)
               or (d.cancelled and f.id is null) or f.created_at > now() - interval '30 days')
        order by (d.cancelled and f.id is null) desc, d.done_at desc
        limit 100`,
      [staff.tenantId, staff.branchId, orderId, REFUND_DAYS],
    );
    const today = todayLaPaz();
    return r.rows.map((x) => {
      const cancelled = x.cancelled === true;
      const deadline = cancelled ? null : refundDeadline(String(x.done_date));
      return {
        id: String(x.id),
        orderNumber: String(x.order_number),
        orderType: String(x.order_type),
        customerName: (x.customer_name as string) ?? null,
        customerPhone: (x.customer_phone as string) ?? null,
        deliveryAddress: (x.delivery_address as string) ?? null,
        subtotal: n(x.subtotal),
        discountTotal: n(x.discount_total),
        deliveryFee: n(x.delivery_fee),
        total: n(x.total),
        currency: String(x.currency),
        commission: n(x.commission),
        cancelled,
        paidAmount: n(x.paid_amount),
        doneAt: String(x.done_at),
        paidAt: (x.paid_at as string) ?? null,
        driverName: (x.driver_name as string) ?? null,
        deadline,
        items: x.items as {
          id: string;
          name: string;
          quantity: number;
          lineTotal: number;
        }[],
        history: ((x.history as { at: string; status: string }[]) ?? []).map(
          (h) => ({ at: h.at, status: h.status }),
        ),
        canRefund: !x.refund_id && (deadline === null || today <= deadline),
        refund: x.refund_id
          ? {
              amount: n(x.refund_amount),
              commissionReturned: n(x.refund_commission),
              reason: String(x.refund_reason),
              items: x.refund_items as {
                name: string;
                quantity: number;
                amount: number;
              }[],
              holderName: String(x.holder_name),
              bank: String(x.bank),
              lastDigits: lastDigits(String(x.account_number)),
              createdAt: String(x.refund_at),
              createdBy: (x.created_by_name as string) ?? null,
              status:
                x.batch_status === 'PAID'
                  ? ('PAID' as const)
                  : x.batch_status
                    ? ('IN_BATCH' as const)
                    : ('PENDING' as const),
              paidAt: (x.refund_paid_at as string) ?? null,
            }
          : null,
      };
    });
  }

  async list(staff: StaffSessionPrincipal) {
    return {
      reasons: REFUND_REASONS,
      days: REFUND_DAYS,
      orders: await this.orders(this.db, staff, null),
    };
  }

  async create(staff: StaffSessionPrincipal, orderId: string, body: unknown) {
    const b = (body ?? {}) as Record<string, unknown>;
    const picked = str(b.reason, 120);
    const a = (b.account ?? {}) as Record<string, unknown>;
    const account = {
      bank: str(a.bank, 80),
      accountType: a.accountType === 'CHECKING' ? 'CHECKING' : 'SAVINGS',
      // Never cut to fit: a shortened number is somebody else's account.
      accountNumber: str(a.accountNumber, Infinity).replace(/\s/g, ''),
      holderName: str(a.holderName, 120),
      holderDocument: str(a.holderDocument, Infinity),
    };
    if (account.bank.length < 3)
      throw new BadRequestException('Escribe el banco del cliente.');
    if (
      !/^[0-9-]{5,30}$/.test(account.accountNumber) ||
      account.accountNumber.replace(/-/g, '').length < 5
    )
      throw new BadRequestException(
        'Escribe el número de cuenta, solo números y guiones.',
      );
    if (account.holderName.length < 3)
      throw new BadRequestException('Escribe el nombre del titular.');
    if (!/^[0-9A-Za-z -]{4,20}$/.test(account.holderDocument))
      throw new BadRequestException('El carnet del titular no es válido.');
    const picks = Array.isArray(b.items) ? (b.items as RefundPick[]) : [];

    return this.db.withTransaction(async (client) => {
      const c = client as unknown as { query: DatabaseService['query'] };
      // Lock first and read after: a second request that waited here must see the return just made.
      await c.query(
        `select id from public.orders
          where id=$1::uuid and tenant_id=$2::uuid and branch_id=$3::uuid for update`,
        [orderId, staff.tenantId, staff.branchId],
      );
      const [order] = await this.orders(c, staff, orderId);
      if (!order)
        throw new NotFoundException(
          'Solo se devuelven pedidos pagados con QR y ya entregados o cancelados.',
        );
      if (order.refund)
        throw new ConflictException('Este pedido ya tiene una devolución.');
      if (!order.canRefund)
        throw new ConflictException(
          `El plazo para devolver este pedido terminó el ${order.deadline}.`,
        );
      if (!order.cancelled && picked.length < 3)
        throw new BadRequestException('Elige el motivo.');
      const reason = order.cancelled ? CANCELLED_REASON : picked;
      const lines = order.items.map((i) => ({
        ...i,
        lineTotal: n(i.lineTotal),
      }));
      let calc: ReturnType<typeof computeRefund>;
      try {
        calc = order.cancelled
          ? computeCancelledRefund(lines, {
              paid: order.paidAmount,
              commission: order.commission,
            })
          : computeRefund(lines, picks, order);
      } catch (e) {
        throw new BadRequestException((e as Error).message);
      }
      const day = todayLaPaz();
      const f = await c.query<{ id: string }>(
        `insert into public.order_refunds (tenant_id, order_id, amount, commission_returned, reason, items, bank, account_type,
                account_number, holder_name, holder_document, refund_date, created_by_staff_user_id, created_by_name)
         values ($1::uuid,$2::uuid,$3::numeric,$4::numeric,$5,$6::jsonb,$7,$8,$9,$10,$11,$12::date,$13::uuid,$14)
         returning id::text`,
        [
          staff.tenantId,
          orderId,
          calc.amount,
          calc.commissionReturned,
          reason,
          JSON.stringify(calc.items),
          account.bank,
          account.accountType,
          account.accountNumber,
          account.holderName,
          account.holderDocument,
          day,
          staff.userId,
          staff.displayName,
        ],
      );
      // No sale in the ledger (simulated payment), no return either: it would leave a real debt.
      await c.query(
        `insert into public.tenant_ledger_entries (tenant_id, order_id, kind, amount, sale_date, refund_id)
         select $1::uuid,$2::uuid,x.kind,x.amount,$5::date,$6::uuid
           from (values ('REFUND',$3::numeric),('REFUND_FEE',$4::numeric)) x(kind,amount)
          where exists (select 1 from public.tenant_ledger_entries e where e.order_id=$2::uuid and e.kind='SALE')`,
        [
          staff.tenantId,
          orderId,
          -calc.amount,
          calc.commissionReturned,
          day,
          f.rows[0].id,
        ],
      );
      await c.query(
        `delete from public.tenant_ledger_entries where refund_id=$1::uuid and kind='REFUND_FEE' and amount=0`,
        [f.rows[0].id],
      );
      const [after] = await this.orders(c, staff, orderId);
      return after;
    });
  }
}
