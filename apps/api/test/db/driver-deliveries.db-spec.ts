import type { ConfigService } from '@nestjs/config';
import type { ExecutionContext } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';

import type { DatabaseService } from '../../src/core/database/database.service';
import { DeliveryOpsService } from '../../src/delivery/delivery-ops.service';
import { deriveDeliveryPod } from '../../src/delivery/delivery-pod';
import { DeliveryRecoveryService } from '../../src/delivery/delivery-recovery.service';
import { DriverAccessGuard } from '../../src/delivery/driver-access.guard';
import { DriverDeliveryService } from '../../src/delivery/driver-delivery.service';
import { DriverCodCashService } from '../../src/payments/driver-cod-cash.service';
import type { PaymentsService } from '../../src/payments/payments.service';
import { createStore, testDatabase, type Store } from './store';

const SECRET = process.env.FLASH_DELIVERY_POD_SECRET;

let db: DatabaseService;
let cod: DriverCodCashService;
let ops: DeliveryOpsService;
let recovery: DeliveryRecoveryService;
let service: DriverDeliveryService;
let store: Store;

beforeAll(() => {
  process.env.FLASH_DELIVERY_POD_SECRET = 's'.repeat(48);
  db = testDatabase();
  cod = new DriverCodCashService(db, {
    get: () => 'k'.repeat(48),
  } as unknown as ConfigService);
  ops = new DeliveryOpsService(db);
  recovery = new DeliveryRecoveryService(db);
  // The map services take no part in these steps.
  service = new DriverDeliveryService(
    db,
    cod as unknown as PaymentsService,
    undefined as never,
    undefined as never,
    undefined as never,
  );
});
beforeEach(async () => {
  store = await createStore(db);
});
afterEach(() => store.remove());
afterAll(async () => {
  if (SECRET === undefined) delete process.env.FLASH_DELIVERY_POD_SECRET;
  else process.env.FLASH_DELIVERY_POD_SECRET = SECRET;
  await db.onModuleDestroy();
});

const STEPS = {
  accept: 'acceptDriverDelivery',
  pickup: 'pickupDriverDelivery',
  start: 'startDriverDelivery',
  arrive: 'arriveDriverDelivery',
} as const;
type Step = keyof typeof STEPS;

type Trip = { id: string; orderId: string; driverId: string; pod: string };

const step = (
  name: Step,
  trip: Trip,
  driverId = trip.driverId,
  tenantId = store.tenantId,
) => service[STEPS[name]](trip.id, tenantId, driverId, 'DRV1');
const deliver = (trip: Trip, pod = trip.pod, driverId = trip.driverId) =>
  service.deliverDriverDelivery(trip.id, store.tenantId, driverId, 'DRV1', pod);
const collect = (trip: Trip, amount: number, key: string = randomUUID()) =>
  service.collectDriverCodCash(
    trip.id,
    store.tenantId,
    trip.driverId,
    'DRV1',
    amount,
    key,
  );
const wrong = (trip: Trip) => (trip.pod === '0000' ? '0001' : '0000');

/** An order assigned to a driver from Ops, taken as far as `until`. */
async function trip(
  input: {
    cash?: boolean;
    until?: Step;
    order?: Awaited<ReturnType<Store['order']>>;
  } = {},
): Promise<Trip> {
  const order = input.order ?? (await store.order({ total: 80 }));
  if (input.cash)
    await cod.createDriverCodPayment(order.tracking, randomUUID());
  await store.ready(order);
  const driverId = await store.driver();
  await ops.assignOperationalDelivery(
    order.deliveryId,
    store.code,
    'B1',
    driverId,
  );
  const token = await db.query<{ t: string }>(
    'select tracking_token::text as t from public.deliveries where id = $1::uuid',
    [order.deliveryId],
  );
  const made: Trip = {
    id: order.deliveryId,
    orderId: order.id,
    driverId,
    pod: deriveDeliveryPod({
      tenantId: store.tenantId,
      branchId: order.at.id,
      deliveryId: order.deliveryId,
      deliveryTrackingToken: token.rows[0].t,
    }),
  };
  if (input.until)
    for (const name of Object.keys(STEPS) as Step[]) {
      await step(name, made);
      if (name === input.until) break;
    }
  return made;
}

