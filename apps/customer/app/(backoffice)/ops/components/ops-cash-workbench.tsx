"use client";

import { useEffect, useRef, useState } from "react";

import type { OperationalOrder } from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import { canReceiveCashPayment } from "./ops-cash-eligibility";
import { OrderLines } from "./ops-order-card";
import { formatWait, orderMode, paymentChip, waitMinutes } from "./ops-order-view";
import ProductPhoto from "./ops-product-photo";
import { NavIcon } from "./ops-strip";
import { usePhoneCover } from "./use-phone-cover";
import s from "./ops-caja.module.css";

/** Orders the till still has to collect (the «Por cobrar» list and its tab count), the oldest first. */
export const cashPending = (orders: OperationalOrder[]) => orders
  .filter((order) => order.orderType !== "DELIVERY" && !["PAID", "NOT_REQUIRED", "REFUNDED"].includes(order.paymentStatus) && !["CANCELLED", "COMPLETED"].includes(order.status))
  .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

/** T7 «Caja, por cobrar» (r1cMe): orders to collect on the left, the selected one on the right; on a phone it opens over the list.
 *  Desvío: no «Cobrar con QR» here; an online order is paid by QR from the customer's own link. */
export default function OpsCashWorkbench({ orders, now, canCollect, busy, onCollect, focusId = null }: {
  orders: OperationalOrder[]; now: number; canCollect: boolean; busy: boolean; onCollect: (order: OperationalOrder) => void;
  /** The order chosen from its card in Pedidos («Cobrar en Caja»). */
  focusId?: string | null;
}) {
  const [selected, setSelected] = useState<string | null>(focusId);
  const title = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { if (selected) title.current?.focus(); }, [selected]);
  const pending = cashPending(orders);
  const order = pending.find((row) => row.id === selected) ?? null;
  const detail = useRef<HTMLDivElement>(null);
  function back() { setSelected(null); requestAnimationFrame(() => opener.current?.focus()); }
  usePhoneCover(detail, order !== null, back);
  const who = order ? [order.fulfillment?.customerName, order.fulfillment?.customerPhone].filter(Boolean).join(", ") : "";
  return <section aria-label="Pedidos por cobrar" className={s.collect}>
    {pending.length === 0 ? <p className={s.none}>No hay pedidos pendientes de pago.</p> : <ul className={s.rows}>
      {pending.map((row) => {
        const chip = paymentChip(row), wait = formatWait(waitMinutes(row, now));
        return <li key={row.id}><button type="button" disabled={busy} aria-pressed={order?.id === row.id} onClick={(event) => { opener.current = event.currentTarget; setSelected(row.id); }}>
          <ProductPhoto src={row.items.find((item) => item.imageUrl)?.imageUrl} size="m" />
          <span className={s.rowText}><strong>#{row.orderNumber}{row.fulfillment?.customerName ? `, ${row.fulfillment.customerName}` : ""}</strong>
            {chip.tone === "alert" ? <span data-alert="true">Hace {wait}, {chip.label.toLowerCase()}</span> : <span>{orderMode(row)}, hace {wait}</span>}</span>
          <b>{formatMoney(row.total, row.currency)}</b>
        </button></li>;
      })}
    </ul>}
    {order ? <div ref={detail} className={s.detail} key={order.id}>
      <div className={s.detailHead}>
        <div><h3 ref={title} tabIndex={-1}>Pedido #{order.orderNumber}</h3><p className={s.muted}>{orderMode(order)}.{who ? ` ${who}.` : ""}</p></div>
        <button type="button" className={`${s.close} ${s.detailClose}`} aria-label="Volver a la lista" onClick={back}><NavIcon name="x" /></button>
      </div>
      <OrderLines order={order} />
      <p className={s.detailTotal}><span>Total</span><strong>{formatMoney(order.total, order.currency)}</strong></p>
      {canCollect && canReceiveCashPayment(order) ? <>
        {order.paymentStatus === "AWAITING_CONFIRMATION" && <p className={s.muted}>Hay un QR pendiente. Al cobrar en efectivo, ese QR se anula.</p>}
        <button type="button" disabled={busy || order.items.length === 0} onClick={() => onCollect(order)} className={s.primary}>Cobrar {formatMoney(order.total, order.currency)} en efectivo</button>
      </> : <p className={s.muted}>{order.paymentStatus === "REVIEW_REQUIRED" ? "El banco no confirmó este pago. Consúltalo en «Por revisar» antes de cobrarlo otra vez." : "Este pedido no admite cobro en efectivo con su estado actual o tus permisos."}</p>}
    </div> : pending.length > 0 || selected ? <div className={`${s.detail} ${s.choose}`} role="status">
      {selected ? "El pedido ya no está pendiente. Elige otro." : "Elige un pedido para ver sus productos y cobrarlo."}
    </div> : null}
  </section>;
}
