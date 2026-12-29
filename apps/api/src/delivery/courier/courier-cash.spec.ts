import type { DatabaseService } from '../../core/database/database.service';
import { CourierCashService } from './courier-cash.service';

const ID = '11111111-1111-4111-8111-111111111111';
const staff = { tenantId: ID, branchId: ID, userId: ID };

function setup(amounts: string[]) {
  const settlements: unknown[][] = [];
  const query = (sql: string, params: unknown[] = []) => {
    let rows: unknown[] = [];
    if (sql.includes('tenant_products')) rows = [{ ok: true }];
    else if (sql.includes('from public.delivery_driver_branches')) rows = [{}];
    else if (sql.includes('for update of c'))
      rows = amounts.map((amount, i) => ({ id: String(i), amount }));
    else if (sql.includes('into public.delivery_cash_settlements')) {
      settlements.push(params);
      rows = [{ id: ID, settled_at: 'now' }];
    }
    return Promise.resolve({ rows, rowCount: rows.length });
  };
  const service = new CourierCashService({
    query,
    withTransaction: (work: (c: { query: typeof query }) => unknown) =>
      Promise.resolve(work({ query })),
  } as unknown as DatabaseService);
  return { service, settlements };
}

describe('driver cash remittance', () => {
  it('records nothing when the driver collected again while the cashier was counting', async () => {
    const t = setup(['100.00', '50.00']);
    await expect(
      t.service.remit(staff, {
        driverId: ID,
        expectedAmount: 100,
        receivedAmount: 100,
      }),
    ).rejects.toThrow('cambió mientras lo contabas');
    expect(t.settlements).toHaveLength(0);
  });

  it('asks to reload when the page does not say what the cashier saw', async () => {
    const t = setup(['100.00']);
    await expect(
      t.service.remit(staff, { driverId: ID, receivedAmount: 100 }),
    ).rejects.toThrow('Recarga la página');
    expect(t.settlements).toHaveLength(0);
  });

  it('records the difference when the total is the one the cashier saw', async () => {
    const t = setup(['0.10', '0.20']);
    await expect(
      t.service.remit(staff, {
        driverId: ID,
        expectedAmount: 0.3,
        receivedAmount: 0.2,
      }),
    ).resolves.toMatchObject({ expectedAmount: 0.3, differenceAmount: -0.1 });
    expect(t.settlements).toHaveLength(1);
  });
});
