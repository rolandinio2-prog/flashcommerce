import type { Query } from './settlement-ledger';
import { lastDigits } from './settlement-rules';

const n = (v: unknown) => Number(v ?? 0);

/** LQ5: one return FastPay transfers to a customer in a cut (Pencil WBuKW, row QMOmD). */
export interface RefundCutRow {
  refundId: string;
  customerName: string;
  orderNumber: string;
  tenantId: string;
  tenantName: string;
  amount: number;
  account: string;
  state: 'READY' | 'IN_BATCH';
}

const map = (
  x: Record<string, string>,
  state: RefundCutRow['state'],
): RefundCutRow => ({
  refundId: x.id,
  customerName: x.holder_name,
  orderNumber: x.order_number,
  tenantId: x.tenant_id,
  tenantName: x.tenant_name,
  amount: n(x.amount),
  account: `${x.bank}, terminada en ${lastDigits(x.account_number)}`,
  state,
});

const SELECT = `select f.id::text, f.holder_name, o.order_number::text, t.id::text as tenant_id, t.name as tenant_name,
                       f.amount::text, f.bank, f.account_number
                  from public.order_refunds f
                  join public.orders o on o.id=f.order_id
                  join public.tenants t on t.id=f.tenant_id and not t.payment_test`;

/**
 * Returns registered up to the cut and not transferred yet. They are always paid: FastPay already
 * holds the customer's money, whatever the state of the business's own deposit.
 */
export async function refundOpenRows(
  c: Query,
  cutDate: string,
): Promise<RefundCutRow[]> {
  const r = await c.query<Record<string, string>>(
    `${SELECT} where f.payout_item_id is null and f.refund_date <= $1::date
       -- A return practised while the store was in test mode never moves money, even if the store is real now.
       and exists (select 1 from public.tenant_ledger_entries e where e.order_id=f.order_id and e.kind='SALE')
      order by t.name, o.order_number`,
    [cutDate],
  );
  return r.rows.map((x) => map(x, 'READY'));
}

export async function refundBatchItems(
  c: Query,
  batchId: string,
): Promise<RefundCutRow[]> {
  const r = await c.query<Record<string, string>>(
    `${SELECT} join public.payout_items i on i.id=f.payout_item_id
      where i.batch_id=$1::uuid order by t.name, o.order_number`,
    [batchId],
  );
  return r.rows.map((x) => map(x, 'IN_BATCH'));
}

/** Puts the open returns into a new batch (first approval). */
export async function addRefundsToBatch(
  c: Query,
  batchId: string,
  cutDate: string,
) {
  const rows = await refundOpenRows(c, cutDate);
  for (const r of rows) {
    const it = await c.query<{ id: string }>(
      `insert into public.payout_items (batch_id, tenant_id, refund_id, sales, commission, amount, bank, account_type, account_number, holder_name, holder_document)
       select $1::uuid, f.tenant_id, f.id, 0, 0, f.amount, f.bank, f.account_type, f.account_number, f.holder_name, f.holder_document
         from public.order_refunds f where f.id=$2::uuid and f.payout_item_id is null
       returning id::text`,
      [batchId, r.refundId],
    );
    if (it.rows[0])
      await c.query(
        'update public.order_refunds set payout_item_id=$1::uuid where id=$2::uuid',
        [it.rows[0].id, r.refundId],
      );
  }
  return rows.length;
}
