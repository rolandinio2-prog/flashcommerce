import { randomUUID } from 'crypto';

import { OrderLifecycleService } from '../../src/commerce/order/order-lifecycle.service';
import type { DatabaseService } from '../../src/core/database/database.service';
import type { StaffSessionPrincipal } from '../../src/core/staff/staff.types';
import { DeliveryDispatchQueueService } from '../../src/delivery/delivery-dispatch-queue.service';
import { DeliveryFleetService } from '../../src/delivery/delivery-fleet.service';
import { DeliveryOpsService } from '../../src/delivery/delivery-ops.service';
import { StoreDeliveryService } from '../../src/store-delivery/store-delivery.service';
import { createStore, testDatabase, type Store } from './store';

let db: DatabaseService;
let ops: DeliveryOpsService;
let fleet: DeliveryFleetService;
let queue: DeliveryDispatchQueueService;
let own: StoreDeliveryService;
let store: Store;

beforeAll(() => {
  db = testDatabase();
  ops = new DeliveryOpsService(db);
  fleet = new DeliveryFleetService(db, ops);
  queue = new DeliveryDispatchQueueService(db);
  own = new StoreDeliveryService(db);
});
beforeEach(async () => {
  store = await createStore(db);
});
afterEach(() => store.remove());
afterAll(() => db.onModuleDestroy());

type Branch = Awaited<ReturnType<Store['branch']>>;

const waiting = async (at?: Branch) => {
  const order = await store.order({ total: 80, at });
  await store.ready(order);
  return order.deliveryId;
};
const assign = (
  deliveryId: string,
  driverId: string,
  expected?: string,
  branch = 'B1',
  code = store.code,
) =>
  ops.assignOperationalDelivery(deliveryId, code, branch, driverId, expected);
const join = (driverId: string, branch: Branch) =>
  db.query(
    `insert into public.delivery_driver_branches (tenant_id, branch_id, driver_id, status)
     values ($1::uuid, $2::uuid, $3::uuid, 'ENABLED')`,
    [store.tenantId, branch.id, driverId],
  );
const shift = (driverId: string, status = 'ACTIVE') =>
  db.query(
    `insert into public.delivery_driver_shifts (person_id, tenant_id, driver_id, status, paused_at)
     select person_id, tenant_id, id, $2::text, case when $2::text = 'PAUSED' then now() end
       from public.delivery_drivers where id = $1::uuid`,
    [driverId, status],
  );

const delivery = async (id: string) =>
  (
    await db.query<{
      status: string;
      carrier: string;
      drivers: string[];
      history: number;
      events: string[];
    }>(
      `select d.status, d.carrier,
              array(select a.driver_id::text from public.delivery_assignments a
                     where a.delivery_id = d.id and a.status in ('ASSIGNED', 'ACCEPTED')) as drivers,
              (select count(*)::int from public.delivery_assignments a where a.delivery_id = d.id) as history,
              array(select e.event_type::text from public.delivery_events e
                     where e.delivery_id = d.id and e.event_type like 'DRIVER_%' order by e.created_at) as events
         from public.deliveries d where d.id = $1::uuid`,
      [id],
    )
  ).rows[0];

/** One of the two gets it; the other hears that it changed, never a server error. */
const expectOneWins = (results: PromiseSettledResult<unknown>[]) => {
  expect(results.map((r) => r.status).sort()).toEqual([
    'fulfilled',
    'rejected',
  ]);
  expect(results.find((r) => r.status === 'rejected')).toMatchObject({
    reason: { status: 409 },
  });
};

