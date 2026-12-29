import { randomUUID } from 'crypto';

import type { DatabaseService } from '../../src/core/database/database.service';
import { CourierService } from '../../src/delivery/courier/courier.service';
import { DeliveryCheckoutService } from '../../src/delivery/delivery-checkout.service';
import { assertDeliveryQrPaid } from '../../src/payments/delivery-payment-policy';
import { createStore, testDatabase, type Store } from './store';

let db: DatabaseService;
let courier: CourierService;
let store: Store;

beforeAll(() => {
  db = testDatabase();
  // Creating the delivery row uses neither the map nor its meter.
  courier = new CourierService(
    db,
    new DeliveryCheckoutService(db, {} as never, {} as never, {} as never),
  );
});
beforeEach(async () => {
  store = await createStore(db);
  await db.query(
    `update public.branches set delivery_origin_latitude = -17.4, delivery_origin_longitude = -63.4 where id = $1::uuid`,
    [store.staff.branchId],
  );
  await db.query(
    'update public.delivery_zones set delivery_fee = 12.5 where branch_id = $1::uuid',
    [store.staff.branchId],
  );
});
afterEach(() => store.remove());
afterAll(() => db.onModuleDestroy());

const door = {
  recipientName: 'Eva Roca',
  recipientPhone: '70000001',
  addressText: 'Calle 1',
  latitude: -17.5,
  longitude: -63.5,
};
/** Its own pickup point, right next to the door. */
const nearClient = (more: object = {}) =>
  courier.createClient(store.staff, {
    code: `F${randomUUID().slice(0, 6)}`,
    name: 'Farmacia',
    phone: '70000009',
    pickupAddress: 'Calle 9',
    pickupLatitude: -17.5,
    pickupLongitude: -63.51,
    ...more,
  });
const perKm = (courierClientId?: string, perKmFee = 1) =>
  courier.setRate(store.staff, {
    courierClientId,
    pricingMode: 'DISTANCE',
    baseFee: 5,
    perKmFee,
    minFee: 0,
  });
const requests = async () =>
  (await courier.listRequests(store.staff)).requests.length;
const pause = (state: string) =>
  db.query(
    `insert into public.branch_service_settings (tenant_id, branch_id, states)
     values ($1::uuid, $2::uuid, jsonb_build_object('ORDERING','ENABLED','DELIVERY',$3::text,'TAKEAWAY','ENABLED',
             'PICKUP','ENABLED','DINE_IN','ENABLED','RESERVATIONS','ENABLED'))
     on conflict (tenant_id, branch_id) do update set states = excluded.states`,
    [store.tenantId, store.staff.branchId, state],
  );

