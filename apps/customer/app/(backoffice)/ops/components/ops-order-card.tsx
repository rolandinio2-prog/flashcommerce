"use client";

import type { ReactNode } from "react";

import type { OperationalOrder, OperationsCapabilities } from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import { canReceiveCashPayment } from "./ops-cash-eligibility";
import {
  formatBoliviaTime, formatWait, getActionLabel, getNextStatus, isLate, isPaymentLocked, isPreparationLocked, isPaymentVerified,
  orderMode, orderModeIcon, paymentChip, preparationOpens, splitVariant, waitMinutes,
} from "./ops-order-view";
import OpsOrderHistory from "./ops-order-history";
import ProductPhoto from "./ops-product-photo";
import { OpsShipmentInfo } from "./ops-shipping";
import { OpsStoreDeliveryActions, OpsStoreDeliveryButton, OpsStoreDeliveryNotice } from "./ops-store-delivery";
import { NavIcon } from "./ops-strip";
import s from "./ops-orders.module.css";

/** What Ops can do with an order; the same for its card and its panel. */
export interface OrderOps {
  capabilities: OperationsCapabilities | null;
  now: number;
  busyOrderId: string | null;
  busyDeliveryId: string | null;
  open: (id: string, opener: HTMLElement) => void;
  advance: (order: OperationalOrder) => void;
  handoff: (order: OperationalOrder) => void;
  /** Money is collected only in Caja: opens the order there. */
  collect: (order: OperationalOrder) => void;
  ship: (order: OperationalOrder) => void;
  storeDelivery: (order: OperationalOrder, editing: boolean) => void;
  reload: () => void;
}

/** V6: the store's own delivery (plan Tienda, or one order on Tienda + Envíos). */
function storeState(order: OperationalOrder) {
  const d = order.delivery;
  const onTheWay = order.orderType === "DELIVERY" && d?.carrier === "STORE" && d.status === "EN_ROUTE";
  const sendable = order.orderType === "DELIVERY" && !!d && !d.isShared &&
    (d.status === "CREATED" || d.status === "WAITING_ASSIGNMENT") &&
    !["ASSIGNED", "ACCEPTED"].includes(d.assignment?.status ?? "") && order.paymentStatus === "PAID";
  return { onTheWay, sendable };
}

const canCollect = (order: OperationalOrder, ops: OrderOps) =>
  canReceiveCashPayment(order) && Boolean(ops.capabilities?.permissions.includes("payments.cash") && ops.capabilities.permissions.includes("payments.read"));

/** The one thing to do now with the order. In a card, when there is nothing to do, it opens the order. */
function OrderAction({ order, ops, panel }: { order: OperationalOrder; ops: OrderOps; panel?: boolean }) {
  const { capabilities } = ops;
  const { onTheWay, sendable } = storeState(order);
  const canStoreDeliver = Boolean(capabilities?.permissions.includes("orders.create"));
  const next = getNextStatus(order.status) ?? "";
  const allowed = Boolean(capabilities?.orderStatuses.includes(next));
  const look = <button type="button" className={s.outline} onClick={(event) => ops.open(order.id, event.currentTarget)}>Ver el pedido</button>;
  const waiting = (text: string, extra?: ReactNode) => panel
    ? <><button type="button" disabled className={s.main}>{text}</button>{extra}</>
    : <><p className={s.waiting}>{text}</p>{extra ?? look}</>;

  if (canCollect(order, ops)) return <button type="button" className={panel ? s.main : s.outline} onClick={() => ops.collect(order)}>Cobrar en Caja</button>;
  if (onTheWay) return <OpsStoreDeliveryActions compact={!panel} order={order} canAct={canStoreDeliver} onEdit={() => ops.storeDelivery(order, true)} onDelivered={ops.reload} />;
  if (sendable && order.delivery?.carrier === "STORE" && order.status === "READY")
    return <OpsStoreDeliveryButton disabled={!canStoreDeliver} onClick={() => ops.storeDelivery(order, false)} />;
  if (order.shipCity && order.status === "READY") {
    if (!allowed) return panel ? waiting("Acción no disponible para tu rol") : look;
    return <button type="button" className={s.main} onClick={() => ops.ship(order)}>Marcar como enviado</button>;
  }
  if (order.orderType === "DELIVERY" && order.status === "READY") {
    const status = order.delivery?.status;
    if (status === "ACCEPTED") {
      const busy = ops.busyDeliveryId === order.delivery?.id;
      return <button type="button" className={s.main} disabled={busy} aria-busy={busy} onClick={() => ops.handoff(order)}>{busy ? "Entregando al repartidor…" : "Entregar al repartidor"}</button>;
    }
    if (status === "ASSIGNED") return waiting("Esperando que el repartidor acepte");
    if (status === "WAITING_ASSIGNMENT" || status === "CREATED")
      return waiting("Buscando repartidor", sendable ? <OpsStoreDeliveryButton alt disabled={!canStoreDeliver} onClick={() => ops.storeDelivery(order, false)} /> : undefined);
    return waiting("Actualizando el envío…");
  }
  if (isPaymentLocked(order)) return panel ? waiting("Esperando la confirmación del pago") : look;
  if (!allowed) return panel ? waiting("Acción no disponible para tu rol") : look;
  if (isPreparationLocked(order, ops.now)) return waiting(`Preparación disponible desde ${formatBoliviaTime(new Date(preparationOpens(order)!).toISOString())}`);
  const busy = ops.busyOrderId === order.id;
  return <button type="button" className={s.main} disabled={busy} aria-busy={busy} onClick={() => ops.advance(order)}>{busy ? "Actualizando…" : getActionLabel(order.status)}</button>;
}

