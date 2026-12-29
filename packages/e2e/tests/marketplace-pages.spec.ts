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
    // T6: a scheduled live is announced until the store goes on air.
    const announced = async () => ((await (await request.get(api('/live/marketplace'))).json()) as { upcoming: { store: { code: string } }[] }).upcoming.some((u) => u.store.code === b.code);
    const planned = await request.post(ops('/sessions'), { headers: b.admin, data: { title: `Nueva temporada ${b.code}`, videoUrl: 'https://youtu.be/dQw4w9WgXcQ' } });
    expect(planned.status(), await planned.text()).toBe(201);
    const { id: plannedId } = (await planned.json()) as { id: string };
    expect((await request.patch(ops(`/sessions/${plannedId}`), { headers: b.admin, data: { scheduledFor: new Date(Date.now() + 5 * 60_000).toISOString() } })).status()).toBe(200);
    expect(await announced()).toBe(true);
    await page.goto('/tiendas/vivos');
    await expect(page.getByRole('region', { name: 'Próximos vivos' }).getByText(`Nueva temporada ${b.code}`)).toBeVisible();

    const s = (await (await request.post(ops('/sessions'), { headers: b.admin, data: { title: `Remate ${b.code}`, videoUrl: 'https://youtu.be/dQw4w9WgXcQ' } })).json()) as { id: string };
    await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { productIds: [b.productId] } });
    const a = (await (await request.post(ops(`/sessions/${s.id}/auctions`), {
      headers: b.admin, data: { productId: b.productId, startPrice: 50, minIncrement: 5, durationSeconds: 120, paymentMinutes: 30 },
    })).json()) as { id: string };
    expect((await request.post(ops(`/sessions/${s.id}/start`), { headers: b.admin, data: {} })).status()).toBe(201);
    expect((await request.post(ops(`/auctions/${a.id}/start`), { headers: b.admin, data: {} })).status()).toBe(201);
    expect(await announced()).toBe(false);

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

