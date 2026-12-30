import { randomUUID } from 'crypto';

import { OrderRefundService } from '../../src/commerce/order/order-refund.service';
import type { DatabaseService } from '../../src/core/database/database.service';
import type { StaffSessionPrincipal } from '../../src/core/staff/staff.types';
import { PlatformPayoutsService } from '../../src/platform/platform-payouts.service';
import type { PlatformPrincipal } from '../../src/platform/platform-auth.service';
import { createStore, testDatabase, type Store } from './store';

let db: DatabaseService;
let refunds: OrderRefundService;
let store: Store;

beforeAll(() => {
  db = testDatabase();
  refunds = new OrderRefundService(db);
});
beforeEach(async () => {
  store = await createStore(db);
  await db.query(
    `insert into public.tenant_subscriptions (tenant_id, paid_until, commerce_commission_override)
     values ($1::uuid, current_date + 30, 6)
     on conflict (tenant_id) do update set commerce_commission_override = 6`,
    [store.tenantId],
  );
});
afterEach(() => store.remove());
afterAll(() => db.onModuleDestroy());

const as = (staff: Store['staff']) =>
  ({ ...staff, displayName: 'Ana Paz' }) as unknown as StaffSessionPrincipal;

const account = {
  bank: 'BCP',
  accountType: 'SAVINGS',
  accountNumber: '12345678',
  holderName: 'Eva Roca',
  holderDocument: '1234567',
};

const give = (orderId: string, items: object[] = [], staff = store.staff) =>
  refunds.create(as(staff), orderId, {
    reason: 'Llegó en mal estado',
    items,
    account,
  });

const ledger = async (orderId: string) =>
  Object.fromEntries(
    (
      await db.query<{ kind: string; amount: string }>(
        'select kind, amount::text from public.tenant_ledger_entries where order_id = $1::uuid',
        [orderId],
      )
    ).rows.map((r) => [r.kind, Number(r.amount)]),
  );

describe('a return of a delivered order', () => {
  it('gives back the part paid for those products and its share of the commission', async () => {
    // 200 in products, 10 % off, 15 of delivery: paid 195, commission 6 % of 180.
    const order = await store.sale({
      lines: [
        { name: 'Blusa', quantity: 2, total: 100 },
        { name: 'Falda', quantity: 1, total: 100 },
      ],
      discount: 20,
      fee: 15,
    });
    expect(await ledger(order.id)).toEqual({ SALE: 195, COMMISSION: -10.8 });
    await give(order.id, [{ orderItemId: order.items[0], quantity: 1 }]);
    expect(await ledger(order.id)).toEqual({
      SALE: 195,
      COMMISSION: -10.8,
      REFUND: -45,
      REFUND_FEE: 2.7,
    });
  });

  it('is registered once, even from two screens at the same time', async () => {
    const order = await store.sale({
      lines: [{ name: 'Blusa', quantity: 1, total: 50 }],
    });
    const again = () =>
      give(order.id, [{ orderItemId: order.items[0], quantity: 1 }]);
    const both = await Promise.allSettled([again(), again()]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    // The one that waited gets the explanation, not a database error.
    expect(both.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { status: 409 },
    });
    await expect(again()).rejects.toThrow('ya tiene una devolución');
    expect(await ledger(order.id)).toMatchObject({ REFUND: -50 });
  });

  it('writes nothing when the products are not of the order or are too many', async () => {
    const lines = [{ name: 'Blusa', quantity: 1, total: 50 }];
    const order = await store.sale({ lines });
    const other = await store.sale({ lines });
    for (const items of [
      [],
      [{ orderItemId: other.items[0], quantity: 1 }],
      [{ orderItemId: order.items[0], quantity: 2 }],
    ])
      await expect(give(order.id, items)).rejects.toThrow();
    expect(await ledger(order.id)).not.toHaveProperty('REFUND');
  });

  it('can be made on the seventh day and not on the eighth', async () => {
    const lines = [{ name: 'Blusa', quantity: 1, total: 50 }];
    const last = await store.sale({ lines, daysAgo: 7 });
    const late = await store.sale({ lines, daysAgo: 8 });
    await give(last.id, [{ orderItemId: last.items[0], quantity: 1 }]);
    await expect(
      give(late.id, [{ orderItemId: late.items[0], quantity: 1 }]),
    ).rejects.toThrow('El plazo');
  });

  it('is not for an order still in progress', async () => {
    const order = await store.sale({
      lines: [{ name: 'Blusa', quantity: 1, total: 50 }],
      status: 'READY',
    });
    await expect(
      give(order.id, [{ orderItemId: order.items[0], quantity: 1 }]),
    ).rejects.toThrow('ya entregados o cancelados');
  });

  it.each([
    ['paid in cash', 'CASH', 'PAID'],
    ['with a QR nobody confirmed', 'QR', 'REVIEW_REQUIRED'],
  ])('is not for an order %s', async (_, method, status) => {
    const order = await store.order({ total: 50 });
    await db.query(
      `insert into public.order_payments
         (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, paid_at, verified_at)
       values ($1::uuid, $2::uuid, $3::uuid, 1, $4::text,
               case when $4::text = 'QR' then 'BCP_QR' else 'CASH_DESK' end, $5::text, 50,
               case when $5::text = 'PAID' then now() end, case when $5::text = 'PAID' then now() end)`,
      [store.tenantId, store.staff.branchId, order.id, method, status],
    );
    await db.query(
      `update public.orders set status = 'COMPLETED' where id = $1::uuid`,
      [order.id],
    );
    expect((await refunds.list(as(store.staff))).orders).toHaveLength(0);
    await expect(give(order.id)).rejects.toThrow('Solo se devuelven');
    expect(await ledger(order.id)).toEqual({});
  });
});

