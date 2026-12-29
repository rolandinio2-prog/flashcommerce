"use client";

import { useEffect, useRef, useState } from "react";

import { getOrderHistory, type OperationalOrder, type OrderHistoryEvent } from "../../../../lib/flash-api";
import s from "./ops-order-history.module.css";

const RECEIVED: Partial<Record<string, string>> = {
  PUBLIC_MENU: "Pedido recibido desde la tienda en línea",
  TABLE_QR: "Pedido recibido desde el QR de la mesa",
  BRANCH_QR: "Pedido recibido desde el QR de la sucursal",
  OPS_STAFF: "Pedido registrado en caja",
};

type HistoryOrder = Pick<OperationalOrder, "id" | "orderOrigin" | "status" | "paymentStatus"> & Partial<Pick<OperationalOrder, "delivery">>;

function text(e: OrderHistoryEvent, order: HistoryOrder) {
  // The driver field may carry the phone: «Marco, +591 7 654 3210».
  const driver = e.driver?.split(",")[0].trim() || null;
  const reporter = driver?.split(/\s+/)[0] ?? "El repartidor";
  switch (e.type) {
    case "RECEIVED": return RECEIVED[order.orderOrigin] ?? "Pedido recibido";
    case "QR_CREATED": return "QR generado";
    case "QR_EXPIRED": return "El QR venció sin pago";
    case "PAID_QR": return "Pagado con QR";
    case "PAID_CASH": return "Cobrado en efectivo";
    case "CONFIRMED": return "Confirmado";
    case "PREPARING": return "En preparación";
    case "READY": return "Listo";
    case "COMPLETED": return "Pedido completado";
    case "CANCELLED": return "Cancelado";
    case "ASSIGNED": return driver ? `Asignado a ${driver}` : "Repartidor asignado";
    case "ACCEPTED": return driver ? `${driver} aceptó el envío` : "El repartidor aceptó el envío";
    case "PICKED_UP": return `${reporter} recogió el pedido`;
    case "EN_ROUTE":
      if (e.company) return `En camino con ${e.company}${driver ? `, conductor ${driver}` : ""}`;
      return driver ? `En camino con ${driver}` : "En camino";
    case "ARRIVED": return driver ? `${driver} llegó al destino` : "El repartidor llegó al destino";
    case "DELIVERED": return driver ? `Entregado por ${driver}` : "Entregado";
    case "SHIPPED": return e.company ? `Enviado por ${e.company}` : "Encomienda enviada";
    case "PROBLEM_ADDRESS": return `${reporter} avisó: no encuentra la dirección`;
    case "PROBLEM_NO_ANSWER": return `${reporter} avisó: el cliente no contesta`;
    case "PROBLEM_REFUSED": return `${reporter} avisó: el cliente ya no quiere el pedido`;
    case "PROBLEM_INCIDENT": return `${reporter} avisó: tuvo un percance en el camino`;
    default: return null;
  }
}

const part = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleString("es-BO", { timeZone: "America/La_Paz", hour12: false, ...options });

/** «12:04», or «15/12, 12:04» when it was another day. */
function when(iso: string) {
  const time = part(iso, { hour: "2-digit", minute: "2-digit" });
  const day = (v: string) => part(v, { day: "2-digit", month: "2-digit" });
  return day(iso) === day(new Date().toISOString()) ? time : `${day(iso)}, ${time}`;
}

/** «Historial» of the order panel (Pencil S0bhFh): read again whenever the order, its payment or its delivery changes. */
export default function OpsOrderHistory({ order, revision }: { order: HistoryOrder; /** Changes when something outside the order does. */ revision?: string }) {
  const [events, setEvents] = useState<OrderHistoryEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const d = order.delivery;
  const version = [order.status, order.paymentStatus, d?.status, d?.assignment?.status, d?.store?.company, d?.store?.driver, revision].join("|");

  useEffect(() => {
    const controller = new AbortController();
    getOrderHistory(order.id, controller.signal)
      .then((r) => { setEvents(r.events); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [order.id, version, attempt]);

  return (
    <section className={s.history} aria-labelledby="order-history">
      <h3 id="order-history" ref={title} tabIndex={-1} className={s.title}>Historial</h3>
      {failed && (
        <div role="alert" className={s.failed}>
          <p>No pudimos {events ? "actualizar" : "cargar"} el historial.</p>
          <button type="button" onClick={() => { title.current?.focus(); /* the button goes away: keep the keyboard in the panel */ setFailed(false); setAttempt((n) => n + 1); }}>Reintentar</button>
        </div>
      )}
      {!events && !failed && <p className={s.muted} role="status">Cargando historial…</p>}
      {events && (
        <ol className={s.events}>
          {events.map((e) => {
            const label = text(e, order);
            return label && <li key={`${e.type}-${e.at}`}><time dateTime={e.at}>{when(e.at)}</time><span>{label}</span></li>;
          })}
        </ol>
      )}
    </section>
  );
}
