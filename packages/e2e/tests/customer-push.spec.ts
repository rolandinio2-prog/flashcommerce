import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

/**
 * Etapa 4: the customer's phone follows its order and receives a notice at each milestone. The order is
 * a store delivery paid in cash on delivery (which confirms it), then the kitchen starts preparing it.
 * FLASH_PUSH_PROVIDER=simulated in staging: push_messages records what would have been sent.
 */
test('customer push: the phone that follows an order gets each milestone', async ({ request }) => {
  test.setTimeout(120_000);
  const fixture = await StaffFixture.open();
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;
  let orderId = '';
  let restore: boolean | null = null;
  let staffHeaders: Record<string, string> = {};
  try {
    const point = await fixture.deliveryZonePoint();
    test.skip(!point, 'branch has no active delivery zone');

    const admin = await fixture.createManagerSession('COD-ADMIN', 'ADMIN');
    staffHeaders = { Cookie: `${STAFF_SESSION_COOKIE}=${admin.token}`, Origin: env.baseUrl };
    const services = await request.get(api('/ops/branch-configuration/services'), { headers: staffHeaders });
    expect(services.status(), await services.text()).toBe(200);
    const config = (await services.json()) as { deliveryConfigured: boolean; cashOnDelivery?: boolean };
    test.skip(!config.deliveryConfigured, 'delivery is not configured for this branch');
    restore = Boolean(config.cashOnDelivery);
    const setCash = (cashOnDelivery: boolean) =>
      request.patch(api('/ops/branch-configuration/payments'), {
        headers: staffHeaders,
        data: { cashOnDelivery, reason: 'Prueba automática de efectivo contra entrega' },
      });
    const publicCash = async () =>
      ((await (await request.get(api(`/catalog/services?tenant=${env.tenantCode}&branch=${env.branchCode}`))).json()) as {
        cashOnDelivery?: boolean;
      }).cashOnDelivery;

    // A store delivery order (QR by default) for the customer to pay.
    const catalog = (await (await request.get(api(`/catalog?tenant=${env.tenantCode}&branch=${env.branchCode}`))).json()) as {
      categories: { slug: string; products: { id: string; name: string; available?: boolean }[] }[];
    };
    // A product without size or garnish choices (the take-away checkout test uses the same one).
    const product = catalog.categories.flatMap((c) => c.products).find((p) => p.name === 'Coca-Cola · Personal');
    expect(product, 'an orderable product').toBeTruthy();
    const cart = (await (await request.post(api('/carts'), { data: { tenantCode: env.tenantCode, branchCode: env.branchCode } })).json()) as {
      cartToken?: string; token?: string;
    };
    const cartToken = cart.cartToken ?? cart.token ?? '';
    expect(cartToken).not.toBe('');
    const added = await request.post(api(`/carts/${cartToken}/items`), { data: { productId: product!.id, quantity: 6 } });
    expect(added.status(), await added.text()).toBeLessThan(300);
    const fulfillment = {
      customerName: 'QA Efectivo',
      customerPhone: '7' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0'),
      deliveryAddress: 'Av. Prueba Efectivo 100',
      deliveryLatitude: point!.latitude,
      deliveryLongitude: point!.longitude,
    };
    const quote = await request.post(api('/orders/delivery-quote'), { data: { ...fulfillment, cartToken, orderType: 'DELIVERY' } });
    expect(quote.status(), await quote.text()).toBeLessThan(300);
    const { quoteToken, total } = (await quote.json()) as { quoteToken: string; total: number };
    const created = await request.post(api('/orders'), {
      data: { cartToken, orderType: 'DELIVERY', ...fulfillment, deliveryQuoteToken: quoteToken },
    });
    expect(created.status(), await created.text()).toBeLessThan(300);
    const order = (await created.json()) as { trackingToken: string; orderNumber: number; status: string };
    orderId = (
      await db.query<{ id: string }>(
        `select o.id::text from public.orders o join public.tenants t on t.id=o.tenant_id where upper(t.code)=$1 and o.order_number=$2`,
        [env.tenantCode, order.orderNumber],
      )
    ).rows[0].id;
    const chooseCash = () =>
      request.post(api(`/payments/orders/${order.trackingToken}/cod`), { headers: { 'Idempotency-Key': randomUUID() } });

    // The FastPay app on this phone follows the order.
    const phone = 'e2e-customer-' + randomUUID();
    expect((await request.post(api(`/orders/track/${order.trackingToken}/push-device`), { data: { token: phone, platform: 'WINDOWS' } })).status()).toBe(400);
    const sub = await request.post(api(`/orders/track/${order.trackingToken}/push-device`), { data: { token: phone, platform: 'ANDROID' } });
    expect(sub.status(), await sub.text()).toBe(201);
    const subscribed = (await sub.json()) as { subscribed: boolean; pushEnabled: boolean };
    expect(subscribed.subscribed).toBe(true);
    test.skip(!subscribed.pushEnabled, 'FLASH_PUSH_PROVIDER is not set on this API');
    const titlesFor = async (token: string) =>
      (await db.query<{ title: string }>(
        `select m.title from public.push_messages m join public.push_devices d on d.id = m.device_id
          where d.token = $1 and m.kind = 'ORDER_STATUS' and m.status = 'SENT' order by m.created_at`,
        [token],
      )).rows.map((r) => r.title);
    const sentTitles = () => titlesFor(phone);

    expect((await setCash(true)).status()).toBe(200);
    expect(await publicCash()).toBe(true);
    const cash = await chooseCash();
    expect(cash.status(), await cash.text()).toBeLessThan(300);
    // Confirmed (by choosing cash) → notice; preparing (kitchen) → another notice.
    await expect.poll(sentTitles, { timeout: 15_000 }).toEqual([`Pedido #${order.orderNumber} confirmado`]);

    // In the app, cash confirms the order in the same instant it is placed, so the phone subscribes
    // after the confirmation: its first subscription still gets «confirmado», and only once.
    const latePhone = 'e2e-customer-' + randomUUID();
    const subscribeLate = () =>
      request.post(api(`/orders/track/${order.trackingToken}/push-device`), { data: { token: latePhone, platform: 'ANDROID' } });
    expect((await subscribeLate()).status()).toBe(201);
    await expect.poll(() => titlesFor(latePhone), { timeout: 15_000 }).toEqual([`Pedido #${order.orderNumber} confirmado`]);
    expect((await subscribeLate()).status()).toBe(201);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(await titlesFor(latePhone)).toEqual([`Pedido #${order.orderNumber} confirmado`]);
    expect(await sentTitles()).toEqual([`Pedido #${order.orderNumber} confirmado`]);

    const preparing = await request.patch(api(`/ops/orders/${orderId}/status`), { headers: staffHeaders, data: { status: 'PREPARING' } });
    expect(preparing.status(), await preparing.text()).toBe(200);
    await expect.poll(sentTitles, { timeout: 15_000 }).toEqual([`Pedido #${order.orderNumber} confirmado`, 'Estamos preparando tu pedido']);
  } finally {
    await db.query(`delete from public.push_devices where token like 'e2e-customer-%'`);
    if (orderId) {
      // Keep the test order out of the kitchen and of dispatch.
      await db.query(`update public.deliveries set status='CANCELLED' where order_id=$1 and status not in ('DELIVERED','CANCELLED')`, [orderId]);
      await db.query(`update public.orders set status='CANCELLED' where id=$1 and status not in ('COMPLETED','CANCELLED')`, [orderId]);
    }
    if (restore !== null)
      await request.patch(api('/ops/branch-configuration/payments'), {
        headers: staffHeaders,
        data: { cashOnDelivery: restore, reason: 'Restaurar configuración tras la prueba' },
      });
    await db.end();
    await fixture.dispose();
  }
});
