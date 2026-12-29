import { randomUUID } from 'crypto';

import { CartService } from '../../src/commerce/cart/cart.service';
import { CheckoutService } from '../../src/commerce/order/checkout.service';
import { CustomerRecoveryService } from '../../src/commerce/order/customer-recovery.service';
import { OrderTrackingService } from '../../src/commerce/order/order-tracking.service';
import type { CreateOrderInput } from '../../src/commerce/order/order.types';
import type { DatabaseService } from '../../src/core/database/database.service';
import { DeliveryCheckoutService } from '../../src/delivery/delivery-checkout.service';
import { DeliveryDispatchQueueService } from '../../src/delivery/delivery-dispatch-queue.service';
import { DeliveryPublicTrackingService } from '../../src/delivery/delivery-public-tracking.service';
import { DeliveryRoutingService } from '../../src/delivery/delivery-routing.service';
import type { GeoProvider } from '../../src/delivery/geo-provider';
import { GeoUsageMeterService } from '../../src/delivery/geo-usage-meter.service';
import { ShippingService } from '../../src/shipping/shipping.service';
import { createStore, testDatabase, type Store } from './store';

let db: DatabaseService;
let carts: CartService;
let quotes: DeliveryCheckoutService;
let checkout: CheckoutService;
let queue: DeliveryDispatchQueueService;
let store: Store;
let productId: string;

const calculateRoute = jest.fn(() =>
  Promise.resolve({ distanceMeters: 2500, durationSeconds: 600 }),
);

beforeAll(() => {
  db = testDatabase();
  const geo = { calculateRoute } as unknown as GeoProvider;
  const meter = new GeoUsageMeterService(db);
  const routing = new DeliveryRoutingService(meter, geo);
  carts = new CartService(db);
  quotes = new DeliveryCheckoutService(db, meter, geo, routing);
  checkout = new CheckoutService(
    db,
    quotes,
    new OrderTrackingService(
      db,
      new DeliveryPublicTrackingService(db, routing),
    ),
    new CustomerRecoveryService(db),
    new ShippingService(db),
  );
  queue = new DeliveryDispatchQueueService(db);
});
beforeEach(async () => {
  calculateRoute.mockClear();
  store = await createStore(db);
  await db.query(
    `update public.branches set delivery_origin_latitude = -17.4, delivery_origin_longitude = -63.4,
            delivery_default_prep_minutes = 10 where id = $1::uuid`,
    [store.staff.branchId],
  );
  await zone({ fee: 12.5, minimum: 20 });
  productId = await product(25);
});
afterEach(() => store.remove());
afterAll(() => db.onModuleDestroy());

const zone = (input: { fee?: number; minimum?: number }) =>
  db.query(
    `update public.delivery_zones set delivery_fee = coalesce($2, delivery_fee), minimum_order = coalesce($3, minimum_order)
      where branch_id = $1::uuid`,
    [store.staff.branchId, input.fee ?? null, input.minimum ?? null],
  );
const product = async (price: number) => {
  const r = await db.query<{ id: string }>(
    'insert into public.products (tenant_id, name) values ($1::uuid, $2) returning id::text',
    [store.tenantId, `Producto ${price}`],
  );
  await db.query(
    `insert into public.branch_products (tenant_id, branch_id, product_id, price)
     values ($1::uuid, $2::uuid, $3::uuid, $4::numeric)`,
    [store.tenantId, store.staff.branchId, r.rows[0].id, price],
  );
  return r.rows[0].id;
};
const cart = async (quantity = 2, id = productId) => {
  const { token: cartToken } = await carts.createCart(store.code, 'B1');
  await carts.addItem(cartToken, id, quantity);
  return cartToken;
};
const door = {
  orderType: 'DELIVERY',
  customerName: 'Eva Roca',
  customerPhone: '70000001',
  deliveryAddress: 'Calle 1',
  deliveryLatitude: -17.5,
  deliveryLongitude: -63.5,
};
const request = (cartToken: string, more: object = {}) =>
  ({ cartToken, ...door, ...more }) as CreateOrderInput;
const buy = async (more: object = {}, cartToken?: string) => {
  const input = request(cartToken ?? (await cart()), more);
  const { quoteToken } = await checkout.quoteDelivery(input);
  return checkout.createOrder({ ...input, deliveryQuoteToken: quoteToken });
};
type Order = { id: string; trackingToken: string };

