import { expect, test } from '@playwright/test';

import { customerCookie, liveBusiness } from '../support/live-fixture';
import { origin, platformApi as api, platformLogin, withOperator } from '../support/platform-fixture';

type State = {
  auction: { id: string; status: string; outcome: string | null; currentPrice: number | null; nextMinimumBid: number; endsAt: string; serverNow: string; winnerName: string | null; orderNumber: number | null } | null;
  bids: { bidder: string; amount: number }[];
};

/**
 * R5b: an auction in a live session. Bids must beat the price by the increment; a late bid extends the
 * end; at the end the highest bidder gets a TAKEAWAY order at the winning price and must pay it in time.
 */
test('live auctions: bids, anti-sniping, winner order and payment outcome', async ({ request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const b = await liveBusiness(request, platform);
    const ops = (p: string) => api(`/ops/live${p}`);
    const s = (await (await request.post(ops('/sessions'), { headers: b.admin, data: { title: 'Remate', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' } })).json()) as { id: string };
    await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { productIds: [b.productId] } });

    const created = await request.post(ops(`/sessions/${s.id}/auctions`), {
      headers: b.admin, data: { productId: b.productId, startPrice: 50, minIncrement: 5, durationSeconds: 120, paymentMinutes: 30 },
    });
    expect(created.status(), await created.text()).toBe(201);
    const auction = (await created.json()) as { id: string; status: string };
    expect(auction.status).toBe('DRAFT');
    // Needs the live on air.
    expect((await request.post(ops(`/auctions/${auction.id}/start`), { headers: b.admin, data: {} })).status()).toBe(409);
    await request.post(ops(`/sessions/${s.id}/start`), { headers: b.admin, data: {} });
    // The auction holds one unit from the start; without units it does not start.
    const setUnits = (n: number) => db.query('update public.branch_products set available_quantity=$3 where tenant_id=$1::uuid and product_id=$2::uuid', [b.tenantId, b.productId, n]);
    const units = async () => (await db.query<{ n: number }>('select available_quantity as n from public.branch_products where tenant_id=$1::uuid and product_id=$2::uuid', [b.tenantId, b.productId])).rows[0].n;
    await setUnits(0);
    expect((await request.post(ops(`/auctions/${auction.id}/start`), { headers: b.admin, data: {} })).status()).toBe(409);
    await setUnits(2);
    expect((await request.post(ops(`/auctions/${auction.id}/start`), { headers: b.admin, data: {} })).status()).toBe(201);
    expect(await units()).toBe(1);

    const state = async () => (await (await request.get(api(`/live/sessions/${s.id}/auction`))).json()) as State;
    const bid = (cookie: string, amount: number) => request.post(api(`/live/auctions/${auction.id}/bids`), { headers: { ...origin, Cookie: cookie }, data: { amount } });
    const ana = await customerCookie(db, b.tenantId, 'Ana');
    const beto = await customerCookie(db, b.tenantId, 'Beto');

    expect((await request.post(api(`/live/auctions/${auction.id}/bids`), { headers: origin, data: { amount: 50 } })).status()).toBe(401);
    expect((await bid(ana.cookie, 45)).status()).toBe(409); // below the base price
    expect((await bid(ana.cookie, 50)).status()).toBe(201);
    expect((await bid(beto.cookie, 52)).status()).toBe(409); // below 50 + 5
    expect((await bid(beto.cookie, 55)).status()).toBe(201);
    expect(await state()).toMatchObject({ auction: { currentPrice: 55, nextMinimumBid: 60 }, bids: [{ bidder: 'Beto', amount: 55 }, { bidder: 'Ana', amount: 50 }] });

    // Anti-sniping: with 5 s left, a bid pushes the end to ~15 s from now.
    await db.query("update public.live_auctions set ends_at = clock_timestamp() + interval '5 seconds' where id=$1::uuid", [auction.id]);
    expect((await bid(ana.cookie, 60)).status()).toBe(201);
    const extended = (await state()).auction!;
    expect(Date.parse(extended.endsAt) - Date.parse(extended.serverNow)).toBeGreaterThan(10_000);

    // Time is up (server clock): closes with Ana as winner and a TAKEAWAY order at Bs 60.
    await db.query("update public.live_auctions set ends_at = clock_timestamp() - interval '1 second' where id=$1::uuid", [auction.id]);
    const closed = (await state()).auction!;
    expect(closed).toMatchObject({ status: 'CLOSED', outcome: 'PENDING_PAYMENT', winnerName: 'Ana', currentPrice: 60 });
    expect((await bid(beto.cookie, 100)).status()).toBe(409);
    const order = await db.query<{ order_origin: string; order_type: string; status: string; payment_status: string; total: string; items: number }>(
      `select o.order_origin, o.order_type, o.status, o.payment_status, o.total::text,
              (select count(*)::int from public.order_items i where i.order_id=o.id) as items
         from public.orders o where o.tenant_id=$1::uuid and o.order_number=$2`,
      [b.tenantId, closed.orderNumber],
    );
    expect(order.rows[0]).toEqual({ order_origin: 'LIVE_AUCTION', order_type: 'TAKEAWAY', status: 'PENDING', payment_status: 'PENDING', total: '60.00', items: 1 });

    // Only the winner sees the order to pay; the QR payment can be created for it.
    const mine = (await (await request.get(api(`/live/auctions/${auction.id}/me`), { headers: { Cookie: ana.cookie } })).json()) as { won: boolean; trackingToken: string; amount: number };
    expect(mine).toMatchObject({ won: true, amount: 60 });
    expect(await (await request.get(api(`/live/auctions/${auction.id}/me`), { headers: { Cookie: beto.cookie } })).json()).toEqual({ won: false });
    const qr = await request.post(api(`/payments/orders/${mine.trackingToken}/qr`), { headers: origin, data: {} });
    expect(qr.status(), await qr.text()).toBeLessThan(300);

    // Paid -> PAID.
    await db.query("update public.orders set payment_status='PAID' where tenant_id=$1::uuid and order_number=$2", [b.tenantId, closed.orderNumber]);
    expect((await state()).auction).toMatchObject({ outcome: 'PAID' });
    expect(await units()).toBe(1);

    // A second auction nobody pays in time ends UNPAID (the business decides; no automatic second offer).
    const second = (await (await request.post(ops(`/sessions/${s.id}/auctions`), { headers: b.admin, data: { productId: b.productId, startPrice: 10, minIncrement: 1, durationSeconds: 60, paymentMinutes: 5 } })).json()) as { id: string };
    await request.post(ops(`/auctions/${second.id}/start`), { headers: b.admin, data: {} });
    await request.post(api(`/live/auctions/${second.id}/bids`), { headers: { ...origin, Cookie: beto.cookie }, data: { amount: 10 } });
    await db.query("update public.live_auctions set ends_at = clock_timestamp() - interval '1 second' where id=$1::uuid", [second.id]);
    await state();
    await db.query("update public.live_auctions set payment_deadline = clock_timestamp() - interval '1 second' where id=$1::uuid", [second.id]);
    const list = (await (await request.get(ops(`/sessions/${s.id}/auctions`), { headers: b.admin })).json()) as { auctions: { id: string; outcome: string }[] };
    expect(list.auctions.find((a) => a.id === second.id)?.outcome).toBe('UNPAID');
    expect(list.auctions.find((a) => a.id === auction.id)?.outcome).toBe('PAID');
  });
});

/** Amounts and bid ids are numbers: «100» beats «95», also when one of them gains a digit. */
test('live auctions: a bid of 100 beats one of 95 and the latest bids keep their order', async ({ request }) => {
  await withOperator(async ({ email, password, db }) => {
    const b = await liveBusiness(request, await platformLogin(request, email, password));
    const ops = (p: string) => api(`/ops/live${p}`);
    const s = (await (await request.post(ops('/sessions'), { headers: b.admin, data: { title: 'Remate', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' } })).json()) as { id: string };
    await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { productIds: [b.productId] } });
    const auction = (await (await request.post(ops(`/sessions/${s.id}/auctions`), {
      headers: b.admin, data: { productId: b.productId, startPrice: 90, minIncrement: 5, durationSeconds: 120, paymentMinutes: 30 },
    })).json()) as { id: string };
    await request.post(ops(`/sessions/${s.id}/start`), { headers: b.admin, data: {} });
    expect((await request.post(ops(`/auctions/${auction.id}/start`), { headers: b.admin, data: {} })).status()).toBe(201);
    for (const [name, amount] of [['Ana', 95], ['Beto', 100]] as const) {
      const { cookie } = await customerCookie(db, b.tenantId, name);
      const r = await request.post(api(`/live/auctions/${auction.id}/bids`), { headers: { ...origin, Cookie: cookie }, data: { amount } });
      expect(r.status(), await r.text()).toBe(201);
    }
    // The ids cross from twelve to thirteen digits between both bids.
    await db.query(
      `with old as (delete from public.live_auction_bids where auction_id = $1::uuid returning *)
       insert into public.live_auction_bids (id, tenant_id, auction_id, customer_account_id, bidder_name, amount) overriding system value
       select case when amount = 95 then 999999999999 else 1000000000000 end, tenant_id, auction_id, customer_account_id, bidder_name, amount from old`,
      [auction.id],
    );
    const state = async () => (await (await request.get(api(`/live/sessions/${s.id}/auction`))).json()) as State;
    expect((await state()).bids).toMatchObject([{ bidder: 'Beto', amount: 100 }, { bidder: 'Ana', amount: 95 }]);

    await db.query("update public.live_auctions set ends_at = clock_timestamp() - interval '1 second' where id=$1::uuid", [auction.id]);
    const closed = (await state()).auction!;
    expect(closed).toMatchObject({ status: 'CLOSED', winnerName: 'Beto', currentPrice: 100 });
    const order = await db.query<{ total: string }>('select total::text from public.orders where tenant_id=$1::uuid and order_number=$2', [b.tenantId, closed.orderNumber]);
    expect(order.rows).toEqual([{ total: '100.00' }]);
  });
});

test('live auctions: the live page shows the running auction with quick bids', async ({ page, request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const b = await liveBusiness(request, platform);
    const ops = (p: string) => api(`/ops/live${p}`);
    const s = (await (await request.post(ops('/sessions'), { headers: b.admin, data: { title: 'Subasta UI', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' } })).json()) as { id: string };
    await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { productIds: [b.productId] } });
    await request.post(ops(`/sessions/${s.id}/start`), { headers: b.admin, data: {} });
    const a = (await (await request.post(ops(`/sessions/${s.id}/auctions`), { headers: b.admin, data: { productId: b.productId, startPrice: 80, minIncrement: 10, durationSeconds: 300, paymentMinutes: 30 } })).json()) as { id: string };
    await request.post(ops(`/auctions/${a.id}/start`), { headers: b.admin, data: {} });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`/live/${b.code}/CENTRAL`);
    const box = page.getByRole('region', { name: 'Subasta' });
    // T6 (design/web tQYyZ): three quick bids, «Otro» and one «Pujar» button with the chosen amount, and the time left.
    await expect(box.getByRole('button', { name: 'Pujar Bs 80' })).toBeVisible({ timeout: 20_000 });
    await expect(box.getByRole('group', { name: 'Elige tu puja' }).getByRole('button')).toHaveCount(4);
    await expect(box.getByLabel(/^Quedan \d+ segundos$/)).toBeVisible();
    // «Pujar» is red only while the store has no colour of its own, here and on the auction card of the store.
    for (const [colour, rgb] of [[null, 'rgb(214, 40, 40)'], ['#1F5F4A', 'rgb(31, 95, 74)']] as const) {
      await db.query(`insert into public.tenant_branding (tenant_id, brand_color) values ($1::uuid, $2)
        on conflict (tenant_id) do update set brand_color = excluded.brand_color`, [b.tenantId, colour]);
      await page.goto(`/menu/${b.code}/CENTRAL`);
      await expect(page.getByRole('link', { name: /Subasta.*Vestido rojo/ }).getByText('Pujar', { exact: true })).toHaveCSS('background-color', rgb, { timeout: 20_000 });
      await page.goto(`/live/${b.code}/CENTRAL`);
      await expect(box.getByRole('button', { name: 'Pujar Bs 80' })).toHaveCSS('background-color', rgb, { timeout: 20_000 });
      await box.getByRole('button', { name: 'Otro monto' }).click();
      await expect(box.getByRole('button', { name: 'Pujar', exact: true })).toHaveCSS('background-color', rgb);
      await box.getByRole('group', { name: 'Elige tu puja' }).getByRole('button', { name: 'Bs 80', exact: true }).click();
    }
    await box.getByRole('button', { name: 'Pujar Bs 80' }).click();
    // Not signed in: «Ingresar» over the live, or the link to Mis pedidos while the FastPay account is off.
    await expect(box.getByRole('button', { name: 'Ingresar' }).or(box.getByRole('link', { name: 'Mis pedidos' }))).toBeVisible();
    expect(errors).toEqual([]);
  });
});

/** T6: the buyer who pays a hold while an auction runs still sees that the order is confirmed. */
test('live holds: a hold paid during an auction shows its confirmation', async ({ page, request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const b = await liveBusiness(request, platform);
    const ops = (p: string) => api(`/ops/live${p}`);
    const s = (await (await request.post(ops('/sessions'), { headers: b.admin, data: { title: 'Apartado y subasta', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' } })).json()) as { id: string };
    await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { productIds: [b.productId], pinnedProductId: b.productId } });
    await request.post(ops(`/sessions/${s.id}/start`), { headers: b.admin, data: {} });

    await page.goto(`/live/${b.code}/CENTRAL`);
    await page.getByRole('button', { name: 'Lo quiero' }).click({ timeout: 20_000 });
    await page.getByLabel('Nombre').fill('Ana Prueba');
    await page.getByLabel('Celular').fill('70123456');
    await page.getByRole('button', { name: /^Apartar por/ }).click();
    await expect(page.getByText('Apartada para ti')).toBeVisible();

    const a = (await (await request.post(ops(`/sessions/${s.id}/auctions`), { headers: b.admin, data: { productId: b.productId, startPrice: 80, minIncrement: 10, durationSeconds: 300, paymentMinutes: 30 } })).json()) as { id: string };
    expect((await request.post(ops(`/auctions/${a.id}/start`), { headers: b.admin, data: {} })).status()).toBe(201);
    await expect(page.getByRole('region', { name: 'Subasta' })).toBeVisible({ timeout: 20_000 });
    // The hold waiting for payment stays next to the auction, and so does its confirmation.
    await expect(page.getByText('Apartada para ti')).toBeVisible();
    await db.query(
      `update public.orders o set payment_status='PAID' from public.live_hold_orders h
        where h.session_id=$1::uuid and o.tenant_id=h.tenant_id and o.id=h.order_id`,
      [s.id],
    );
    await expect(page.getByText(/Tu pedido #\d+ está confirmado/)).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole('region', { name: 'Subasta' })).toBeVisible();
  });
});

/** A signal sent before the page listens is lost: the page reads again when it connects, not 30 s later. */
test('live auctions: an auction that starts while the page connects shows at once', async ({ page, request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const b = await liveBusiness(request, platform);
    const ops = (p: string) => api(`/ops/live${p}`);
    const s = (await (await request.post(ops('/sessions'), { headers: b.admin, data: { title: 'Subasta al conectar', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' } })).json()) as { id: string };
    await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { productIds: [b.productId] } });
    await request.post(ops(`/sessions/${s.id}/start`), { headers: b.admin, data: {} });
    const a = (await (await request.post(ops(`/sessions/${s.id}/auctions`), { headers: b.admin, data: { productId: b.productId, startPrice: 80, minIncrement: 10, durationSeconds: 300, paymentMinutes: 30 } })).json()) as { id: string };

    // The auction starts after the page read its data and before it joins the channel.
    let listening = false;
    page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
      if (payload.toString().includes('phx_reply') && payload.toString().includes(s.id)) listening = true;
    }));
    const firstRead = page.waitForResponse((r) => r.url().includes(`/live/sessions/${s.id}/auction`));
    await page.route(`**/live/sessions/${s.id}/realtime`, async (route) => {
      await firstRead;
      expect((await request.post(ops(`/auctions/${a.id}/start`), { headers: b.admin, data: {} })).status()).toBe(201);
      await route.continue();
    });
    await page.goto(`/live/${b.code}/CENTRAL`);
    await expect.poll(() => listening, { message: 'the page joins the live channel', timeout: 20_000 }).toBe(true);
    await expect(page.getByRole('region', { name: 'Subasta' })).toBeVisible({ timeout: 5_000 });
  });
});
