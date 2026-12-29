import type { OperationalOrder, OperationalOrderStatus, OrderPaymentStatus } from "../../../../lib/flash-api";

/** How an order reads in Ops and Caja (T7, design/web/PLAN.md). */

/** An order waiting this long (minutes) without being ready is shown as late. */
export const LATE_AFTER_MINUTES = 15;

export const waitMinutes = (order: OperationalOrder, now: number) => Math.max(0, Math.floor((now - new Date(order.createdAt).getTime()) / 60000));
export const isLate = (order: OperationalOrder, now: number) => order.status !== "READY" && waitMinutes(order, now) >= LATE_AFTER_MINUTES;

/** «18 min», «2 h 5 min», «3 días». */
export function formatWait(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) {
    const rest = minutes % 60;
    return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
  }
  const days = Math.floor(minutes / (24 * 60));
  return days === 1 ? "1 día" : `${days} días`;
}

export function formatBoliviaTime(value: string) {
  return new Date(value).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/La_Paz" });
}

const ORDER_TYPES: Record<string, string> = { DINE_IN: "En el local", TAKEAWAY: "Para llevar", PICKUP: "Recoger programado", DELIVERY: "Envío" };
export const orderMode = (order: OperationalOrder) => order.shipCity ? `Encomienda a ${order.shipCity}` : ORDER_TYPES[order.orderType] ?? order.orderType;
export const orderModeIcon = (order: OperationalOrder) =>
  order.shipCity ? "package" : order.orderType === "DELIVERY" ? "bike" : order.orderType === "DINE_IN" ? "tables" : "bag";

/**
 * The name and the size of a sold product: «Blusa (Talla M)» is «Blusa» and «Talla M». The name is the one
 * of the sale; if the product was renamed since, it is shown whole and without today's size.
 */
export function splitVariant(name: string, variant: string | null | undefined): { name: string; variant: string | null } {
  const tail = variant ? ` (${variant})` : "";
  return tail && name.length > tail.length && name.endsWith(tail) ? { name: name.slice(0, -tail.length), variant: variant! } : { name, variant: null };
}

export const isPaymentVerified = (order: OperationalOrder) => order.paymentStatus === "PAID" || order.paymentStatus === "NOT_REQUIRED";

const PAYMENT_LABELS: Record<OrderPaymentStatus, string> = {
  NOT_REQUIRED: "Sin cobro",
  PENDING: "Falta pagar",
  AWAITING_CONFIRMATION: "Falta pagar",
  PAID: "Pagado",
  FAILED: "Pago fallido",
  EXPIRED: "QR vencido",
  CANCELLED: "Pago cancelado",
  REFUND_PENDING: "Por devolver",
  REFUNDED: "Devuelto",
  REVIEW_REQUIRED: "Revisar pago",
};

export type Tone = "ok" | "neutral" | "alert";
export function paymentChip(order: OperationalOrder): { label: string; tone: Tone } {
  if (isPaymentVerified(order)) return { label: order.paidWithQr ? "QR pagado" : PAYMENT_LABELS[order.paymentStatus], tone: "ok" };
  if (order.paymentStatus === "REVIEW_REQUIRED") return { label: PAYMENT_LABELS.REVIEW_REQUIRED, tone: "alert" };
  if (order.cashOnDelivery) return { label: "Efectivo al recibir", tone: "neutral" };
  return { label: PAYMENT_LABELS[order.paymentStatus], tone: order.paymentStatus === "FAILED" || order.paymentStatus === "CANCELLED" ? "alert" : "neutral" };
}

export function getNextStatus(status: OperationalOrderStatus): OperationalOrderStatus | null {
  switch (status) {
    case "PENDING": return "CONFIRMED";
    case "CONFIRMED": return "PREPARING";
    case "PREPARING": return "READY";
    case "READY": return "COMPLETED";
    default: return null;
  }
}

export function getActionLabel(status: OperationalOrderStatus) {
  switch (status) {
    case "PENDING": return "Confirmar pedido";
    case "CONFIRMED": return "Iniciar preparación";
    case "PREPARING": return "Marcar listo";
    case "READY": return "Completar pedido";
    default: return "Continuar";
  }
}

export function isPaymentLocked(order: OperationalOrder): boolean {
  const next = getNextStatus(order.status);
  // Cash on delivery: the driver collects it, so the kitchen may prepare it.
  return (next === "CONFIRMED" || next === "PREPARING") && !isPaymentVerified(order) && !order.cashOnDelivery;
}

/** An order placed with a reservation is prepared from one hour before it. */
export const preparationOpens = (order: OperationalOrder) => order.reservation ? new Date(order.reservation.reservedFor).getTime() - 60 * 60 * 1000 : null;
export function isPreparationLocked(order: OperationalOrder, now: number): boolean {
  const opens = preparationOpens(order);
  return order.status === "CONFIRMED" && opens !== null && opens > now;
}

/** What a late order is waiting for: «espera el pago hace 42 min». */
export function lateReason(order: OperationalOrder, now: number) {
  const wait = formatWait(waitMinutes(order, now));
  if (order.status === "PENDING") return `espera el pago hace ${wait}`;
  if (order.status === "CONFIRMED") return `espera preparación hace ${wait}`;
  return `en preparación hace ${wait}`;
}
