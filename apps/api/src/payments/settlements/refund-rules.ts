/** LQ5 rules for returns of QR-paid orders, kept pure for tests. */

export const REFUND_DAYS = 7;

export const REFUND_REASONS = [
  'Llegó en mal estado',
  'Producto equivocado',
  'Faltó un producto',
  'El cliente se arrepintió',
  'Otro motivo',
] as const;

export interface RefundLine {
  id: string;
  name: string;
  quantity: number;
  lineTotal: number;
}

export interface RefundPick {
  orderItemId: string;
  quantity: number;
}

/** The reason stored when the order was cancelled after being paid by QR. */
export const CANCELLED_REASON = 'El pedido se canceló';

const cents = (v: number) => Math.round(v * 100) / 100;

/**
 * What the customer gets back and the commission FastPay gives back to the business.
 * Lines are refunded at their share of the price paid (after the order discount); the delivery
 * fee never is. The commission returned is proportional to the products base it was charged on.
 */
export function computeRefund(
  lines: RefundLine[],
  picks: RefundPick[],
  order: { subtotal: number; discountTotal: number; commission: number },
) {
  const chosen: {
    id: string;
    name: string;
    quantity: number;
    amount: number;
  }[] = [];
  const seen = new Set<string>();
  for (const p of picks) {
    const line = lines.find((l) => l.id === p.orderItemId);
    if (!line) throw new Error('Ese producto no es de este pedido.');
    if (seen.has(line.id)) throw new Error('Un producto está repetido.');
    seen.add(line.id);
    const q = Math.floor(Number(p.quantity));
    if (!(q >= 1 && q <= line.quantity))
      throw new Error(`La cantidad de ${line.name} no es válida.`);
    chosen.push({
      id: line.id,
      name: line.name,
      quantity: q,
      amount: (line.lineTotal * q) / line.quantity,
    });
  }
  if (!chosen.length) throw new Error('Elige al menos un producto.');
  const base = Math.max(order.subtotal - order.discountTotal, 0);
  const factor = order.subtotal > 0 ? base / order.subtotal : 0;
  const raw = chosen.reduce((s, c) => s + c.amount, 0);
  const amount = cents(raw * factor);
  if (amount <= 0) throw new Error('Esta devolución no tiene monto.');
  const commission =
    base > 0
      ? cents(Math.min(order.commission, (order.commission * amount) / base))
      : 0;
  return {
    amount,
    commissionReturned: Math.min(commission, amount),
    items: chosen.map((c) => ({
      orderItemId: c.id,
      name: c.name,
      quantity: c.quantity,
      amount: cents(c.amount * factor),
    })),
  };
}

/**
 * An order cancelled after being paid by QR: the customer gets back everything paid, delivery fee
 * included, and the business its whole commission, so its balance ends at zero for that order.
 */
export function computeCancelledRefund(
  lines: RefundLine[],
  order: { paid: number; commission: number },
) {
  const amount = cents(order.paid);
  if (amount <= 0) throw new Error('Esta devolución no tiene monto.');
  return {
    amount,
    commissionReturned: Math.min(cents(order.commission), amount),
    items: lines.map((l) => ({
      orderItemId: l.id,
      name: l.name,
      quantity: l.quantity,
      amount: cents(l.lineTotal),
    })),
  };
}

/** Last day a return can be registered, from the day the order was delivered or completed. */
export function refundDeadline(doneDate: string) {
  const d = new Date(`${doneDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + REFUND_DAYS);
  return d.toISOString().slice(0, 10);
}
