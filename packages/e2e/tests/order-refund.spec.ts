import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { platformApi, platformLogin, withOperator } from '../support/platform-fixture';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

const boDate = (days = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date(Date.now() + days * 86_400_000));

/**
 * LQ5: a QR-paid delivery order (one Bs 55 product plus delivery) is delivered. The business registers
 * a return of the product in Ops: the balance loses Bs 55 and gets the commission back, the customer
 * sees «En devolución» and the platform transfers Bs 55 to the customer in the cut.
 */
test('order refund: registered in Ops, taken from the balance, paid to the customer at the cut', async ({ request }) => {
  const fixture = await StaffFixture.open();
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  let orderId = '';
  try {
    const point = await fixture.deliveryZonePoint();
    test.skip(!point, 'branch has no active delivery zone');
    const { token } = await fixture.createManagerSession('REFUND');
    const headers = { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, Origin: env.baseUrl };
    const courier = (p: string) => `${env.apiUrl}/api/v1/ops/courier${p}`;
    const code = `E2E${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const client = (await (await request.post(courier('/clients'), { headers, data: { code, name: `Tienda ${code}` } })).json()) as { id: string };
    await request.put(courier('/rates'), { headers, data: { courierClientId: client.id, pricingMode: 'DISTANCE', baseFee: 0, perKmFee: 0, minFee: 6 } });
    const driverId = await fixture.createPayoutDriver();
    const res = await request.post(courier('/requests'), {
      headers,
      data: { courierClientId: client.id, recipientName: 'Carla E2E', recipientPhone: '71111111', addressText: 'Calle E2E 1', latitude: point!.latitude, longitude: point!.longitude },
    });
    expect(res.status(), await res.text()).toBe(201);
    const orderNumber = ((await res.json()) as { orderNumber: number }).orderNumber;
    const o = await db.query<{ id: string; tenant_id: string; branch_id: string; tracking_token: string }>(
      `select id::text, tenant_id::text, branch_id::text, tracking_token::text from public.orders
        where tenant_id=(select tenant_id from public.delivery_drivers where id=$1) and order_number=$2`,
      [driverId, orderNumber],
    );
    const { id, tenant_id, branch_id, tracking_token } = o.rows[0];
    orderId = id;
    // One product of Bs 55, then the QR payment (the ledger takes the sale and the commission).
    await db.query('delete from public.order_items where order_id=$1', [id]);
    const item = await db.query<{ id: string }>(
      `insert into public.order_items (tenant_id, order_id, product_id, name_snapshot, quantity, unit_price, line_total)
       select $1, $2, p.id, 'Pollo a la Parrilla E2E', 1, 55, 55 from public.products p where p.tenant_id=$1 limit 1 returning id::text`,
      [tenant_id, id],
    );
    test.skip(!item.rows[0], 'tenant has no products');
    await db.query('update public.orders set subtotal=55, discount_total=0, total=55+delivery_fee where id=$1', [id]);
    await db.query(
      `insert into public.order_payments (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, currency, external_reference, paid_at, verified_at)
       select $1,$2,$3,1,'QR','BCP_QR','PAID',total,'BOB',$4, now(), now() from public.orders where id=$3`,
      [tenant_id, branch_id, id, `E2E-LQ5-${orderNumber}`],
    );
    await fixture.completeDelivery(orderNumber, driverId);
    const commission = Number((await db.query<{ c: string }>("select coalesce(-sum(amount),0)::text as c from public.tenant_ledger_entries where order_id=$1 and kind='COMMISSION'", [id])).rows[0].c);

    const ops = (p: string) => `${env.apiUrl}/api/v1/ops/orders${p}`;
    const list = await request.get(ops('/refunds'), { headers });
    expect(list.status(), await list.text()).toBe(200);
    const row = ((await list.json()).orders as { id: string; canRefund: boolean; deadline: string }[]).find((x) => x.id === id);
    expect(row).toMatchObject({ canRefund: true, deadline: boDate(7) });

    const body = {
      items: [{ orderItemId: item.rows[0].id, quantity: 1 }],
      reason: 'Llegó en mal estado',
      account: { bank: 'Banco Mercantil Santa Cruz', accountType: 'SAVINGS', accountNumber: '4011223358', holderName: 'Carla Pérez Rojas', holderDocument: '6234519 SC' },
    };
    const created = await request.post(ops(`/${id}/refund`), { headers, data: body });
    expect(created.status(), await created.text()).toBe(201);
    expect(await created.json()).toMatchObject({ canRefund: false, refund: { amount: 55, commissionReturned: commission, status: 'PENDING' } });
    expect((await request.post(ops(`/${id}/refund`), { headers, data: body })).status()).toBe(409);

    const ledger = await db.query<{ kind: string; amount: string }>(
      "select kind, amount::text from public.tenant_ledger_entries where order_id=$1 and kind like 'REFUND%' order by kind",
      [id],
    );
    expect(ledger.rows).toEqual([
      { kind: 'REFUND', amount: '-55.00' },
      ...(commission > 0 ? [{ kind: 'REFUND_FEE', amount: commission.toFixed(2) }] : []),
    ]);

    const tracking = await (await request.get(`${env.apiUrl}/api/v1/orders/track/${tracking_token}`)).json();
    expect(tracking.refund).toMatchObject({ amount: 55, lastDigits: '3358', paidAt: null });

    // Registered yesterday, so yesterday's cut transfers it to the customer.
    await db.query('update public.order_refunds set refund_date=$2::date where order_id=$1', [id, boDate(-1)]);
    await withOperator(async ({ email, password }) => {
      const op = await platformLogin(request, email, password);
      const cut = await request.get(platformApi(`/platform/payouts?cutDate=${boDate(-1)}`), { headers: op });
      expect(cut.status(), await cut.text()).toBe(200);
      const refund = ((await cut.json()).refunds as { orderNumber: string }[]).find((x) => x.orderNumber === String(orderNumber));
      expect(refund).toMatchObject({ customerName: 'Carla Pérez Rojas', amount: 55, state: 'READY' });
    });
  } finally {
    if (orderId) {
      await db.query('delete from public.order_refunds where order_id=$1', [orderId]); // REFUND entries cascade
      await db.query('delete from public.driver_ledger_entries where delivery_id in (select delivery_id from public.delivery_order_memberships where order_id=$1)', [orderId]);
      await db.query('delete from public.tenant_ledger_entries where order_id=$1', [orderId]);
      await db.query("delete from public.order_payments where order_id=$1 and method='QR'", [orderId]);
    }
    await db.end();
    await fixture.dispose();
  }
});
