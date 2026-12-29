import { ConflictException } from '@nestjs/common';

import type { DatabaseService } from '../core/database/database.service';
import { OrderLifecycleService } from '../commerce/order/order-lifecycle.service';
import { assertNoOpenQr } from './open-qr';

const ORDER = '11111111-1111-4111-8111-111111111111';

function setup(openQr: boolean) {
  const updates: string[] = [];
  const query = jest.fn((text: string) => {
    const sql = text.replace(/\s+/g, ' ').trim();
    if (sql.startsWith('update')) updates.push(sql);
    let rows: unknown[] = [];
    if (sql.includes('from public.order_payments')) rows = openQr ? [{}] : [];
    else if (sql.startsWith('update public.orders'))
      rows = [{ id: ORDER, status: 'CANCELLED' }];
    else if (sql.includes('from public.orders'))
      rows = [
        {
          id: ORDER,
          order_number: '10',
          order_type: 'TAKEAWAY',
          status: 'PENDING',
          payment_status: 'AWAITING_CONFIRMATION',
        },
      ];
    return Promise.resolve({ rows, rowCount: rows.length });
  });
  const service = new OrderLifecycleService({
    withTransaction: (work: (c: unknown) => unknown) => work({ query }),
  } as unknown as DatabaseService);
  const cancel = () =>
    service.updateOrderStatus(ORDER, 'CANCELLED', {
      tenantId: 't',
      branchId: 'b',
      role: 'CASHIER',
    });
  return { cancel, updates, query };
}

describe('cancelling an unpaid order', () => {
  it('is refused while its QR can still be paid', async () => {
    const { cancel, updates } = setup(true);
    await expect(cancel()).rejects.toBeInstanceOf(ConflictException);
    expect(updates).toHaveLength(0);
  });

  it('goes on when no QR is open', async () => {
    const { cancel } = setup(false);
    await expect(cancel()).resolves.toMatchObject({ status: 'CANCELLED' });
  });

  it('asks only about QR payments of that order', async () => {
    const query = jest.fn(() => Promise.resolve({ rows: [], rowCount: 0 }));
    await assertNoOpenQr({ query } as never, ORDER);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("method = 'QR'"),
      [ORDER, 2],
    );
  });
});