describe('the fee', () => {
  it('is the one of the zone while there is no rate', async () => {
    expect(await courier.quote(store.staff, door)).toMatchObject({
      pricingMode: 'ZONE',
      fee: 12.5,
    });
  });

  it('is measured from the pickup point of the client, the same when quoting and when creating', async () => {
    await perKm();
    const client = await nearClient();
    const input = { ...door, courierClientId: client.id };
    const quote = await courier.quote(store.staff, input);
    expect(quote.distanceMeters).toBeLessThan(2000);
    const made = await courier.createRequest(store.staff, input);
    expect(made).toMatchObject({
      fee: quote.fee,
      distanceMeters: quote.distanceMeters,
    });
    const fromBranch = await courier.quote(store.staff, door);
    expect(fromBranch.distanceMeters).toBeGreaterThan(10_000);
    expect(fromBranch.fee).toBeGreaterThan(quote.fee);
  });

  it('uses the rate of the client before the general one, and the manual fee before both', async () => {
    const client = await nearClient();
    await perKm(undefined, 0);
    await courier.setRate(store.staff, {
      courierClientId: client.id,
      pricingMode: 'DISTANCE',
      minFee: 9.3,
    });
    const input = { ...door, courierClientId: client.id };
    expect((await courier.quote(store.staff, input)).fee).toBe(9.3);
    expect((await courier.quote(store.staff, door)).fee).toBe(5);
    const manual = await courier.createRequest(store.staff, {
      ...input,
      feeOverride: 7.1,
    });
    expect(manual.fee).toBe(7.1);
  });

  it('is written by hand only by who sets the rates', async () => {
    const as = (role: 'ADMIN' | 'MANAGER' | 'CASHIER', feeOverride?: unknown) =>
      courier.createRequest({ ...store.staff, role }, { ...door, feeOverride });
    for (const fee of [0, '0', 7.1])
      await expect(as('CASHIER', fee)).rejects.toThrow(
        'Solo un encargado o administrador',
      );
    expect(await requests()).toBe(0);
    // An empty field is not a manual fee.
    for (const empty of [undefined, null, ''])
      expect((await as('CASHIER', empty)).fee).toBe(12.5);
    for (const role of ['ADMIN', 'MANAGER'] as const)
      expect((await as(role, 0)).fee).toBe(0);
  });

  it('keeps one rate when two people save it at the same time', async () => {
    const client = await nearClient();
    await Promise.all(
      [1, 2, 3, 4].flatMap((n) => [perKm(undefined, n), perKm(client.id, n)]),
    );
    expect((await courier.listRates(store.staff)).rates).toHaveLength(2);
  });

  it('rejects amounts that are not money', async () => {
    for (const bad of [
      { feeOverride: -1 },
      { collectAmount: -5 },
      { collectAmount: 'x' },
    ])
      await expect(
        courier.createRequest(store.staff, { ...door, ...bad }),
      ).rejects.toThrow('no es válido');
    expect(await requests()).toBe(0);
  });
});

