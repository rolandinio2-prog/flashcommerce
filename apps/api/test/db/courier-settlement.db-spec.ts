import { randomUUID } from 'crypto';

import type { DatabaseService } from '../../src/core/database/database.service';
import { CourierSettlementService } from '../../src/delivery/courier/courier-settlement.service';
import { DriverCodCashService } from '../../src/payments/driver-cod-cash.service';
import { createStore, testDatabase, type Store } from './store';

let db: DatabaseService;
let settlements: CourierSettlementService;
let cod: DriverCodCashService;
let store: Store;

beforeAll(() => {
  db = testDatabase();
  settlements = new CourierSettlementService(db);
  cod = new DriverCodCashService(db, {} as never);
});
beforeEach(async () => {
  store = await createStore(db);
});
afterEach(() => store.remove());
afterAll(() => db.onModuleDestroy());

const JUNE = { from: '2026-06-01', to: '2026-06-30' };

async function delivered(
  driverId: string,
  input: { fee: number; clientId?: string; cash?: number; at?: string },
) {
  const order = await store.order({
    total: input.cash ?? 10,
    fee: input.fee,
    clientId: input.clientId,
  });
  if (input.cash)
    await cod.createDriverCodPayment(order.tracking, randomUUID());
  const door = await store.arrive(order, driverId);
  if (input.cash)
    await db.withTransaction((client) =>
      cod.collectDriverCodCash(client, {
        ...door,
        cashReceivedAmount: input.cash,
        idempotencyKey: randomUUID(),
      }),
    );
  await store.deliver(door, input.at ?? '2026-06-15T12:00:00-04:00');
  return order;
}

const outcome = (results: PromiseSettledResult<unknown>[]) =>
  results.map((r) => r.status).sort();

describe('client statement', () => {
  it('nets the cash collected against the fees and bills each delivery once', async () => {
    const [driverId, courierClientId] = [
      await store.driver(),
      await store.client(),
    ];
    await delivered(driverId, {
      fee: 10.1,
      clientId: courierClientId,
      cash: 150.3,
    });
    await delivered(driverId, { fee: 10.2, clientId: courierClientId });
    await delivered(driverId, { fee: 99 }); // another customer's
    const make = () =>
      settlements.createClientStatement(store.staff, {
        courierClientId,
        ...JUNE,
      });
    const statement = await make();
    expect(statement).toMatchObject({
      deliveryCount: 2,
      totalFee: 20.3,
      collectedTotal: 150.3,
      netAmount: 130,
    });
    await expect(make()).rejects.toThrow('No hay envíos entregados');
  });

  it('is made once when two people ask at the same time', async () => {
    const [driverId, courierClientId] = [
      await store.driver(),
      await store.client(),
    ];
    await delivered(driverId, { fee: 10, clientId: courierClientId });
    const make = () =>
      settlements.createClientStatement(store.staff, {
        courierClientId,
        ...JUNE,
      });
    expect(outcome(await Promise.allSettled([make(), make()]))).toEqual([
      'fulfilled',
      'rejected',
    ]);
  });

  it('frees its deliveries when voided, but never once paid', async () => {
    const [driverId, courierClientId] = [
      await store.driver(),
      await store.client(),
    ];
    await delivered(driverId, { fee: 10, clientId: courierClientId });
    const make = () =>
      settlements.createClientStatement(store.staff, {
        courierClientId,
        ...JUNE,
      });
    const first = await make();
    await settlements.voidRecord(store.staff, 'statement', first.id);
    const second = await make();
    const pay = () =>
      settlements.markPaid(store.staff, 'statement', second.id, {
        paymentMethod: 'CASH',
      });
    await pay();
    await expect(pay()).rejects.toThrow('Ya está pagada');
    await expect(
      settlements.voidRecord(store.staff, 'statement', second.id),
    ).rejects.toThrow('Ya está pagada');
    await expect(make()).rejects.toThrow('No hay envíos entregados');
  });

  it('counts the day of the branch, not the UTC one', async () => {
    const [driverId, courierClientId] = [
      await store.driver(),
      await store.client(),
    ];
    // 23:30 on June 30 in La Paz is already July 1 in UTC.
    await delivered(driverId, {
      fee: 10,
      clientId: courierClientId,
      at: '2026-06-30T23:30:00-04:00',
    });
    const july = { from: '2026-07-01', to: '2026-07-31' };
    const preview = (p: typeof july) =>
      settlements.previewClientStatement(store.staff, {
        courierClientId,
        ...p,
      });
    expect((await preview(JUNE)).deliveryCount).toBe(1);
    expect((await preview(july)).deliveryCount).toBe(0);
  });
});

