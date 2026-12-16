import { foldOrderHistory, type OrderHistoryEvent } from './order-history';

const event = (
  type: OrderHistoryEvent['type'],
  at: string,
): OrderHistoryEvent => ({
  type,
  at: `2026-12-16T${at}Z`,
  company: null,
  driver: null,
});
const types = (list: OrderHistoryEvent[]) =>
  foldOrderHistory(list).map((e) => e.type);

describe('foldOrderHistory', () => {
  it('tells the payment once when it confirms the order', () => {
    expect(
      types([
        event('RECEIVED', '12:04:00'),
        event('PAID_QR', '12:05:00'),
        event('CONFIRMED', '12:05:01'),
      ]),
    ).toEqual(['RECEIVED', 'PAID_QR']);
  });

  it('keeps a confirmation that happened on its own', () => {
    expect(
      types([event('CONFIRMED', '12:05:00'), event('PAID_CASH', '12:40:00')]),
    ).toEqual(['CONFIRMED', 'PAID_CASH']);
  });

  it('tells the end once for deliveries and parcels, and keeps it for the rest', () => {
    expect(
      types([event('DELIVERED', '12:50:00'), event('COMPLETED', '12:50:00')]),
    ).toEqual(['DELIVERED']);
    expect(
      types([event('SHIPPED', '12:50:00'), event('COMPLETED', '12:50:00')]),
    ).toEqual(['SHIPPED']);
    expect(
      types([event('READY', '12:40:00'), event('COMPLETED', '12:50:00')]),
    ).toEqual(['READY', 'COMPLETED']);
  });
});