const pay = async (o: Order, attempt = 1) => {
  await db.query(
    `insert into public.order_payments
       (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, paid_at, verified_at)
     select tenant_id, branch_id, id, $2::int, 'QR', 'BCP_QR', 'PAID', total, now(), now()
       from public.orders where id = $1::uuid`,
    [o.id, attempt],
  );
  await db.query(
    `update public.orders set payment_status = 'PAID', status = 'CONFIRMED' where id = $1::uuid`,
    [o.id],
  );
};
const setOrder = (o: Order, column: 'status' | 'payment_status', to: string) =>
  db.query(`update public.orders set ${column} = $2 where id = $1::uuid`, [
    o.id,
    to,
  ]);
/** The deliveries that carry an order now, with the others that travel in them. */
const carriedBy = async (o: Order) =>
  (
    await db.query<{
      id: string;
      status: string;
      fee: string;
      orders: string[];
    }>(
      `select d.id::text, d.status, d.quoted_delivery_fee::text as fee,
              array(select x.order_id::text from public.delivery_order_memberships x
                     where x.delivery_id = d.id and x.membership_status in ('PENDING', 'ACTIVE') order by x.joined_at) as orders
         from public.delivery_order_memberships m
         join public.deliveries d on d.id = m.delivery_id
        where m.order_id = $1::uuid and m.membership_status in ('PENDING', 'ACTIVE')`,
      [o.id],
    )
  ).rows;

describe('the price of the delivery', () => {
  it('is the one of the zone, the same when quoting and when buying', async () => {
    const input = request(await cart());
    const quote = await checkout.quoteDelivery(input);
    expect(quote).toMatchObject({
      subtotal: 50,
      deliveryFee: 12.5,
      total: 62.5,
      eta: { minMinutes: 20, maxMinutes: 40 },
    });
    const order = await checkout.createOrder({
      ...input,
      deliveryQuoteToken: quote.quoteToken,
    });
    const saved = await db.query(
      `select o.subtotal::text, o.delivery_fee::text, o.total::text, o.payment_status,
              d.status, d.quoted_delivery_fee::text as quoted, d.distance_meters
         from public.orders o join public.deliveries d on d.order_id = o.id where o.id = $1::uuid`,
      [order.id],
    );
    expect(saved.rows).toEqual([
      {
        subtotal: '50.00',
        delivery_fee: '12.50',
        total: '62.50',
        payment_status: 'PENDING',
        status: 'CREATED',
        quoted: '12.50',
        distance_meters: 2500,
      },
    ]);
  });

  it('is exact to the cent', async () => {
    await zone({ fee: 0.04, minimum: 0.3 });
    const cartToken = await cart(3, await product(0.1));
    await carts.addItem(cartToken, await product(0.6), 1);
    const input = request(cartToken);
    expect((await carts.getCart(input.cartToken!)).summary).toMatchObject({
      subtotal: 0.9,
    });
    const quote = await checkout.quoteDelivery(input);
    expect([quote.subtotal, quote.total]).toEqual([0.9, 0.94]);
    const order = await checkout.createOrder({
      ...input,
      deliveryQuoteToken: quote.quoteToken,
    });
    expect(
      (order as unknown as { items: { lineTotal: number }[] }).items[0]
        .lineTotal,
    ).toBe(0.3);
  });

  it('must be quoted again when anything changed', async () => {
    const other = await product(5);
    const changes: ((token: string) => Promise<unknown>)[] = [
      () => zone({ fee: 1 }),
      () =>
        db.query(
          'update public.branch_products set price = 30 where product_id = $1::uuid',
          [productId],
        ),
      (token) => carts.addItem(token, other, 1),
    ];
    for (const change of changes) {
      const input = request(await cart());
      const { quoteToken } = await checkout.quoteDelivery(input);
      await change(input.cartToken!);
      await expect(
        checkout.createOrder({ ...input, deliveryQuoteToken: quoteToken }),
      ).rejects.toMatchObject({ status: 409 });
    }
    const input = request(await cart());
    const { quoteToken } = await checkout.quoteDelivery(input);
    for (const more of [
      { deliveryLatitude: -17.6 },
      { deliveryAddress: 'Calle 2' },
      { deliveryQuoteToken: undefined },
    ])
      await expect(
        checkout.createOrder({
          ...input,
          deliveryQuoteToken: quoteToken,
          ...more,
        }),
      ).rejects.toMatchObject({ status: 409 });
    const orders = await db.query(
      'select 1 from public.orders where tenant_id = $1::uuid',
      [store.tenantId],
    );
    expect(orders.rowCount).toBe(0);
  });

  it('is only for an address inside, from the minimum, in a branch that delivers', async () => {
    const refused = async (more: object = {}, quantity = 2) =>
      expect(
        checkout.quoteDelivery(request(await cart(quantity), more)),
      ).rejects.toMatchObject({ status: 409 });
    await refused({ deliveryLatitude: -16.5, deliveryLongitude: -68.1 });
    await zone({ minimum: 50.01 });
    await refused();
    await zone({ minimum: 50 });
    // Nothing of this reached the map provider, which charges for each route.
    expect(calculateRoute).not.toHaveBeenCalled();
    await expect(buy()).resolves.toBeDefined();
    await db.query(
      `update public.delivery_zones set status = 'INACTIVE' where branch_id = $1::uuid`,
      [store.staff.branchId],
    );
    await refused();
    await db.query(
      `update public.branches set delivery_enabled = false where id = $1::uuid`,
      [store.staff.branchId],
    );
    await refused();
  });

  it('takes the zone with priority where two overlap', async () => {
    await db.query(
      `insert into public.delivery_zones (tenant_id, branch_id, code, name, area, eta_min_minutes, eta_max_minutes, delivery_fee, priority)
       select tenant_id, branch_id, 'Z0', 'Cerca', area, 10, 20, 5, 1 from public.delivery_zones where branch_id = $1::uuid`,
      [store.staff.branchId],
    );
    await expect(
      checkout.quoteDelivery(request(await cart())),
    ).resolves.toMatchObject({ deliveryFee: 5, zone: { code: 'Z0' } });
  });

  it('makes one order when «Confirmar» is pressed twice', async () => {
    const input = request(await cart());
    const { quoteToken } = await checkout.quoteDelivery(input);
    const send = () =>
      checkout.createOrder({ ...input, deliveryQuoteToken: quoteToken });
    const [a, b] = await Promise.all([send(), send()]);
    expect(a.id).toBe(b.id);
    expect(await carriedBy(a)).toHaveLength(1);
  });
});