const state = async (t: Trip) =>
  (
    await db.query<Record<string, unknown>>(
      `select d.status as delivery, o.status as "order", o.payment_status as payment,
              (select a.status from public.delivery_assignments a where a.delivery_id = d.id
                order by a.assignment_number desc limit 1) as assignment
         from public.deliveries d join public.orders o on o.id = d.order_id where d.id = $1::uuid`,
      [t.id],
    )
  ).rows[0];

const events = async (t: Trip) =>
  (
    await db.query<{ event_type: string }>(
      `select event_type from public.delivery_events
        where delivery_id = $1::uuid and actor_type = 'DRIVER' order by created_at, id`,
      [t.id],
    )
  ).rows.map((r) => r.event_type);

const outcome = (results: PromiseSettledResult<unknown>[]) =>
  results.map((r) => r.status).sort();

describe('the way to the door', () => {
  it('goes from accepted to delivered and ends the order', async () => {
    const t = await trip({ until: 'arrive' });
    expect(await state(t)).toEqual({
      delivery: 'ARRIVED',
      order: 'READY',
      payment: 'PAID',
      assignment: 'ACCEPTED',
    });
    await expect(deliver(t)).resolves.toMatchObject({ changed: true });
    expect(await state(t)).toEqual({
      delivery: 'DELIVERED',
      order: 'COMPLETED',
      payment: 'PAID',
      assignment: 'COMPLETED',
    });
    expect(await events(t)).toEqual([
      'DRIVER_ACCEPTED',
      'DRIVER_PICKED_UP',
      'DRIVER_EN_ROUTE',
      'DRIVER_ARRIVED',
      'DRIVER_DELIVERED',
    ]);
  });

  it('records each step once, also when it is sent twice at the same time', async () => {
    const t = await trip();
    for (const name of Object.keys(STEPS) as Step[]) {
      const both = await Promise.all([step(name, t), step(name, t)]);
      expect(both.map((r) => r.changed).sort()).toEqual([false, true]);
    }
    const both = await Promise.all([deliver(t), deliver(t)]);
    expect(both.map((r) => r.changed).sort()).toEqual([false, true]);
    expect(await events(t)).toHaveLength(5);
  });

  it('does not skip steps', async () => {
    const t = await trip();
    for (const name of ['pickup', 'start', 'arrive'] as const)
      await expect(step(name, t)).rejects.toThrow('from ASSIGNED');
    await expect(deliver(t)).rejects.toThrow('from ASSIGNED');
    expect(await events(t)).toHaveLength(0);
  });

  it('completes every order that travels in the same delivery', async () => {
    const order = await store.order({ total: 80 });
    const second = await db.query<{ id: string }>(
      `insert into public.orders (tenant_id, branch_id, order_type, status, payment_status, subtotal, total, order_group_id)
       select tenant_id, branch_id, 'DELIVERY', 'CONFIRMED', 'PAID', 20, 20, order_group_id
         from public.orders where id = $1::uuid returning id::text`,
      [order.id],
    );
    await db.query(
      `insert into public.delivery_order_memberships (tenant_id, branch_id, delivery_id, order_id, role, membership_status)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'ADDITIONAL', 'ACTIVE')`,
      [store.tenantId, order.at.id, order.deliveryId, second.rows[0].id],
    );
    await db.query(
      `update public.orders set status = 'READY' where id = $1::uuid`,
      [second.rows[0].id],
    );
    const t = await trip({ order, until: 'arrive' });
    await deliver(t);
    const rows = await db.query(
      'select status from public.orders where tenant_id = $1::uuid',
      [store.tenantId],
    );
    expect(rows.rows).toEqual([
      { status: 'COMPLETED' },
      { status: 'COMPLETED' },
    ]);
  });
});

