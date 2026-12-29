/** One step of an order as Ops shows it. `at` is always a stored time: nothing is guessed. */
export interface OrderHistoryEvent {
  at: string;
  type:
    | 'RECEIVED'
    | 'QR_CREATED'
    | 'QR_EXPIRED'
    | 'PAID_QR'
    | 'PAID_CASH'
    | 'CONFIRMED'
    | 'PREPARING'
    | 'READY'
    | 'COMPLETED'
    | 'CANCELLED'
    | 'ASSIGNED'
    | 'ACCEPTED'
    | 'PICKED_UP'
    | 'EN_ROUTE'
    | 'ARRIVED'
    | 'DELIVERED'
    | 'SHIPPED'
    // What the driver reported with «Problema».
    | 'PROBLEM_NO_ANSWER'
    | 'PROBLEM_ADDRESS'
    | 'PROBLEM_REFUSED'
    | 'PROBLEM_INCIDENT';
  /** Store's own delivery or courier company. */
  company: string | null;
  /** Who carries it. */
  driver: string | null;
}

const SAME_STEP_MS = 10_000;

/** Two rows that tell the same step become one: the payment says «Confirmado», the delivery says «Completado». */
export function foldOrderHistory(
  events: OrderHistoryEvent[],
): OrderHistoryEvent[] {
  const paid = events
    .filter((e) => e.type === 'PAID_QR' || e.type === 'PAID_CASH')
    .map((e) => Date.parse(e.at));
  const closed = events.some(
    (e) => e.type === 'DELIVERED' || e.type === 'SHIPPED',
  );
  return events.filter((e) => {
    if (e.type === 'CONFIRMED')
      return !paid.some(
        (at) => Math.abs(at - Date.parse(e.at)) <= SAME_STEP_MS,
      );
    return e.type !== 'COMPLETED' || !closed;
  });
}