describe('an order cancelled after being paid', () => {
  it('gives back everything, delivery included and with no deadline, and leaves the balance at zero', async () => {
    const order = await store.sale({
      lines: [{ name: 'Blusa', quantity: 1, total: 99.99 }],
      fee: 15,
      status: 'CANCELLED',
      daysAgo: 30,
    });
    await give(order.id);
    const entries = await ledger(order.id);
    expect(entries.REFUND).toBe(-114.99);
    const balance = Object.values(entries).reduce((a, b) => a + b, 0);
    expect(Math.round(balance * 100)).toBe(0);
  });
});

describe('who can register it', () => {
  it('is only the branch and business of the order', async () => {
    const order = await store.sale({
      lines: [{ name: 'Blusa', quantity: 1, total: 50 }],
    });
    const branch = await store.branch('B2');
    const other = await createStore(db);
    try {
      for (const staff of [branch.staff, other.staff]) {
        expect((await refunds.list(as(staff))).orders).toHaveLength(0);
        await expect(
          give(order.id, [{ orderItemId: order.items[0], quantity: 1 }], staff),
        ).rejects.toThrow('Solo se devuelven');
      }
    } finally {
      await other.remove();
    }
    expect(await ledger(order.id)).not.toHaveProperty('REFUND');
  });
});

