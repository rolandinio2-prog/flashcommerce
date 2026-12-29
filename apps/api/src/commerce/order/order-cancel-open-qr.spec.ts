import type { DatabaseService } from '../../core/database/database.service';
import type { StaffSessionPrincipal } from '../../core/staff/staff.types';
import { OrderLifecycleService } from './order-lifecycle.service';

const ID = '11111111-1111-4111-8111-111111111111';
const staff = {
  tenantId: ID,
  branchId: ID,
  userId: ID,
  role: 'ADMIN',
} as unknown as StaffSessionPrincipal;

/** Every QR lookup finds an open one: only the order's own state changes. */
function setup(status: string, paymentStatus: string) {
  const writes: string[] = [];
  const query = (text: string) => {
    const sql = text.replace(/\s+/g, ' ').trim();
    if (sql.startsWith('update public.orders')) writes.push(sql);
    let rows: unknown[] = [];
    if (sql.startsWith('select id::text, order_number'))
      rows = [
        {
          id: ID,
          order_number: '7',
          tracking_token: ID,
          tenant_id: ID,
          branch_id: ID,
          order_type: 'TAKEAWAY',
          status,
          payment_status: paymentStatus,
          reservation_id: null,
          scheduled_for: null,
        },
      ];
    else if (sql.includes('REVIEW_REQUIRED')) rows = [{}];
    else if (sql.startsWith('update public.orders'))
      rows = [{ id: ID, order_number: '7', status: 'CANCELLED' }];
    return Promise.resolve({ rows, rowCount: rows.length });
  };
  const service = new OrderLifecycleService({
    query,
    withTransaction: (work: (c: { query: typeof query }) => unknown) =>
      Promise.resolve(work({ query })),
  } as unknown as DatabaseService);
  return {
    writes,
    cancel: () => service.updateOrderStatus(ID, 'CANCELLED', staff),
  };
}

describe('cancelling an order with an open QR', () => {
  it.each(['PENDING', 'CONFIRMED'])('is refused in %s', async (status) => {
    const t = setup(status, 'AWAITING_CONFIRMATION');
    await expect(t.cancel()).rejects.toThrow('QR abierto');
    expect(t.writes).toHaveLength(0);
  });

  it('is not blocked once the order is paid', async () => {
    const t = setup('CONFIRMED', 'PAID');
    await t.cancel();
    expect(t.writes).toHaveLength(1);
  });
});