describe('a request', () => {
  it('is ready for a driver with the pickup data of the client and the exact cash to collect', async () => {
    const client = await nearClient();
    const made = await courier.createRequest(store.staff, {
      ...door,
      courierClientId: client.id,
      collectAmount: 150.35,
    });
    const saved = await db.query(
      `select o.status, o.payment_status, o.total::text, d.status as delivery, d.pickup_name, d.pickup_address,
              d.pickup_latitude::float8 as latitude, d.quoted_delivery_fee::text as fee,
              (select array_agg(p.provider || ' ' || p.status || ' ' || p.amount) from public.order_payments p
                where p.order_id = o.id) as payments
         from public.orders o join public.deliveries d on d.order_id = o.id where o.id = $1::uuid`,
      [made.orderId],
    );
    expect(saved.rows).toEqual([
      {
        status: 'READY',
        payment_status: 'AWAITING_CONFIRMATION',
        total: '150.35',
        delivery: 'WAITING_ASSIGNMENT',
        pickup_name: 'Farmacia',
        pickup_address: 'Calle 9',
        latitude: -17.5,
        fee: '12.50',
        payments: ['DRIVER_COD AWAITING_CONFIRMATION 150.35'],
      },
    ]);
  });

  it('can go out with cash to collect and with nothing to collect', async () => {
    for (const collectAmount of [0, 50]) {
      const made = await courier.createRequest(store.staff, {
        ...door,
        collectAmount,
      });
      await expect(
        db.withTransaction((client) =>
          assertDeliveryQrPaid(client, {
            tenant_id: store.tenantId,
            branch_id: store.staff.branchId,
            order_id: made.orderId,
          }),
        ),
      ).resolves.toBeUndefined();
    }
  });

  it('is made once when it is sent again, also at the same time', async () => {
    const input = {
      ...door,
      requestKey: randomUUID(),
      collectAmount: 80.1,
      feeOverride: 7.1,
    };
    const send = () => courier.createRequest(store.staff, input);
    const [first, ...others] = [
      ...(await Promise.all([send(), send(), send()])),
      await send(),
    ];
    for (const other of others) expect(other).toEqual(first);
    expect(await requests()).toBe(1);
    // The answer of a request already made does not depend on the branch taking new ones.
    await pause('DRAINING');
    expect(await send()).toEqual(first);
    await pause('ENABLED');
    await courier.createRequest(store.staff, {
      ...input,
      requestKey: randomUUID(),
    });
    expect(await requests()).toBe(2);
  });

  it('does not get the request of another branch or business with its key', async () => {
    const requestKey = randomUUID();
    const mine = await courier.createRequest(store.staff, {
      ...door,
      requestKey,
    });
    const other = await createStore(db);
    try {
      await db.query(
        `update public.branches set delivery_origin_latitude = -17.4, delivery_origin_longitude = -63.4 where id = $1::uuid`,
        [other.staff.branchId],
      );
      const theirs = await courier.createRequest(other.staff, {
        ...door,
        requestKey,
      });
      expect(theirs.orderId).not.toBe(mine.orderId);
    } finally {
      await other.remove();
    }
  });

  it('is rejected while the branch has its deliveries paused or closed', async () => {
    for (const state of ['DRAINING', 'DISABLED']) {
      await pause(state);
      await expect(courier.createRequest(store.staff, door)).rejects.toThrow(
        'en pausa',
      );
    }
    await db.query(
      "update public.branches set status = 'INACTIVE' where id = $1::uuid",
      [store.staff.branchId],
    );
    await expect(courier.createRequest(store.staff, door)).rejects.toThrow(
      'no está disponible',
    );
    expect(await requests()).toBe(0);
  });

  it('can be made by a fleet that does not offer delivery to customers of its own', async () => {
    await db.query(
      `update public.tenants set offered_services = '{TAKEAWAY}' where id = $1::uuid`,
      [store.tenantId],
    );
    await courier.createRequest(store.staff, door);
    expect(await requests()).toBe(1);
  });

  it('is rejected outside the zones and without the Delivery product', async () => {
    await expect(
      courier.createRequest(store.staff, { ...door, latitude: -10 }),
    ).rejects.toThrow('fuera de la zona');
    await db.query(
      `update public.tenant_products set status = 'INACTIVE' where tenant_id = $1::uuid and product = 'DELIVERY'`,
      [store.tenantId],
    );
    await expect(courier.createRequest(store.staff, door)).rejects.toThrow(
      'no está activo',
    );
  });
});

describe('a client', () => {
  it('of another business cannot be used, priced or changed', async () => {
    const client = await nearClient();
    const other = await createStore(db);
    try {
      const input = { ...door, courierClientId: client.id };
      for (const attempt of [
        courier.quote(other.staff, input),
        courier.createRequest(other.staff, input),
        courier.setRate(other.staff, {
          courierClientId: client.id,
          pricingMode: 'ZONE',
        }),
        courier.updateClient(other.staff, client.id, { name: 'Otro' }),
      ])
        await expect(attempt).rejects.toThrow('Cliente no encontrado');
      expect((await courier.listClients(other.staff)).clients).toEqual([]);
    } finally {
      await other.remove();
    }
  });

  it('that is inactive takes no more requests', async () => {
    const client = await nearClient();
    await courier.updateClient(store.staff, client.id, { status: 'INACTIVE' });
    const input = { ...door, courierClientId: client.id };
    await expect(courier.quote(store.staff, input)).rejects.toThrow('inactivo');
    await expect(courier.createRequest(store.staff, input)).rejects.toThrow(
      'inactivo',
    );
  });

  it('keeps what a change does not mention, and its code is not repeated', async () => {
    const client = await nearClient({ code: 'far-1' });
    expect(
      await courier.updateClient(store.staff, client.id, { phone: '' }),
    ).toEqual({ ...client, code: 'FAR-1', phone: null });
    await expect(nearClient({ code: 'FAR-1' })).rejects.toThrow('Ya existe');
  });
});
