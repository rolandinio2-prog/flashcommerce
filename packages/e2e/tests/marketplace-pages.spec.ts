import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { liveBusiness } from '../support/live-fixture';
import { env } from '../support/env';
import { platformApi as api, platformLogin, withOperator } from '../support/platform-fixture';
import { StaffFixture } from '../support/staff-fixture';

/** M3: «Todos los vivos» drops an auction when its time is up, and a store without Live is not on air. */
test('marketplace lives and stores: running auction, its end and the Live product', async ({ page, request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const b = await liveBusiness(request, platform);
    await db.query("update public.tenants set payments_status='VERIFIED' where id=$1::uuid", [b.tenantId]);
    const ops = (p: string) => api(`/ops/live${p}`);
    const s = (await (await request.post(ops('/sessions'), { headers: b.admin, data: { title: `Remate ${b.code}`, videoUrl: 'https://youtu.be/dQw4w9WgXcQ' } })).json()) as { id: string };
    await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { productIds: [b.productId] } });
    const a = (await (await request.post(ops(`/sessions/${s.id}/auctions`), {
      headers: b.admin, data: { productId: b.productId, startPrice: 50, minIncrement: 5, durationSeconds: 120, paymentMinutes: 30 },
    })).json()) as { id: string };
    expect((await request.post(ops(`/sessions/${s.id}/start`), { headers: b.admin, data: {} })).status()).toBe(201);
    expect((await request.post(ops(`/auctions/${a.id}/start`), { headers: b.admin, data: {} })).status()).toBe(201);

    await page.goto('/tiendas/todas');
    await expect(page.getByRole('heading', { name: 'Tiendas en FastPay' })).toBeVisible();
    const more = page.getByRole('button', { name: 'Ver más tiendas' });
    const card = page.getByRole('link', { name: new RegExp(`Vivo ${b.code}`) });
    await expect(page.getByText(/^\d+ tiendas? de Santa Cruz$/)).toBeVisible();
    while (!(await card.count()) && (await more.isVisible())) await more.click();
    await expect(card).toContainText('En vivo ahora');

    await page.goto('/tiendas/vivos');
    await expect(page.getByRole('link', { name: new RegExp(`Remate ${b.code}`) })).toBeVisible();
    const auction = page.getByRole('region', { name: 'Subastas en curso' }).getByRole('link', { name: new RegExp(`Vivo ${b.code}`) });
    await expect(auction).toContainText('Pujar');

    // Reload close to the end: nobody can bid after it, and the list drops the auction by itself.
    await db.query("update public.live_auctions set ends_at = clock_timestamp() + interval '8 seconds' where id=$1::uuid", [a.id]);
    await page.reload();
    await expect(auction).toContainText('Pujar');
    await expect(auction.getByText('Pujar')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByText('termina en Terminó')).toHaveCount(0);

    // Without the Live product the store is not on air anywhere.
    await db.query("update public.tenant_products set status='INACTIVE' where tenant_id=$1::uuid and product='LIVE'", [b.tenantId]);
    const feed = (await (await request.get(api('/live/marketplace'))).json()) as Record<'lives' | 'auctions', { store: { code: string } }[]>;
    expect([...feed.lives, ...feed.auctions].map((x) => x.store.code)).not.toContain(b.code);
    const { stores } = (await (await request.get(api('/catalog/stores'))).json()) as { stores: { code: string; liveNow: boolean }[] };
    expect(stores.find((x) => x.code === b.code)?.liveNow).toBe(false);
  });
});

/** M3 «Mis pedidos»: an order that no longer exists is not a connection problem, and a damaged list hides nothing. */
test('marketplace orders: empty, missing order, damaged list and no connection', async ({ page }) => {
  const fixture = await StaffFixture.open();
  const token = await fixture.latestTrackingToken();
  await fixture.dispose();
  test.skip(!token, 'the test branch has no orders');

  await page.goto('/tiendas/pedidos');
  await expect(page.getByText('Todavía no hiciste pedidos desde este navegador')).toBeVisible();

  const key = `flashcommerce.orderVault:v1:${env.tenantCode}:${env.branchCode}`;
  const entry = (trackingToken: string, orderNumber: string) => ({ trackingToken, orderNumber, status: 'PENDING', paymentStatus: 'PENDING', orderType: 'TAKEAWAY', currency: 'BOB', total: 1.5, createdAt: new Date().toISOString(), savedAt: new Date().toISOString() });
  await page.evaluate(([k, list]) => {
    localStorage.setItem('flashcommerce.orderVault:v1:AAA:CENTRAL', '{damaged');
    localStorage.setItem(k, list);
  }, [key, JSON.stringify([entry(token!, '900001'), entry(randomUUID(), '900002')])]);
  await page.reload();
  const row = (n: string) => page.getByRole('listitem').filter({ hasText: `#${n}` });
  await expect(row('900002')).toContainText('No disponible');
  await expect(row('900002').getByRole('link')).toHaveCount(0);
  await expect(row('900001').getByRole('link', { name: /Ver pedido/ })).toBeVisible();
  await expect(page.getByText('No pudimos actualizar el estado')).toHaveCount(0);
  // The fresh total is kept for the next visit and for the store's own list.
  await expect.poll(() => page.evaluate((k) => (JSON.parse(localStorage.getItem(k)!) as { total: number }[])[0].total, key)).not.toBe(1.5);

  await page.route('**/orders/track/**', (r) => r.abort());
  await page.reload();
  await expect(page.getByText('No pudimos actualizar el estado')).toBeVisible();
  await page.unroute('**/orders/track/**');
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByText('No pudimos actualizar el estado')).toHaveCount(0);

  // The app's «Pedidos» tab reads the same list with the same names.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tiendas');
  await page.getByRole('button', { name: 'Pedidos', exact: true }).click();
  await expect(page.getByText('Pedido #900002')).toBeVisible();
  await expect(page.getByText('No disponible')).toBeVisible();
});