describe('who can move a delivery', () => {
  it('is only the driver it is assigned to, while the branch keeps them enabled', async () => {
    const t = await trip();
    const colleague = await store.driver();
    await expect(step('accept', t, colleague)).rejects.toThrow(
      'another driver',
    );
    const other = await createStore(db);
    try {
      await expect(
        step('accept', t, await other.driver(), other.tenantId),
      ).rejects.toThrow('Delivery not found');
    } finally {
      await other.remove();
    }
    await db.query(
      `update public.delivery_driver_branches set status = 'DISABLED' where driver_id = $1::uuid`,
      [t.driverId],
    );
    await expect(step('accept', t)).rejects.toThrow('not enabled');
    expect(await state(t)).toMatchObject({ delivery: 'ASSIGNED' });
  });

  it('is never two drivers when Ops reassigns while the first one accepts', async () => {
    const t = await trip();
    const colleague = await store.driver();
    const active = await db.query<{ id: string }>(
      'select id::text from public.delivery_assignments where delivery_id = $1::uuid',
      [t.id],
    );
    const both = await Promise.allSettled([
      step('accept', t),
      ops.assignOperationalDelivery(
        t.id,
        store.code,
        'B1',
        colleague,
        active.rows[0].id,
      ),
    ]);
    expect(outcome(both)).toEqual(['fulfilled', 'rejected']);
    const open = await db.query(
      `select driver_id::text from public.delivery_assignments
        where delivery_id = $1::uuid and status in ('ASSIGNED', 'ACCEPTED')`,
      [t.id],
    );
    expect(open.rows).toEqual([
      { driver_id: both[0].status === 'fulfilled' ? t.driverId : colleague },
    ]);
  });

  it('needs a live token of an active driver of an active business', async () => {
    const driverId = await store.driver();
    const guard = new DriverAccessGuard(db);
    const enter = (token: string) =>
      guard.canActivate({
        switchToHttp: () => ({
          getRequest: () => ({ headers: { authorization: `Bearer ${token}` } }),
        }),
      } as unknown as ExecutionContext);
    const token = randomUUID() + randomUUID();
    await db.query(
      `insert into public.delivery_driver_credentials (tenant_id, driver_id, token_hash, created_at, expires_at)
       values ($1::uuid, $2::uuid, $3, now() - interval '2 days', now() + interval '1 day')`,
      [
        store.tenantId,
        driverId,
        createHash('sha256').update(token).digest('hex'),
      ],
    );
    await expect(enter(token)).resolves.toBe(true);
    await expect(enter('x'.repeat(48))).rejects.toThrow('Invalid driver');

    const refusedAfter = async (off: string, on: string, id: string) => {
      await db.query(off, [id]);
      await expect(enter(token)).rejects.toThrow('Invalid driver');
      await db.query(on, [id]);
      await expect(enter(token)).resolves.toBe(true);
    };
    await refusedAfter(
      `update public.delivery_drivers set status = 'INACTIVE' where id = $1::uuid`,
      `update public.delivery_drivers set status = 'ACTIVE' where id = $1::uuid`,
      driverId,
    );
    await refusedAfter(
      `update public.tenants set status = 'SUSPENDED' where id = $1::uuid`,
      `update public.tenants set status = 'ACTIVE' where id = $1::uuid`,
      store.tenantId,
    );
    await refusedAfter(
      `update public.delivery_driver_credentials set expires_at = now() - interval '1 hour' where driver_id = $1::uuid`,
      `update public.delivery_driver_credentials set expires_at = now() + interval '1 day' where driver_id = $1::uuid`,
      driverId,
    );
    await db.query(
      `update public.delivery_driver_credentials set status = 'REVOKED' where driver_id = $1::uuid`,
      [driverId],
    );
    await expect(enter(token)).rejects.toThrow('Invalid driver');
  });
});