describe('driver payout', () => {
  const pay = (driverId: string, period = JUNE) =>
    settlements.createDriverPayout(store.staff, { driverId, ...period });

  it('rounds each delivery to the cent and is made once', async () => {
    const driverId = await store.driver('PERCENT_OF_FEE', 33.33);
    for (const fee of [10, 10, 10]) await delivered(driverId, { fee });
    const both = await Promise.allSettled([pay(driverId), pay(driverId)]);
    expect(outcome(both)).toEqual(['fulfilled', 'rejected']);
    const { payouts } = await settlements.listDriverPayouts(store.staff);
    expect(payouts).toHaveLength(1);
    expect(payouts[0]).toMatchObject({ deliveryCount: 3, amount: 9.99 });
  });

  it('leaves out what FastPay already pays the driver', async () => {
    const driverId = await store.driver('FIXED_PER_DELIVERY', 8);
    const paid = await delivered(driverId, { fee: 10 });
    await delivered(driverId, { fee: 10 });
    await db.query(
      `insert into public.driver_ledger_entries (tenant_id, driver_id, delivery_id, kind, amount, entry_date)
       values ($1::uuid, $2::uuid, $3::uuid, 'EARNING', 8, '2026-06-15')`,
      [store.tenantId, driverId, paid.deliveryId],
    );
    expect(await pay(driverId)).toMatchObject({ deliveryCount: 1, amount: 8 });
  });

  it('pays a salary once for overlapping periods', async () => {
    const driverId = await store.driver('SALARY', 2500);
    expect(await pay(driverId)).toMatchObject({ amount: 2500 });
    await expect(
      pay(driverId, { from: '2026-06-30', to: '2026-07-30' }),
    ).rejects.toThrow('Ya existe un pago de sueldo');
  });

  it('is refused without a pay rule', async () => {
    const driverId = await store.driver();
    await delivered(driverId, { fee: 10 });
    await expect(pay(driverId)).rejects.toThrow('regla de pago');
  });

  it('keeps the rule it was made with', async () => {
    const driverId = await store.driver('FIXED_PER_DELIVERY', 8);
    await delivered(driverId, { fee: 10 });
    const payout = await pay(driverId);
    await settlements.setDriverPayRule(store.staff, driverId, {
      payMode: 'FIXED_PER_DELIVERY',
      payValue: 20,
    });
    expect(
      await settlements.getDriverPayout(store.staff, payout.id),
    ).toMatchObject({ payValue: 8, amount: 8 });
  });
});

describe('who can see and change them', () => {
  it('is only the branch and business that made them', async () => {
    const driverId = await store.driver('FIXED_PER_DELIVERY', 8);
    await delivered(driverId, { fee: 10 });
    const payout = await settlements.createDriverPayout(store.staff, {
      driverId,
      ...JUNE,
    });
    const branch = await store.branch('B2');
    const other = await createStore(db);
    try {
      for (const staff of [branch.staff, other.staff]) {
        await expect(
          settlements.getDriverPayout(staff, payout.id),
        ).rejects.toThrow('no encontrad');
        await expect(
          settlements.markPaid(staff, 'payout', payout.id, {
            paymentMethod: 'CASH',
          }),
        ).rejects.toThrow('no encontrad');
        await expect(
          settlements.voidRecord(staff, 'payout', payout.id),
        ).rejects.toThrow('no encontrad');
      }
    } finally {
      await other.remove();
    }
  });

  it('needs the delivery product', async () => {
    await db.query(
      `update public.tenant_products set status = 'INACTIVE' where tenant_id = $1::uuid and product = 'DELIVERY'`,
      [store.tenantId],
    );
    await expect(settlements.listClientStatements(store.staff)).rejects.toThrow(
      'no está activo',
    );
  });
});