describe('assigning from Ops', () => {
  it('gives the delivery to one driver, once', async () => {
    const [id, driverId] = [await waiting(), await store.driver()];
    const twice = await Promise.all([
      assign(id, driverId),
      assign(id, driverId),
    ]);
    expect(twice.map((r) => r.changed).sort()).toEqual([false, true]);
    expect(await delivery(id)).toMatchObject({
      status: 'ASSIGNED',
      drivers: [driverId],
      history: 1,
      events: ['DRIVER_ASSIGNED'],
    });
  });

  it('is only for an order that is ready and paid', async () => {
    const driverId = await store.driver();
    const unpaid = await store.order({ total: 80 });
    await expect(assign(unpaid.deliveryId, driverId)).rejects.toMatchObject({
      status: 409,
    });
    await store.ready(unpaid);
    // Paid, but the kitchen has it again.
    await db.query(
      `update public.orders set status = 'PREPARING' where id = $1::uuid`,
      [unpaid.id],
    );
    await expect(assign(unpaid.deliveryId, driverId)).rejects.toThrow('READY');
    await db.query(
      `update public.orders set status = 'READY' where id = $1::uuid`,
      [unpaid.id],
    );
    await db.query(
      `update public.order_payments set status = 'REVIEW_REQUIRED', paid_at = null, verified_at = null where order_id = $1::uuid`,
      [unpaid.id],
    );
    await expect(assign(unpaid.deliveryId, driverId)).rejects.toMatchObject({
      status: 409,
    });
    expect(await delivery(unpaid.deliveryId)).toMatchObject({ history: 0 });
  });

  it('only takes an active driver of the branch, and a delivery of that branch', async () => {
    const id = await waiting();
    const driverId = await store.driver();
    const other = await store.branch('B2');
    await join(driverId, other);
    await expect(assign(id, driverId, undefined, 'B2')).rejects.toMatchObject({
      status: 404,
    });
    const neighbour = await createStore(db);
    try {
      await expect(assign(id, await neighbour.driver())).rejects.toMatchObject({
        status: 409,
      });
      await expect(
        assign(id, driverId, undefined, 'B1', neighbour.code),
      ).rejects.toMatchObject({ status: 404 });
    } finally {
      await neighbour.remove();
    }
    for (const [off, on] of [
      [
        `update public.delivery_driver_branches set status = 'DISABLED' where driver_id = $1::uuid`,
        `update public.delivery_driver_branches set status = 'ENABLED' where driver_id = $1::uuid`,
      ],
      [
        `update public.delivery_drivers set status = 'INACTIVE' where id = $1::uuid`,
        `update public.delivery_drivers set status = 'ACTIVE' where id = $1::uuid`,
      ],
    ]) {
      await db.query(off, [driverId]);
      await expect(assign(id, driverId)).rejects.toMatchObject({ status: 409 });
      await db.query(on, [driverId]);
    }
    await expect(assign(id, driverId)).resolves.toMatchObject({
      changed: true,
    });
  });

  it('changes the driver only from what the operator saw', async () => {
    const id = await waiting();
    const [first, second, third] = [
      await store.driver(),
      await store.driver(),
      await store.driver(),
    ];
    const seen = (await assign(id, first)).assignment.id;
    await expect(assign(id, second)).rejects.toMatchObject({ status: 409 });
    expectOneWins(
      await Promise.allSettled([
        assign(id, second, seen),
        assign(id, third, seen),
      ]),
    );
    const now = await delivery(id);
    expect(now).toMatchObject({
      status: 'ASSIGNED',
      history: 2,
      events: ['DRIVER_ASSIGNED', 'DRIVER_REASSIGNED'],
    });
    expect(now.drivers).toHaveLength(1);
    expect(now.drivers).not.toContain(first);
    // The first one is free for another delivery.
    await expect(assign(await waiting(), first)).resolves.toMatchObject({
      changed: true,
    });
  });
});