function Items({ order, limit }: { order: OperationalOrder; limit: number }) {
  return <ul className={s.items}>
    {order.items.slice(0, limit).map((item, index) => {
      const { name, variant } = splitVariant(item.name, item.variant);
      return <li key={`${item.productId}-${index}`} className={s.item}>
        <ProductPhoto src={item.imageUrl} />
        <span className={s.itemText}><span className={s.itemName}>{item.quantity} {name}</span>{variant && <span className={s.itemSize}>{variant}</span>}</span>
      </li>;
    })}
  </ul>;
}

/** A table picked on the web is a request until the staff assigns it in «Mesas». */
const tableText = (order: OperationalOrder, code: string) => order.tableSession || order.reservation ? `, mesa ${code}` : `, pidió la mesa ${code}`;

/** «Ops, pedidos» (Y7mCX, ou2VD, JJXML): who, how, what and how much, and one button. */
export function OpsOrderCard({ order, ops }: { order: OperationalOrder; ops: OrderOps }) {
  const late = isLate(order, ops.now);
  const chip = paymentChip(order);
  const more = order.items.length - 3;
  const driver = order.status === "READY" ? order.delivery?.assignment?.driver : null;
  const { onTheWay } = storeState(order);
  return (
    <article className={s.card} data-late={late || undefined}>
      <div className={s.cardHead}>
        <button type="button" id={`order-${order.id}`} className={s.number} onClick={(event) => ops.open(order.id, event.currentTarget)} aria-label={`Ver el pedido #${order.orderNumber}`}>#{order.orderNumber}</button>
        <span className={s.wait}><NavIcon name="timer" size={14} />{formatWait(waitMinutes(order, ops.now))}{late ? ", atrasado" : ""}</span>
      </div>
      <div className={s.who}>
        {order.fulfillment?.customerName && <p className={s.customer}>{order.fulfillment.customerName}</p>}
        <p className={s.mode}><NavIcon name={orderModeIcon(order)} size={16} />{orderMode(order)}{order.orderType === "DINE_IN" && order.fulfillment?.tableCode ? tableText(order, order.fulfillment.tableCode) : ""}{order.orderType === "PICKUP" && order.fulfillment?.scheduledFor ? `, ${formatBoliviaTime(order.fulfillment.scheduledFor)}` : ""}</p>
        {order.reservation && <p className={s.note}>Anticipado para las {formatBoliviaTime(order.reservation.reservedFor)}</p>}
        {driver && <p className={s.note}>Repartidor: {driver.name ?? driver.code}</p>}
        {onTheWay && <p className={s.note}>En camino con {order.delivery?.store?.company ?? "tu delivery"}</p>}
      </div>
      <ShortageNotice order={order} />
      <Items order={order} limit={3} />
      {more > 0 && <button type="button" className={s.moreItems} onClick={(event) => ops.open(order.id, event.currentTarget)}>Y {more} {more === 1 ? "producto" : "productos"} más</button>}
      <div className={s.pay}><strong>{formatMoney(order.total, order.currency)}</strong><span className={s.chip} data-tone={chip.tone}>{chip.label}</span></div>
      <div className={s.cardAction}><OrderAction order={order} ops={ops} /></div>
    </article>
  );
}