describe('the transfer to the customer', () => {
  /** A day no real entry has, so the cut only takes what the test puts there. */
  const CUT = '2001-01-02';
  const people: PlatformPrincipal[] = [];
  const payouts = () =>
    new PlatformPayoutsService(
      db,
      { assertReconciled: () => Promise.resolve() } as never,
      { queue: () => Promise.resolve([]) } as never,
    );
  /** Moves what no cut has taken yet. */
  const backdate = async (day = '2001-01-01') => {
    for (const [table, column] of [
      ['tenant_ledger_entries', 'sale_date'],
      ['order_refunds', 'refund_date'],
    ])
      await db.query(
        `update public.${table} set ${column} = $2::date
          where tenant_id = $1::uuid and payout_item_id is null`,
        [store.tenantId, day],
      );
  };
  const testMode = (on: boolean) =>
    db.query(
      'update public.tenants set payment_test = $2 where id = $1::uuid',
      [store.tenantId, on],
    );

  beforeEach(async () => {
    people.length = 0;
    for (const name of ['Uno', 'Dos']) {
      const r = await db.query<{ id: string }>(
        `insert into public.platform_users (email, display_name, password_hash)
         values ($1, $2, 'x') returning id::text`,
        [`${randomUUID()}@example.test`, name],
      );
      people.push({ userId: r.rows[0].id } as PlatformPrincipal);
    }
  });
  afterEach(async () => {
    const ids = people.map((p) => p.userId);
    await db.query(
      'delete from public.payout_batches where first_approved_by = any($1::uuid[])',
      [ids],
    );
    await db.query(
      'delete from public.platform_audit_events where actor_user_id = any($1::uuid[])',
      [ids],
    );
    await db.query(
      'delete from public.platform_users where id = any($1::uuid[])',
      [ids],
    );
  });

  it('goes in one cut, approved by two people, and never in the next', async () => {
    const order = await store.sale({
      lines: [{ name: 'Blusa', quantity: 1, total: 50 }],
      status: 'CANCELLED',
    });
    await give(order.id);
    await backdate();
    const [first, second] = people;
    const cut = { cutDate: CUT };
    expect((await payouts().approve(first, cut)).batch?.refunds).toMatchObject([
      { amount: 50 },
    ]);
    await expect(payouts().approve(first, cut)).rejects.toThrow(
      'Falta la aprobación de otra persona',
    );
    await expect(payouts().file(first, CUT)).rejects.toThrow(
      'Falta la segunda aprobación',
    );
    await payouts().approve(second, cut);
    const file = await payouts().file(second, CUT);
    expect(file.match(/devolución del #/g)).toHaveLength(1);
    expect(file).toContain('Eva Roca');
    await payouts().markPaid(second, cut);

    const [seen] = (await refunds.list(as(store.staff))).orders;
    expect(seen.refund?.status).toBe('PAID');
    await expect(
      payouts().approve(first, { cutDate: '2001-01-03' }),
    ).rejects.toThrow('No hay nada para depositar');
  });

  it('is owed by the business when its sale was already deposited, and comes out of the next one', async () => {
    await db.query(
      `insert into public.tenant_bank_accounts
         (tenant_id, bank, account_type, account_number, holder_name, holder_document, status)
       values ($1::uuid, 'Banco BISA', 'SAVINGS', '87654321', 'Ana Paz', '7654321', 'CONFIRMED')`,
      [store.tenantId],
    );
    const [first, second] = people;
    const cut = async (cutDate: string) => {
      const { batch } = await payouts().approve(first, { cutDate });
      await payouts().approve(second, { cutDate });
      await payouts().file(second, cutDate);
      await payouts().markPaid(second, { cutDate });
      return {
        store: batch?.items.map((i) => i.amount),
        customer: batch?.refunds.map((r) => r.amount),
      };
    };
    const returned = await store.sale({
      lines: [{ name: 'Blusa', quantity: 1, total: 50 }],
    });
    await backdate('2001-01-01');
    expect(await cut('2001-01-01')).toEqual({ store: [47], customer: [] });

    // The customer is paid at once; the business is left owing Bs 47.
    await give(returned.id, [{ orderItemId: returned.items[0], quantity: 1 }]);
    await backdate('2001-01-02');
    expect(await cut('2001-01-02')).toEqual({ store: [], customer: [50] });

    // Next sale: 80 less 4.80 of commission, less the 47 it owed.
    await store.sale({ lines: [{ name: 'Falda', quantity: 1, total: 80 }] });
    await backdate('2001-01-03');
    expect(await cut('2001-01-03')).toEqual({ store: [28.2], customer: [] });
  });

  it('never happens for a simulated sale, even if the store charges for real later', async () => {
    await testMode(true);
    const lines = [{ name: 'Blusa', quantity: 1, total: 50 }];
    const practised = await store.sale({ lines, status: 'CANCELLED' });
    const pending = await store.sale({ lines, status: 'CANCELLED' });
    await give(practised.id);
    expect(await ledger(practised.id)).toEqual({});

    await testMode(false);
    await expect(give(pending.id)).rejects.toThrow('Solo se devuelven');
    await backdate();
    await expect(
      payouts().approve(people[0], { cutDate: CUT }),
    ).rejects.toThrow('No hay nada para depositar');
  });
});
