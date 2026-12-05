/** Customer-facing texts for order and payment states, and store initials. Moved unchanged out of FlashMenuClient. */
import type { OrderPaymentStatus } from "../../../lib/flash-api";

/** "Mr. Pollo" → "MP", "Boutique Lisbeth" → "BL". */
export function storeInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0]?.slice(0, 2) ?? "").toUpperCase();
}

// =========================================================
// ESTADOS DEL PEDIDO - TEXTOS PARA EL CLIENTE
//
// El backend seguirá trabajando con:
// PENDING, CONFIRMED, PREPARING, READY, etc.
//
// Aquí solamente traducimos esos estados técnicos
// a textos amigables para mostrar en pantalla.
// =========================================================

export function getCustomerOrderStatusLabel(status: string): string {
  switch (status) {
    case "PENDING":
      return "Pedido recibido";

    case "CONFIRMED":
      return "Pedido confirmado";

    case "PREPARING":
      return "En preparación";

    case "READY":
      return "Listo";

    case "COMPLETED":
      return "Pedido entregado";

    case "CANCELLED":
      return "Pedido cancelado";

    default:
      return status;
  }
}

export function getCustomerOrderStatusMessage(
  status: string,
  paymentStatus?: OrderPaymentStatus,
): string {
  switch (status) {
    case "PENDING":
      if (
        paymentStatus === "PENDING" ||
        paymentStatus === "AWAITING_CONFIRMATION"
      ) {
        return "Tu pedido empezará a prepararse cuando confirmemos el pago.";
      }

      return "Recibimos tu pedido y estamos esperando confirmarlo.";

    case "CONFIRMED":
      return "Tu pedido fue confirmado por el restaurante.";

    case "PREPARING":
      return "Estamos preparando tu pedido.";

    case "READY":
      return "Tu pedido está listo.";

    case "COMPLETED":
      return "Tu pedido fue completado.";

    case "CANCELLED":
      return "Este pedido fue cancelado.";

    default:
      return "";
  }
}

export function getCustomerPaymentStatusLabel(status: OrderPaymentStatus): string {
  switch (status) {
    case "NOT_REQUIRED":
      return "No requerido";

    case "PENDING":
      return "Pendiente";

    case "AWAITING_CONFIRMATION":
      return "Esperando confirmación";

    case "PAID":
      return "Pagado";

    case "FAILED":
      return "Fallido";

    case "EXPIRED":
      return "Expirado";

    case "CANCELLED":
      return "Cancelado";

    case "REFUND_PENDING":
      return "Reembolso pendiente";

    case "REFUNDED":
      return "Reembolsado";

    case "REVIEW_REQUIRED":
      return "Revisión requerida";
  }
}