/** Units that ran out before the order was paid or accepted. Once the order is ready, the store solved it. */
const missingItems = (order: OperationalOrder) => order.status === "READY" ? [] : order.items.filter((item) => item.shortage);

function PaymentNotice({ order }: { order: OperationalOrder }) {
  const chip = paymentChip(order);
  let text = `${chip.label}.`;
  if (isPaymentVerified(order)) {
    text = order.paymentStatus === "NOT_REQUIRED" ? "Este pedido no se cobra aquí." : order.paidWithQr ? "Pagado con QR." : "Pago verificado.";
    if (order.status === "CONFIRMED") text += missingItems(order).length ? "" : " Ya puedes prepararlo.";
  } else if (order.paymentStatus === "REVIEW_REQUIRED") text = "El banco no confirmó este pago. Consúltalo en Caja, en «Por revisar», antes de preparar.";
  else if (order.cashOnDelivery) text = `El repartidor cobra ${formatMoney(order.total, order.currency)} al entregar.${missingItems(order).length ? "" : " Puedes preparar el pedido."}`;
  else if (canReceiveCashPayment(order)) text = `${chip.label === "Falta pagar" ? "Falta el pago" : chip.label}. Se cobra en Caja. No lo prepares hasta que esté pagado.`;
  else if (isPaymentLocked(order)) text = `${chip.label === "Falta pagar" ? "Falta el pago" : chip.label}. No lo prepares hasta que el banco lo confirme.`;
  return <p className={s.notice} data-tone={chip.tone}><NavIcon name={chip.tone === "ok" ? "check" : "alert"} size={20} /><span>{text}</span></p>;
}

/** Said in the card and, with what to do, in the open order. `canCancel`: the panel offers «Cancelar pedido». */
function ShortageNotice({ order, full, canCancel }: { order: OperationalOrder; full?: boolean; canCancel?: boolean }) {
  const missing = missingItems(order);
  if (!missing.length) return null;
  const names = missing.map((item) => { const { name, variant } = splitVariant(item.name, item.variant); return `${item.quantity} ${name}${variant ? ` (${variant})` : ""}`; }).join(", ");
  return <p role="note" className={s.notice} data-tone="alert"><NavIcon name="alert" size={20} /><span>{full
    ? `No alcanza el stock: ${names}. Consigue el producto o ${canCancel ? "cancela el pedido para devolver el dinero" : "habla con el cliente para acordar un cambio"}.`
    : `No alcanza el stock: ${names}`}</span></p>;
}

const STATUS_NAMES: Partial<Record<string, string>> = { PENDING: "Por confirmar pago", CONFIRMED: "Confirmado", PREPARING: "En preparación", READY: "Listo" };

