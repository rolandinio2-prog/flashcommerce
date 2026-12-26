"use client";
import { useState } from 'react';
import type { OperationalOrder } from '../../../../lib/flash-api';
import { formatMoney } from '../../../../lib/money';
import { canReceiveCashPayment } from './ops-cash-eligibility';
import OpsCashProducts from './ops-cash-products';
import s from './ops-w2.module.css';

const mode = (order: OperationalOrder) => ({DINE_IN: 'En el local', TAKEAWAY: 'Para llevar', PICKUP: 'Recoger programado', DELIVERY: 'Envío'}[order.orderType] ?? order.orderType);

/** Orders the till still has to collect (the «Por cobrar» list and its tab count). */
export const cashPending = (orders: OperationalOrder[]) => orders.filter(order => order.orderType !== 'DELIVERY' && !['PAID', 'NOT_REQUIRED', 'REFUNDED'].includes(order.paymentStatus) && !['CANCELLED', 'COMPLETED'].includes(order.status));

/** W2b «Caja, por cobrar» (design w51WWY): orders to collect on the left, the selected one on the right.
 *  Desvío: no «Cobrar con QR» here; an online order is paid by QR from the customer's own link. */
export default function OpsCashWorkbench({orders, canCollect, busy, onCollect, focusId = null}: {
  orders: OperationalOrder[]; canCollect: boolean; busy: boolean; onCollect: (order: OperationalOrder) => void;
  /** The order chosen from its card in Pedidos («Cobrar en Caja»). */
  focusId?: string | null;
}) {
  const [selected, setSelected] = useState<string | null>(focusId);
  const pending = cashPending(orders);
  const order = pending.find(row => row.id === selected) ?? null;
  return <section aria-labelledby="cash-workbench-title" className={s.cashLayout}>
    <div className={s.cashList}>
      <h2 id="cash-workbench-title" className={s.cashListTitle}>Pedidos por cobrar</h2>
      {pending.length === 0 && <p className={s.empty}>No hay pedidos pendientes de pago.</p>}
      {pending.map(row => <button key={row.id} type="button" disabled={busy} aria-pressed={order?.id === row.id}
        onClick={() => setSelected(row.id)} className={s.cashRow}>
        <span className={s.cashRowNumber}>#{row.orderNumber}</span>
        <span className={s.cashRowText}>{mode(row)}{row.fulfillment?.customerName ? `, ${row.fulfillment.customerName}` : ''}</span>
        <strong className={s.cashRowTotal}>{formatMoney(row.total, row.currency)}</strong>
      </button>)}
    </div>
    {order ? <div className={s.cashDetail} key={order.id}>
      <h3 className={s.cashDetailTitle}>Pedido #{order.orderNumber}</h3>
      <p className={s.subtitle}>{mode(order)}{order.fulfillment?.customerName ? `, ${order.fulfillment.customerName}` : ''}</p>
      <OpsCashProducts order={order}/>
      <div className={s.cashTotal}><span>Total</span><strong>{formatMoney(order.total, order.currency)}</strong></div>
      {canCollect && canReceiveCashPayment(order) ? <>
        {order.paymentStatus === 'AWAITING_CONFIRMATION' && <p className={s.cashNote}>Hay un QR pendiente. Al cobrar en efectivo, ese QR se anula.</p>}
        <button type="button" disabled={busy || order.items.length === 0} onClick={() => onCollect(order)} className={s.primaryButton}>
          Cobrar en efectivo
        </button>
      </> : <p className={s.cashNote}>Este pedido no admite cobro en efectivo con su estado actual o tus permisos. Revisa el resumen de caja.</p>}
    </div> : <div className={`${s.cashDetail} ${s.cashEmpty}`} role="status">
      {selected ? 'El pedido ya no está pendiente. Elige otro.' : 'Elige un pedido para ver sus productos y cobrarlo.'}
    </div>}
  </section>;
}