/** M1 home (Xt6TO / s8VQM) and the order rows (JrvCQ) with fixed data: layout, landmarks and retry. */
test('marketplace home: one-row phone bar, landmarks, retry and aligned order rows', async ({ page }) => {
  const store = (code: string, name: string, category: string) => ({
    code, name, category, logoUrl: null, coverUrl: null, brandColor: '#7B2D8E', liveNow: false,
    branches: [{ code: 'CENTRAL', name: 'Central', open: true, liveNow: false, delivery: true, takeaway: true, cashOnDelivery: false, deliveryEta: null, deliveryFeeFrom: null, minimumOrder: null, pickupMinutes: null }],
  });
  const closed = store('CCC', 'Tienda C', 'COMIDA');
  closed.branches[0].open = false;
  const stores = [store('AAA', 'Boutique de prueba con nombre largo', 'ROPA'), store('BBB', 'Tienda B', 'COMIDA'), closed];
  let down = true;
  await page.route('**/catalog/stores', (r) => (down ? r.abort() : r.fulfill({ json: { categories: ['ROPA', 'COMIDA'], stores } })));
  await page.route('**/live/marketplace', (r) => r.fulfill({ json: { lives: [], auctions: [] } }));
  await page.route('**/orders/track/**', (r) => r.abort());

  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/tiendas');
  const retry = page.getByRole('button', { name: 'Reintentar' });
  await expect(retry).toBeVisible();
  down = false;
  await retry.click();
  await expect(page.getByRole('main').getByText('Tienda B', { exact: true })).toBeVisible();
  await expect(retry).toHaveCount(0);
  // M6: up to three stores get the wide card, which always tells the state.
  const card = (name: string) => page.getByRole('main').getByRole('listitem').filter({ hasText: name });
  await expect(card('Tienda C').getByText('Cerrado por ahora')).toBeVisible();
  await expect(card('Tienda B').getByText('Abierto')).toBeVisible();
  // With more stores, the compact phone card only tells the state when the store is closed.
  stores.push(store('DDD', 'Tienda D', 'ROPA'));
  await page.reload();
  await expect(card('Tienda D')).toBeVisible();
  await expect(card('Tienda C').getByText('Cerrado por ahora')).toBeVisible();
  await expect(card('Tienda B').getByText('Abierto')).toBeHidden();

  const rubros = page.getByRole('navigation', { name: 'Accesos' });
  await expect(rubros.getByRole('link', { name: 'Todo' })).toHaveAttribute('aria-current', 'page');
  await expect(rubros.getByRole('link', { name: 'En vivo' })).toHaveAttribute('href', '/tiendas/vivos');
  await expect(rubros.getByRole('link', { name: 'Subastas' })).toHaveAttribute('href', '/tiendas/vivos#auctions');
  // M4: «En vivo ahora» and «Subastas» are always on the home, with their links, even with nothing on air.
  await expect(page.getByRole('heading', { name: 'En vivo ahora' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Subastas', exact: true })).toBeVisible();
  // M5: stores come first; with something on air a section links to its list, otherwise it explains how it works.
  const headings = await page.getByRole('main').getByRole('heading', { level: 2 }).allTextContents();
  expect(headings.indexOf('Tiendas en FastPay')).toBeLessThan(headings.indexOf('En vivo ahora'));
  for (const [list, steps] of [['Ver todos los vivos', 'Así se compra en un vivo'], ['Ver todas las subastas', 'Así funciona una subasta']]) {
    const link = page.getByRole('link', { name: list });
    if (await link.count()) await expect(link).toHaveAttribute('href', /^\/tiendas\/vivos/);
    else await expect(page.getByRole('list', { name: steps })).toBeVisible();
  }
  const how = page.getByRole('link', { name: 'Mira cómo funciona' });
  if (await how.count()) await expect(how.first()).toHaveAttribute('href', '/tiendas/como-comprar');
  const bar = page.getByRole('banner').first();
  // With the FastPay account on, its button takes the place of «Mis pedidos» (the Pedidos tab is below).
  const account = await page.request.get('/api/v1/account/status');
  const accountsOn = account.ok() && ((await account.json()) as { phoneSignIn: boolean }).phoneSignIn;
  if (accountsOn) await expect(bar.getByRole('link', { name: 'Ingresar' })).toBeVisible();
  for (const width of [360, 375, 390]) {
    await page.setViewportSize({ width, height: 780 });
    const tops = await Promise.all(['FastPay', accountsOn ? 'Ingresar' : 'Mis pedidos', 'Crear mi tienda'].map(async (name) => (await bar.getByRole('link', { name, exact: true }).boundingBox())!.y));
    expect(Math.max(...tops) - Math.min(...tops), `bar in one row at ${width}`).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }

  await page.evaluate(() => {
    const entry = (n: string, total: number) => ({ trackingToken: `00000000-0000-4000-8000-00000000000${n}`, orderNumber: n, status: 'PENDING', paymentStatus: 'PENDING', orderType: 'TAKEAWAY', currency: 'BOB', total, createdAt: new Date().toISOString(), savedAt: new Date().toISOString() });
    localStorage.setItem('flashcommerce.orderVault:v1:AAA:CENTRAL', JSON.stringify([entry('1', 2450.5), entry('2', 8)]));
  });
  await page.goto('/tiendas/pedidos');
  const rows = page.getByRole('listitem').filter({ hasText: 'Pedido #' });
  await expect(rows).toHaveCount(2);
  for (let i = 0; i < 2; i += 1) {
    const total = (await rows.nth(i).getByText(/^Bs /).boundingBox())!;
    const button = (await rows.nth(i).getByRole('link').boundingBox())!;
    expect(Math.abs(total.x + total.width - button.x - button.width), 'the total ends where the button ends').toBeLessThan(2);
  }

  // The home never shows an order, not even to who placed it; «Pedidos» does.
  await page.goto('/tiendas');
  await expect(card('Tienda B').first()).toBeVisible();
  await expect(page.getByText(/Pedido #/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Ver seguimiento' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Pedidos', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Pedido en curso' }).getByRole('link', { name: 'Ver seguimiento' })).toBeVisible();
});

test('M5: the buyer and store presentation pages explain lives and auctions', async ({ page }) => {
  await page.goto('/tiendas/como-comprar');
  await expect(page.getByRole('heading', { level: 1, name: 'Cómo comprar en vivo y en subastas' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Comprar en un vivo' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Comprar en una subasta' })).toBeVisible();
  await expect(page.getByText('Solo paga quien gana.', { exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver vivos' })).toHaveAttribute('href', '/tiendas/vivos');

  await page.goto('/vender/en-vivo');
  await expect(page.getByRole('heading', { level: 1, name: 'Vende en vivo y con subastas' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cómo empezar' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Crear mi tienda' }).first()).toHaveAttribute('href', /\/vender/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('home on a wide screen: the chip row starts where the bar and the content start', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto('/');
  const left = (locator: ReturnType<typeof page.locator>) => locator.evaluate((e) => Math.round(e.getBoundingClientRect().left));
  const brand = await left(page.getByRole('banner').getByRole('link', { name: 'FastPay', exact: true }));
  expect(await left(page.getByRole('navigation', { name: 'Accesos' }).getByRole('link', { name: 'Todo' }))).toBe(brand);
  expect(await left(page.getByRole('heading', { name: 'Tiendas en FastPay' }))).toBe(brand);
});