describe('a driver carries one delivery at a time', () => {
  it('when two deliveries of the branch are assigned at once', async () => {
    for (let i = 0; i < 5; i++) {
      const driverId = await store.driver();
      const [a, b] = [await waiting(), await waiting()];
      expectOneWins(
        await Promise.allSettled([assign(a, driverId), assign(b, driverId)]),
      );
    }
  });

  it('when they belong to two branches of the store', async () => {
    const driverId = await store.driver();
    const other = await store.branch('B2');
    await join(driverId, other);
    const [a, b] = [await waiting(), await waiting(other)];
    expectOneWins(
      await Promise.allSettled([
        assign(a, driverId),
        assign(b, driverId, undefined, 'B2'),
      ]),
    );
    const free = (await delivery(a)).drivers.length ? b : a;
    await expect(
      assign(free, driverId, undefined, free === a ? 'B1' : 'B2'),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe('sending it with the store delivery instead', () => {
  const orderOf = async (id: string) =>
    (
      await db.query<{ id: string }>(
        'select order_id::text as id from public.deliveries where id = $1::uuid',
        [id],
      )
    ).rows[0].id;

  it('never leaves it with both, also at the same time', async () => {
    for (let i = 0; i < 5; i++) {
      const id = await waiting();
      const driverId = await store.driver();
      const orderId = await orderOf(id);
      expectOneWins(
        await Promise.allSettled([
          assign(id, driverId),
          own.send(store.staff, orderId, { carrier: 'OWN' }),
        ]),
      );
      const now = await delivery(id);
      expect([now.carrier, now.status, now.drivers.length]).toEqual(
        now.carrier === 'STORE'
          ? ['STORE', 'EN_ROUTE', 0]
          : ['FASTPAY', 'ASSIGNED', 1],
      );
    }
  });

  it('does not collide with the kitchen marking the order ready', async () => {
    const orders = new OrderLifecycleService(db);
    for (let i = 0; i < 5; i++) {
      const id = await waiting();
      const orderId = await orderOf(id);
      await db.query(
        `update public.orders set status = 'PREPARING' where id = $1::uuid`,
        [orderId],
      );
      const send = () => own.send(store.staff, orderId, { carrier: 'OWN' });
      const [ready, sent] = await Promise.allSettled([
        orders.updateOrderStatus(orderId, 'READY', {
          ...store.staff,
          role: 'ADMIN',
        }),
        send(),
      ]);
      expect(ready.status).toBe('fulfilled');
      if (sent.status === 'rejected') {
        expect(sent.reason).toMatchObject({ status: 409 });
        await send();
      }
      expect(await delivery(id)).toMatchObject({
        carrier: 'STORE',
        status: 'EN_ROUTE',
      });
    }
  });

  it('is only for an order of the branch, and sends it once', async () => {
    const id = await waiting();
    const orderId = await orderOf(id);
    const other = await store.branch('B2');
    const send = (staff: Branch['staff']) =>
      own.send(staff, orderId, { carrier: 'YANGO' });
    await expect(send(other.staff)).rejects.toMatchObject({ status: 404 });
    expectOneWins(
      await Promise.allSettled([send(store.staff), send(store.staff)]),
    );
    await own.delivered(store.staff, orderId);
    await expect(own.delivered(store.staff, orderId)).rejects.toMatchObject({
      status: 409,
    });
    const order = await db.query(
      'select status from public.orders where id = $1::uuid',
      [orderId],
    );
    expect(order.rows).toEqual([{ status: 'COMPLETED' }]);
  });
});

describe('automatic dispatch', () => {
  it('waits until a driver is on shift, and serves the oldest first', async () => {
    const [first, second] = [await waiting(), await waiting()];
    const [off, paused, on] = [
      await store.driver(),
      await store.driver(),
      await store.driver(),
    ];
    await queue.runOnce();
    expect((await delivery(first)).status).toBe('WAITING_ASSIGNMENT');
    await shift(paused, 'PAUSED');
    await shift(on);
    await queue.runOnce();
    expect(await delivery(first)).toMatchObject({
      status: 'ASSIGNED',
      drivers: [on],
    });
    expect((await delivery(second)).status).toBe('WAITING_ASSIGNMENT');
    await shift(off);
    await queue.runOnce();
    expect((await delivery(second)).drivers).toEqual([off]);
  });

  it('does not collide with the operator', async () => {
    for (let i = 0; i < 5; i++) {
      const id = await waiting();
      const [mine, automatic] = [await store.driver(), await store.driver()];
      await shift(automatic);
      const [manual] = await Promise.allSettled([
        assign(id, mine),
        queue.runOnce(),
      ]);
      const now = await delivery(id);
      expect(now).toMatchObject({ status: 'ASSIGNED', history: 1 });
      expect(now.drivers).toEqual([
        manual.status === 'fulfilled' ? mine : automatic,
      ]);
      if (manual.status === 'rejected')
        expect(manual.reason).toMatchObject({ status: 409 });
      await db.query(
        `update public.delivery_driver_shifts set status = 'ENDED', ended_at = now(), end_reason = 'MANUAL' where driver_id = $1::uuid`,
        [automatic],
      );
    }
  });
});

describe('what each one sees', () => {
  const as = (role: string, branch: Branch) =>
    ({
      ...branch.staff,
      role,
      tenantCode: store.code,
      branchCode: 'B2',
    }) as unknown as StaffSessionPrincipal;

  it('is the queue of its branch; the administrator sees and assigns in all', async () => {
    const other = await store.branch('B2');
    const [here, there] = [await waiting(), await waiting(other)];
    const driverId = await store.driver();
    const list = async (branch: string) =>
      (await ops.getOperationalDeliveries(store.code, branch)).deliveries.map(
        (d) => d.id,
      );
    expect(await list('B1')).toEqual([here]);
    expect(await list('B2')).toEqual([there]);

    const manager = as('MANAGER', other);
    const admin = as('ADMIN', other);
    expect((await fleet.getFleet(manager)).waiting.map((d) => d.id)).toEqual([
      there,
    ]);
    expect((await fleet.getFleet(admin)).waiting).toHaveLength(2);
    await expect(fleet.getFleet(as('CASHIER', other))).rejects.toMatchObject({
      status: 403,
    });
    await expect(fleet.assign(manager, here, driverId)).rejects.toMatchObject({
      status: 404,
    });
    await expect(fleet.assign(admin, here, driverId)).resolves.toMatchObject({
      changed: true,
    });
    await expect(
      fleet.assign(admin, randomUUID(), driverId),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      (await ops.getOperationalDrivers(store.code, 'B1')).drivers,
    ).toMatchObject([
      { id: driverId, activeAssignments: 1, shift: { state: 'ON_DELIVERY' } },
    ]);
  });
});
