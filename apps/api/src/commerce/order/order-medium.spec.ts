import type { DatabaseService } from '../../core/database/database.service';
import { LiveHoldsService } from '../../live/live-holds.service';
import { CheckoutService, sameOrderData } from './checkout.service';
import type { OrderTrackingService } from './order-tracking.service';

const ID = '11111111-1111-4111-8111-111111111111';
const fulfillment = {
  scheduledFor: null,
  customerName: 'Ana Paz',
  customerPhone: '70123456',
  deliveryAddress: null,
  customerNotes: null,
};
const order = { orderType: 'TAKEAWAY', fulfillment };
const input = {
  cartToken: ID,
  orderType: 'TAKEAWAY',
  customerName: ' Ana Paz ',
  customerPhone: '70123456',
};

describe('a repeated checkout', () => {
  it('returns the order the cart already became and opens no transaction', async () => {
    const withTransaction = jest.fn();
    const db = {
      withTransaction,
      query: () => Promise.resolve({ rows: [{ id: ID, tracking_token: 't' }] }),
    } as unknown as DatabaseService;
    const checkout = new CheckoutService(
      db,
      {} as never,
      {
        getOrderTracking: () => Promise.resolve(order),
      } as unknown as OrderTrackingService,
      {} as never,
      {} as never,
    );
    await expect(checkout.createOrder(input)).resolves.toMatchObject({
      id: ID,
      replayed: 'SAME',
    });
    await expect(
      checkout.createOrder({ ...input, customerPhone: '70999999' }),
    ).resolves.toMatchObject({ id: ID, replayed: 'CHANGED' });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it('notices what changed since the first try', () => {
    expect(sameOrderData(input, order)).toBe(true);
    for (const change of [
      { orderType: 'PICKUP' },
      { customerName: 'Otra' },
      { deliveryAddress: 'Av. Nueva 1' },
      { customerNotes: 'Sin ají' },
      { scheduledFor: '2027-01-01T12:00:00Z' },
    ])
      expect(sameOrderData({ ...input, ...change }, order)).toBe(false);
  });
});

describe('a live hold with an open QR', () => {
  it('does not take another garment', async () => {
    const writes: string[] = [];
    const query = (sql: string) => {
      if (/insert into|update public\.orders/.test(sql)) writes.push(sql);
      if (sql.includes('from public.live_sessions'))
        return Promise.resolve({
          rowCount: 1,
          rows: [
            { tenant_id: ID, branch_id: ID, status: 'LIVE', hold_minutes: 10 },
          ],
        });
      if (sql.includes('from public.products p'))
        return Promise.resolve({
          rowCount: 1,
          rows: [{ name: 'Blusa', sku: null, price: '90' }],
        });
      if (sql.includes('from public.live_hold_orders where session_id'))
        return Promise.resolve({
          rowCount: 1,
          rows: [{ order_id: ID, seconds: 300 }],
        });
      if (sql.includes('as free'))
        return Promise.resolve({ rowCount: 1, rows: [{ free: true }] });
      if (sql.includes('from public.order_payments'))
        return Promise.resolve({ rowCount: 1, rows: [{}] });
      return Promise.resolve({ rowCount: 0, rows: [] });
    };
    const holds = new LiveHoldsService({
      query,
      withTransaction: (work: (c: { query: typeof query }) => unknown) =>
        Promise.resolve(work({ query })),
    } as unknown as DatabaseService);
    jest.spyOn(holds, 'tick').mockResolvedValue(undefined);
    await expect(
      holds.hold(ID, {
        productId: ID,
        name: 'Ana',
        phone: '70123456',
        holder: 'abcdefghijklmnop1234',
      }),
    ).rejects.toThrow('ya tiene un QR para pagar');
    expect(writes).toHaveLength(0);
  });
});
