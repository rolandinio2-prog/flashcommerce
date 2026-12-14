import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

/**
 * V6: a QR-paid delivery order leaves with the store's own delivery. Ops records Yango, the driver and
 * a tracking link («Marcar en camino»): the delivery is STORE and EN_ROUTE, FastPay never dispatches it,
 * the customer tracking shows the company and link, and «Marcar como entregado» completes the order.
 */
test('store delivery: sent with Yango from Ops, tracked by the customer, marked delivered', async ({ request }) => {
  const fixture = await StaffFixture.open();
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  let orderId = '';
  try {
    const point = await fixture.deliveryZonePoint();
    test.skip(!point, 'branch has no active delivery zone');
    const { token } = await fixture.createManagerSession('STOREDLV');
    const headers = { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, Origin: env.baseUrl };
    const courier = (p: string) => `${env.apiUrl}/api/v1/ops/courier${p}`;
    const code = `E2E${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const client = (await (await request.post(courier('/clients'), { headers, data: { code, name: `Tienda ${code}` } })).json()) as { id: string };
    await request.put(courier('/rates'), { headers, data: { courierClientId: client.id, pricingMode: 'DISTANCE', baseFee: 0, perKmFee: 0, minFee: 10 } });
    const res = await request.post(courier('/requests'), {
      headers,
      data: { courierClientId: client.id, recipientName: 'Carla E2E', recipientPhone: '72121289', addressText: 'Calle Libertad 310', latitude: point!.latitude, longitude: point!.longitude },
    });
    expect(res.status(), await res.text()).toBe(201);
    const orderNumber = ((await res.json()) as { orderNumber: number }).orderNumber;
    const o = await db.query<{ id: string; tenant_id: string; branch_id: string; tracking_token: string }>(
      `select o.id::text, o.tenant_id::text, o.branch_id::text, o.tracking_token::text from public.orders o
        join public.tenants t on t.id=o.tenant_id and t.code=$1 where o.order_number=$2`,
      [env.tenantCode, orderNumber],
    );
    const { id, tenant_id, branch_id, tracking_token } = o.rows[0];
    orderId = id;
    // Paid with QR before it leaves (the only way with the store's own delivery).
    await db.query('update public.orders set total=greatest(total, 10) where id=$1', [id]);
    await db.query(
      `insert into public.order_payments (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, currency, external_reference, paid_at, verified_at)
       select $1,$2,$3,1,'QR','BCP_QR','PAID',total,'BOB',$4, now(), now() from public.orders where id=$3`,
      [tenant_id, branch_id, id, `E2E-V6-${orderNumber}`],
    );
    await db.query("update public.orders set payment_status='PAID' where id=$1", [id]);
    await db.query(
      "delete from public.delivery_assignments where delivery_id in (select id from public.deliveries where order_id=$1) and status in ('ASSIGNED','ACCEPTED')",
      [id],
    );
    await db.query("update public.deliveries set status='WAITING_ASSIGNMENT' where order_id=$1", [id]);

    const api = (p: string) => `${env.apiUrl}/api/v1/ops/store-delivery/orders/${id}${p}`;
    const bad = await request.post(api('/send'), { headers, data: { carrier: 'YANGO', trackingUrl: 'http://yango.com/x' } });
    expect(bad.status()).toBe(400);
    const sent = await request.post(api('/send'), {
      headers,
      data: { carrier: 'YANGO', driver: 'Marco, +591 7 654 3210', trackingUrl: 'https://yango.com/track/e2e' },
    });
    expect(sent.status(), await sent.text()).toBe(201);
    expect((await sent.json()).delivery).toMatchObject({ carrier: 'STORE', status: 'EN_ROUTE', company: 'Yango', driver: 'Marco, +591 7 654 3210' });
    expect((await request.post(api('/send'), { headers, data: { carrier: 'YANGO' } })).status()).toBe(409);

    // FastPay never dispatches it and it is not on the monitor queue.
    const d = await db.query<{ carrier: string; ok: boolean }>(
      'select carrier, public.flashdelivery_bundle_dispatchable_v1(tenant_id, branch_id, id) as ok from public.deliveries where order_id=$1',
      [id],
    );
    expect(d.rows[0]).toEqual({ carrier: 'STORE', ok: false });

    const track = await request.get(`${env.apiUrl}/api/v1/store-delivery/track/${tracking_token}`);
    expect((await track.json()).delivery).toMatchObject({ company: 'Yango', trackingUrl: 'https://yango.com/track/e2e', status: 'EN_ROUTE' });

    const changed = await request.patch(api(''), { headers, data: { carrier: 'OTHER', otherName: 'Moto Express' } });
    expect(changed.status(), await changed.text()).toBe(200);
    expect((await changed.json()).delivery).toMatchObject({ company: 'Moto Express', driver: null });

    const done = await request.post(api('/delivered'), { headers, data: {} });
    expect(done.status(), await done.text()).toBe(201);
    expect((await done.json()).delivery.status).toBe('DELIVERED');
    const order = await db.query<{ status: string }>('select status from public.orders where id=$1', [id]);
    expect(order.rows[0].status).toBe('COMPLETED');
  } finally {
    if (orderId) {
      await db.query('delete from public.tenant_ledger_entries where order_id=$1', [orderId]);
      await db.query("delete from public.order_payments where order_id=$1 and method='QR'", [orderId]);
    }
    await db.end();
    await fixture.dispose();
  }
});
