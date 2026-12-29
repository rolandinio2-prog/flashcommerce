import type { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';

import type { DatabaseService } from '../../src/core/database/database.service';
import { CourierCashService } from '../../src/delivery/courier/courier-cash.service';
import { DriverCodCashService } from '../../src/payments/driver-cod-cash.service';
import { createStore, testDatabase, type Store } from './store';

const CASHIER_KEY = 'k'.repeat(48);

let db: DatabaseService;
let cod: DriverCodCashService;
let cash: CourierCashService;
let store: Store;

beforeAll(() => {
  db = testDatabase();
  cod = new DriverCodCashService(db, {
    get: () => CASHIER_KEY,
  } as unknown as ConfigService);
  cash = new CourierCashService(db);
});
beforeEach(async () => {
  store = await createStore(db);
});
afterEach(() => store.remove());
afterAll(() => db.onModuleDestroy());

type Door = Awaited<ReturnType<Store['arrive']>>;

const collect = (door: Door, amount: number, key: string = randomUUID()) =>
  db.withTransaction((client) =>
    cod.collectDriverCodCash(client, {
      ...door,
      cashReceivedAmount: amount,
      idempotencyKey: key,
    }),
  );

/** An order the driver already collected in cash. */
async function collected(driverId: string, total: number) {
  const order = await store.order({ total });
  await cod.createDriverCodPayment(order.tracking, randomUUID());
  const door = await store.arrive(order, driverId);
  await collect(door, total);
  await store.deliver(door, new Date().toISOString());
  return { order, door };
}

const count = async (table: string) =>
  Number(
    (
      await db.query<{ n: string }>(
        `select count(*) as n from public.${table} where tenant_id = $1::uuid`,
        [store.tenantId],
      )
    ).rows[0].n,
  );

const outcome = (results: PromiseSettledResult<unknown>[]) =>
  results.map((r) => r.status).sort();

describe('choosing cash on delivery', () => {
  it('confirms the order without marking it paid, and a repeat changes nothing', async () => {
    const order = await store.order({ total: 80 });
    const key = randomUUID();
    await cod.createDriverCodPayment(order.tracking, key);
    await cod.createDriverCodPayment(order.tracking, key);
    const row = await db.query(
      'select status, payment_status from public.orders where id = $1::uuid',
      [order.id],
    );
    expect(row.rows[0]).toEqual({
      status: 'CONFIRMED',
      payment_status: 'AWAITING_CONFIRMATION',
    });
    expect(await count('order_payments')).toBe(1);
  });

  it('answers a retry with the cash already registered, also at the same time', async () => {
    const order = await store.order({ total: 80 });
    const choose = () =>
      cod.createDriverCodPayment(order.tracking, randomUUID());
    const [first, second] = await Promise.all([choose(), choose()]);
    const third = await choose();
    expect(second.payment.id).toBe(first.payment.id);
    expect(third).toMatchObject({
      order: { status: 'CONFIRMED' },
      payment: { id: first.payment.id, status: 'AWAITING_CONFIRMATION' },
    });
    expect(await count('order_payments')).toBe(1);
  });

  it('does not answer that for a cancelled order', async () => {
    const order = await store.order({ total: 80 });
    await cod.createDriverCodPayment(order.tracking, randomUUID());
    await db.query(
      `update public.orders set status = 'CANCELLED' where id = $1::uuid`,
      [order.id],
    );
    await expect(
      cod.createDriverCodPayment(order.tracking, randomUUID()),
    ).rejects.toThrow();
  });

  it('is refused where the branch does not take cash', async () => {
    const order = await store.order({ total: 80 });
    await db.query(
      'update public.branches set cash_on_delivery_enabled = false where tenant_id = $1::uuid',
      [store.tenantId],
    );
    await expect(
      cod.createDriverCodPayment(order.tracking, randomUUID()),
    ).rejects.toThrow();
    expect(await count('order_payments')).toBe(0);
  });
});

describe('collecting at the door', () => {
  let door: Door;
  beforeEach(async () => {
    const order = await store.order({ total: 80.5 });
    await cod.createDriverCodPayment(order.tracking, randomUUID());
    door = await store.arrive(order, await store.driver());
  });

  it('refuses less than the total and leaves the order unpaid', async () => {
    await expect(collect(door, 80.49)).rejects.toThrow('lower than');
    expect(await count('delivery_cash_collections')).toBe(0);
    const order = await db.query(
      'select payment_status from public.orders where id = $1::uuid',
      [door.orderId],
    );
    expect(order.rows[0]).toEqual({ payment_status: 'AWAITING_CONFIRMATION' });
  });

  it('returns the change and keeps cash out of the settlement ledger', async () => {
    const result = await collect(door, 100);
    expect(result.collection).toMatchObject({
      amount: 80.5,
      cashReceivedAmount: 100,
      cashChangeAmount: 19.5,
    });
    expect(await count('tenant_ledger_entries')).toBe(0);
  });

  it('is recorded once however many times it is sent', async () => {
    const key = randomUUID();
    const both = await Promise.all([
      collect(door, 100, key),
      collect(door, 100, key),
    ]);
    expect(both.map((r) => r.changed).sort()).toEqual([false, true]);
    await expect(collect(door, 90, key)).rejects.toThrow('already used');
    await expect(collect(door, 100)).rejects.toThrow('already been collected');
    expect(await count('delivery_cash_collections')).toBe(1);
  });
});

describe('handing the cash in', () => {
  it('is received once when two cashiers confirm at the same time', async () => {
    const driverId = await store.driver();
    await collected(driverId, 100);
    await collected(driverId, 50.25);
    const receive = () =>
      cash.remit(store.staff, {
        driverId,
        expectedAmount: 150.25,
        receivedAmount: 150,
      });
    const both = await Promise.allSettled([receive(), receive()]);
    expect(outcome(both)).toEqual(['fulfilled', 'rejected']);
    const { remittances } = await cash.listRemittances(store.staff);
    expect(remittances).toHaveLength(1);
    expect(remittances[0]).toMatchObject({
      collections: 2,
      expectedAmount: 150.25,
      receivedAmount: 150,
      differenceAmount: -0.25,
    });
    expect((await cash.summary(store.staff)).drivers).toHaveLength(0);
  });

  it('records nothing when the driver collected again meanwhile', async () => {
    const driverId = await store.driver();
    await collected(driverId, 100);
    const seen = await cash.driverPending(store.staff, driverId);
    await collected(driverId, 50);
    await expect(
      cash.remit(store.staff, {
        driverId,
        expectedAmount: seen.expectedAmount,
        receivedAmount: 100,
      }),
    ).rejects.toThrow('cambió mientras lo contabas');
    expect(await count('delivery_cash_settlements')).toBe(0);
  });

  it('does not show or receive the cash of another branch or business', async () => {
    const driverId = await store.driver();
    await collected(driverId, 100);
    const branch = await store.branch('B2');
    const other = await createStore(db);
    try {
      for (const staff of [branch.staff, other.staff]) {
        expect((await cash.summary(staff)).drivers).toHaveLength(0);
        await expect(
          cash.remit(staff, {
            driverId,
            expectedAmount: 100,
            receivedAmount: 100,
          }),
        ).rejects.toThrow('Conductor no encontrado');
      }
    } finally {
      await other.remove();
    }
  });
});

describe('the cashier settlement', () => {
  const open = (driverId: string, key: string = randomUUID()) =>
    cod.openDriverCodCashSettlement({
      cashierAccessKey: CASHIER_KEY,
      tenantCode: store.code,
      branchCode: 'B1',
      driverId,
      currency: 'BOB',
      cashierReference: 'CAJA-1',
      notes: undefined,
      idempotencyKey: key,
    });
  const close = (id: string, amount: number, key: string) =>
    cod.settleDriverCodCashSettlement(id, {
      cashierAccessKey: CASHIER_KEY,
      tenantCode: store.code,
      branchCode: 'B1',
      receivedAmount: amount,
      cashierReference: 'CAJA-1',
      idempotencyKey: key,
    });

  it('needs the cashier key', async () => {
    await expect(
      cod.openDriverCodCashSettlement({
        cashierAccessKey: 'x'.repeat(48),
        tenantCode: store.code,
        branchCode: 'B1',
        driverId: await store.driver(),
        currency: 'BOB',
        cashierReference: 'CAJA-1',
        notes: undefined,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toThrow('Invalid cashier credentials');
  });

  it('holds the cash while open, so Ops cannot receive it too', async () => {
    const driverId = await store.driver();
    await collected(driverId, 100);
    await open(driverId);
    await expect(
      cash.remit(store.staff, {
        driverId,
        expectedAmount: 100,
        receivedAmount: 100,
      }),
    ).rejects.toThrow('no tiene efectivo pendiente');
  });

  it('gives the cash back when it is cancelled and closes only once', async () => {
    const driverId = await store.driver();
    await collected(driverId, 100);
    const first = await open(driverId);
    await cod.cancelDriverCodCashSettlement(first.settlement.id, {
      cashierAccessKey: CASHIER_KEY,
      tenantCode: store.code,
      branchCode: 'B1',
      cashierReference: 'CAJA-1',
      idempotencyKey: randomUUID(),
    });
    const second = await open(driverId);
    const key = randomUUID();
    expect(await close(second.settlement.id, 90, key)).toMatchObject({
      changed: true,
    });
    expect(await close(second.settlement.id, 90, key)).toMatchObject({
      changed: false,
    });
    await expect(close(second.settlement.id, 100, key)).rejects.toThrow(
      'already been settled',
    );
    const saved = await db.query(
      `select expected_amount::text, received_amount::text, difference_amount::text
         from public.delivery_cash_settlements where id = $1::uuid`,
      [second.settlement.id],
    );
    expect(saved.rows[0]).toEqual({
      expected_amount: '100.00',
      received_amount: '90.00',
      difference_amount: '-10.00',
    });
  });
});