describe('cash at the door', () => {
  it('is collected only after arriving, and once', async () => {
    const t = await trip({ cash: true, until: 'start' });
    await expect(collect(t, 100)).rejects.toThrow('from EN_ROUTE');
    await step('arrive', t);
    const key = randomUUID();
    const both = await Promise.all([
      collect(t, 100, key),
      collect(t, 100, key),
    ]);
    expect(both.map((r) => r.changed).sort()).toEqual([false, true]);
    await expect(collect(t, 100)).rejects.toThrow('already been collected');
    await deliver(t);
    // The answer was lost and the phone sends it again after delivering.
    await expect(collect(t, 100, key)).resolves.toMatchObject({
      changed: false,
      collection: { amount: 80, cashChangeAmount: 20 },
    });
  });

  it('must be recorded before the order is delivered', async () => {
    const t = await trip({ cash: true, until: 'arrive' });
    await expect(deliver(t)).rejects.toThrow('cobro');
    // Not even a wrong code counts as a try before the cash.
    await expect(deliver(t, wrong(t))).rejects.toThrow('cobro');
    expect(await state(t)).toEqual({
      delivery: 'ARRIVED',
      order: 'READY',
      payment: 'AWAITING_CONFIRMATION',
      assignment: 'ACCEPTED',
    });
    await collect(t, 80);
    await expect(deliver(t)).resolves.toMatchObject({ changed: true });
    expect(await state(t)).toMatchObject({
      order: 'COMPLETED',
      payment: 'PAID',
    });
  });

  it('is not collected on an order paid by QR', async () => {
    const t = await trip({ until: 'arrive' });
    await expect(collect(t, 80)).rejects.toThrow('no habilitado');
  });
});

describe('the delivery code', () => {
  const tries = async (t: Trip) =>
    (
      await db.query(
        'select status, failed_attempts from public.delivery_pod_challenges where delivery_id = $1::uuid',
        [t.id],
      )
    ).rows[0] as unknown;

  it('counts every wrong try, also at the same time, and locks at the fifth', async () => {
    const t = await trip({ until: 'arrive' });
    await expect(deliver(t, '12')).rejects.toThrow('four digits');
    expect(await tries(t)).toEqual({ status: 'ACTIVE', failed_attempts: 0 });
    const five = await Promise.allSettled(
      Array.from({ length: 5 }, () => deliver(t, wrong(t))),
    );
    expect(five.every((r) => r.status === 'rejected')).toBe(true);
    expect(await tries(t)).toEqual({ status: 'LOCKED', failed_attempts: 5 });
    await expect(deliver(t)).rejects.toMatchObject({ status: 429 });
    expect(await state(t)).toMatchObject({
      delivery: 'ARRIVED',
      order: 'READY',
    });
  });

  it('works again after the store unlocks it', async () => {
    const t = await trip({ until: 'arrive' });
    for (let i = 0; i < 5; i++)
      await expect(deliver(t, wrong(t))).rejects.toThrow();
    await recovery.unlockCode({ ...store.staff, userCode: 'ADM' }, t.id);
    await expect(deliver(t)).resolves.toMatchObject({ changed: true });
  });
});

describe('an order that comes back to the store', () => {
  it('ends the delivery or is delivered, never both', async () => {
    const t = await trip({ until: 'arrive' });
    const both = await Promise.allSettled([
      deliver(t),
      recovery.markReturned({ ...store.staff, userCode: 'ADM' }, t.id),
    ]);
    expect(outcome(both)).toEqual(['fulfilled', 'rejected']);
    expect(await state(t)).toMatchObject(
      both[0].status === 'fulfilled'
        ? { delivery: 'DELIVERED', order: 'COMPLETED' }
        : { delivery: 'FAILED', order: 'CANCELLED' },
    );
  });

  it('cannot be moved or charged any more', async () => {
    const t = await trip({ cash: true, until: 'arrive' });
    await recovery.markReturned({ ...store.staff, userCode: 'ADM' }, t.id);
    await expect(collect(t, 80)).rejects.toThrow('from FAILED');
    await expect(deliver(t)).rejects.toThrow('from FAILED');
    expect(await state(t)).toEqual({
      delivery: 'FAILED',
      order: 'CANCELLED',
      payment: 'AWAITING_CONFIRMATION',
      assignment: 'RELEASED',
    });
  });
});