/** «Ops, pedido abierto» (zMWzf, yxhrX). `cancel` wraps the actions while it asks. */
export function OpsOrderPanel({ order, ops, shared, onClose, cancel }: {
  order: OperationalOrder; ops: OrderOps;
  /** Numbers of the orders that travel together. */
  shared: string[];
  onClose: () => void;
  cancel: ((actions: ReactNode) => ReactNode) | null;
}) {
  const f = order.fulfillment;
  const { onTheWay } = storeState(order);
  const sentAt = order.delivery?.store?.sentAt;
  const driver = order.status === "READY" ? order.delivery?.assignment?.driver : null;
  const action = <OrderAction order={order} ops={ops} panel />;
  const discount = order.discountTotal ?? 0, fee = order.deliveryFee ?? 0;
  const phone = f?.customerPhone?.replace(/[^\d+]/g, "");
  return <>
    <div className={s.panelHead}>
      <div>
        <h2 className={s.panelTitle}>Pedido #{order.orderNumber}</h2>
        <p className={s.panelSub}>{onTheWay
          ? `Envío con tu delivery.${sentAt ? ` En camino desde las ${formatBoliviaTime(sentAt)}.` : ""}`
          : `${STATUS_NAMES[order.status] ?? "Pedido"}. Pedido a las ${formatBoliviaTime(order.createdAt)}, hace ${formatWait(waitMinutes(order, ops.now))}.`}</p>
      </div>
      <button type="button" className={s.close} onClick={onClose} aria-label="Cerrar el pedido" autoFocus><NavIcon name="x" /></button>
    </div>
    {onTheWay ? <OpsStoreDeliveryNotice order={order} /> : <PaymentNotice order={order} />}
    <ShortageNotice order={order} full canCancel={Boolean(cancel)} />
    {order.delivery?.isShared && <div className={s.box} data-ops-shared-delivery="true">
      <strong>Entrega conjunta de {order.delivery.memberCount} pedidos</strong>
      <p>Van juntos: {shared.map((number) => `#${number}`).join(", ")}. Este es el {order.delivery.relationshipRole === "PRIMARY" ? "principal" : "adicional"}.</p>
    </div>}
    {order.reservation && <div className={s.box}>
      <strong>Preparar para las {formatBoliviaTime(order.reservation.reservedFor)}</strong>
      <p>Pedido anticipado de la reserva {order.reservation.reservationCode}. Se une a la mesa cuando el cliente llega.</p>
    </div>}

    <section className={s.section} aria-labelledby="order-products">
      <h3 id="order-products" className={s.sectionTitle}>Productos</h3>
      <OrderLines order={order} />
      {fee > 0 && <p className={s.row}><span>Envío</span><span>{formatMoney(fee, order.currency)}</span></p>}
      {discount > 0 && <p className={s.row}><span>Descuento</span><span>−{formatMoney(discount, order.currency)}</span></p>}
      <p className={s.total}><span>Total</span><strong>{formatMoney(order.total, order.currency)}</strong></p>
    </section>

    {f && (f.customerName || f.customerPhone || f.tableCode || f.scheduledFor || f.deliveryAddress || f.customerNotes) && <section className={s.section} aria-labelledby="order-customer">
      <h3 id="order-customer" className={s.sectionTitle}>Cliente</h3>
      {(f.customerName || f.customerPhone) && <div className={s.client}>
        <div>{f.customerName && <p className={s.clientName}>{f.customerName}</p>}{f.customerPhone && <p className={s.clientPhone}>{f.customerPhone}</p>}</div>
        {phone && <a className={s.call} href={`tel:${phone}`}><NavIcon name="phone" size={18} />Llamar</a>}
      </div>}
      <p className={s.mode}><NavIcon name={orderModeIcon(order)} size={18} />{orderMode(order)}{order.orderType === "DINE_IN" && f.tableCode ? tableText(order, f.tableCode) : ""}{order.orderType === "PICKUP" && f.scheduledFor ? `, ${formatBoliviaTime(f.scheduledFor)}` : ""}</p>
      {f.deliveryAddress && <p className={s.address}><NavIcon name="map" size={18} /><span>{f.deliveryAddress}</span></p>}
      {driver && <p className={s.address}><NavIcon name="bike" size={18} /><span>Repartidor: {driver.name ?? driver.code}{driver.name && driver.code ? ` (${driver.code})` : ""}</span></p>}
      {f.customerNotes && <p className={s.box}><strong>Nota</strong><span>{f.customerNotes}</span></p>}
    </section>}

    {order.shipCity && <OpsShipmentInfo orderId={order.id} />}
    <OpsOrderHistory order={order} />
    <div className={s.panelActions}>{cancel ? cancel(action) : action}</div>
  </>;
}

/** The products with photo, size and amount; used by the order panel and by Caja. */
export function OrderLines({ order }: { order: Pick<OperationalOrder, "items" | "currency"> }) {
  if (!order.items.length) return <p role="alert" className={s.notice} data-tone="alert"><span>No se pudo obtener el detalle. Actualiza el pedido antes de cobrar.</span></p>;
  return <ul className={s.lines} aria-label="Productos del pedido">
    {order.items.map((item, index) => {
      const { name, variant } = splitVariant(item.name, item.variant);
      return <li key={`${item.productId ?? "historical"}-${index}`} className={s.line}>
        <ProductPhoto src={item.imageUrl} size="l" />
        <span className={s.itemText}><span className={s.lineName}>{item.quantity} {name}</span>{variant && <span className={s.lineSize}>{variant}</span>}</span>
        <strong>{formatMoney(Number(item.lineTotal), order.currency)}</strong>
      </li>;
    })}
  </ul>;
}