describe('another order for the same door', () => {
  const add = (to: Order, more: object = {}) =>
    buy({ additionalToTrackingToken: to.trackingToken, ...more });
  const first = async () => {
    const order = await buy();
    await pay(order);
    return order;
  };
  const olderBy = (o: Order, minutes: number) =>
    db.query(
      `update public.delivery_order_memberships set joined_at = now() - make_interval(mins => $2::int) where order_id = $1::uuid`,
      [o.id, minutes],
    );

  it('travels with the first one and pays no delivery', async () => {
    const one = await first();
    const two = await add(one);
    expect(two).toMatchObject({ totals: { deliveryFee: 0, total: 50 } });
    await pay(two);
    expect((await carriedBy(two))[0].orders).toEqual([one.id, two.id]);
    // Both leave together: ready only when the second is.
    await setOrder(one, 'status', 'READY');
    expect((await carriedBy(one))[0].status).toBe('CREATED');
    await setOrder(two, 'status', 'READY');
    expect((await carriedBy(one))[0].status).toBe('WAITING_ASSIGNMENT');
  });

  it('pays its own delivery to another address, or when the first one is not paid', async () => {
    const one = await first();
    const away = await add(one, { ...door, deliveryAddress: 'Calle 9' });
    expect(away).toMatchObject({ totals: { deliveryFee: 12.5 } });
    expect((await carriedBy(away))[0].orders).toEqual([away.id]);
    const unpaid = await buy();
    await expect(add(unpaid)).rejects.toMatchObject({ status: 409 });
    const neighbour = await createStore(db);
    try {
      await expect(
        carts.createCart(neighbour.code, 'B1').then(({ token: cartToken }) =>
          checkout.quoteDelivery(
            request(cartToken, {
              additionalToTrackingToken: one.trackingToken,
            }),
          ),
        ),
      ).rejects.toMatchObject({ status: 409 });
    } finally {
      await neighbour.remove();
    }
  });

  it.each(['EXPIRED', 'FAILED'])(
    'still reaches the door when its first QR was %s and the next one is paid',
    async (how) => {
      const one = await first();
      const two = await add(one);
      await setOrder(two, 'payment_status', how);
      // The first one no longer waits for it.
      await setOrder(one, 'status', 'READY');
      expect((await carriedBy(one))[0].status).toBe('WAITING_ASSIGNMENT');
      await setOrder(two, 'payment_status', 'AWAITING_CONFIRMATION');
      expect(await carriedBy(two)).toEqual([]);
      await pay(two, 2);
      const own = await carriedBy(two);
      expect(own).toMatchObject([
        { status: 'CREATED', fee: '0.00', orders: [two.id] },
      ]);
      const same = await db.query<{ same: boolean }>(
        `select a.address_text = b.address_text and a.recipient_phone = b.recipient_phone
                and a.zone_id = b.zone_id and gis.ST_Equals(a.destination::gis.geometry, b.destination::gis.geometry) as same
           from public.deliveries a, public.deliveries b where a.id = $1::uuid and b.id = $2::uuid`,
        [own[0].id, (await carriedBy(one))[0].id],
      );
      expect(same.rows).toEqual([{ same: true }]);
      await setOrder(two, 'status', 'READY');
      expect((await carriedBy(two))[0].status).toBe('WAITING_ASSIGNMENT');
    },
  );

  it('does not hold a paid one that is ready while nobody pays it', async () => {
    const one = await first();
    const two = await add(one);
    await setOrder(one, 'status', 'READY');
    await queue.runOnce();
    // It was just placed: the buyer may be paying.
    expect((await carriedBy(one))[0].status).toBe('CREATED');
    await olderBy(two, 11);
    await queue.runOnce();
    expect(await carriedBy(one)).toMatchObject([
      { status: 'WAITING_ASSIGNMENT', orders: [one.id] },
    ]);
    await pay(two);
    expect((await carriedBy(two))[0].orders).toEqual([two.id]);
  });

  it('has one delivery when it is paid just as the first one stops waiting', async () => {
    for (let i = 0; i < 5; i++) {
      const one = await first();
      const two = await add(one);
      await setOrder(one, 'status', 'READY');
      await olderBy(two, 11);
      await Promise.all([pay(two), queue.runOnce()]);
      expect(await carriedBy(two)).toHaveLength(1);
      expect(await carriedBy(one)).toHaveLength(1);
    }
  });

  it('waits for a paid one still in the kitchen, however long', async () => {
    const one = await first();
    const two = await add(one);
    await pay(two);
    await setOrder(one, 'status', 'READY');
    await olderBy(two, 60);
    await queue.runOnce();
    expect(await carriedBy(one)).toMatchObject([
      { status: 'CREATED', orders: [two.id, one.id] },
    ]);
  });

  it('makes no delivery for an order that was cancelled', async () => {
    const one = await first();
    const two = await add(one);
    await setOrder(two, 'status', 'CANCELLED');
    await setOrder(two, 'payment_status', 'PAID');
    expect(await carriedBy(two)).toEqual([]);
    expect((await carriedBy(one))[0].orders).toEqual([one.id]);
  });
});

it('the public quote does not depend on the subtotal the buyer sends to give a price', async () => {
  const ask = (subtotal: number, code = store.code) =>
    quotes.quoteDelivery({
      tenantCode: code,
      branchCode: 'B1',
      latitude: -17.5,
      longitude: -63.5,
      subtotal,
    });
  await expect(ask(19.99)).resolves.toMatchObject({
    available: false,
    reason: 'MINIMUM_ORDER_NOT_MET',
    minimumOrderMissing: 0.01,
    deliveryFee: 12.5,
  });
  expect(calculateRoute).not.toHaveBeenCalled();
  await expect(ask(20)).resolves.toMatchObject({
    available: true,
    deliveryFee: 12.5,
  });
  await expect(ask(-1)).rejects.toMatchObject({ status: 400 });
  await expect(ask(20, `X${randomUUID().slice(0, 8)}`)).rejects.toMatchObject({
    status: 404,
  });
});
