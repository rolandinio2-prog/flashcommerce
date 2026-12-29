import type { DatabaseService } from '../../core/database/database.service';
import type { StaffSessionPrincipal } from '../../core/staff/staff.types';
import { refundOpenRows } from '../../payments/settlements/refund-settlement';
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
    expect(seen[0].split("e.kind='SALE'")).toHaveLength(3);
    expect(
      seen.find((s) => s.includes('into public.tenant_ledger_entries')),
    ).toMatch(SALE);

    await refundOpenRows({ query } as never, '2027-01-05');
    expect(seen.at(-1)).toMatch(SALE);
  });
});
