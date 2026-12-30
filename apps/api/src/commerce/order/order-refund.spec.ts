import { BadRequestException } from '@nestjs/common';

import type { DatabaseService } from '../../core/database/database.service';
import {
  OPERATION_KEY,
  OPERATIONS_POLICY,
} from '../../core/operations/operations-policy';
import type { StaffSessionPrincipal } from '../../core/staff/staff.types';
import { refundOpenRows } from '../../payments/settlements/refund-settlement';
import { OpsOrderController } from './ops-order.controller';
import { OrderRefundService } from './order-refund.service';

const ID = '11111111-1111-4111-8111-111111111111';
const SALE =
  /exists \(select 1 from public\.tenant_ledger_entries e where e\.order_id=\S+ and e\.kind='SALE'\)/;
const flat = (sql: string) => sql.replace(/\s+/g, ' ');

describe('returns of a simulated sale', () => {
  it('are offered, registered in the ledger and transferred only with a real sale behind', async () => {
    const seen: string[] = [];
    const query = (sql: string) => {
      seen.push(flat(sql));
      const rows = sql.includes('with done as')
        ? [
            {
              id: ID,
              cancelled: true,
              paid_amount: '50',
              total: '50',
              commission: '0',
              items: [{ id: ID, name: 'Blusa', quantity: 1, lineTotal: 50 }],
            },
          ]
        : [{ id: ID, account_number: '12345678' }];
      return Promise.resolve({ rows, rowCount: rows.length });
    };
    const service = new OrderRefundService({
      query,
      withTransaction: (work: (c: { query: typeof query }) => unknown) =>
        Promise.resolve(work({ query })),
    } as unknown as DatabaseService);
    await service.create(
      { tenantId: ID, branchId: ID, userId: ID } as StaffSessionPrincipal,
      ID,
      {
        account: {
          bank: 'BCP',
          accountNumber: '12345678',
          holderName: 'Ana Paz',
          holderDocument: '1234567',
        },
      },
    );
    // Both delivered and cancelled orders need the sale (or a test store).
    const read = seen.find((s) => s.includes('with done as')) ?? '';
    expect(read.split("e.kind='SALE'")).toHaveLength(3);
    expect(
      seen.find((s) => s.includes('into public.tenant_ledger_entries')),
    ).toMatch(SALE);

    await refundOpenRows({ query } as never, '2027-01-05');
    expect(seen.at(-1)).toMatch(SALE);
  });
});

describe('the account of the customer', () => {
  const good = {
    bank: 'BCP',
    accountNumber: '12345678',
    holderName: 'Ana Paz',
    holderDocument: '1234567',
  };

  it.each([
    [
      'a number too long, instead of cutting it',
      { accountNumber: '1'.repeat(31) },
    ],
    ['a number with only dashes', { accountNumber: '-----' }],
    ['a number with letters', { accountNumber: '12345abc' }],
    [
      'a document too long, instead of cutting it',
      { holderDocument: '1'.repeat(21) },
    ],
    ['no bank', { bank: '' }],
    ['no holder', { holderName: '' }],
  ])('is refused with %s', async (_, wrong) => {
    const withTransaction = jest.fn();
    const service = new OrderRefundService({
      withTransaction,
    } as unknown as DatabaseService);
    await expect(
      service.create({} as StaffSessionPrincipal, ID, {
        account: { ...good, ...wrong },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe('who can see and register returns', () => {
  it.each(['getRefundableOrders', 'registerRefund'] as const)(
    '%s is only for administration and management',
    (route) => {
      const handler = Object.getOwnPropertyDescriptor(
        OpsOrderController.prototype,
        route,
      )?.value as object;
      expect(Reflect.getMetadata(OPERATION_KEY, handler)).toBe('orders.refund');
      expect(OPERATIONS_POLICY['orders.refund'].roles).toEqual([
        'ADMIN',
        'MANAGER',
      ]);
    },
  );
});
