import { expect, test } from '@playwright/test';

import { liveBusiness } from '../support/live-fixture';
import { env } from '../support/env';
import { platformApi as api, platformLogin, withOperator } from '../support/platform-fixture';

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

/** M7: the marketplace has no orders (each store has its own) and a store with a subdomain opens there. */
test('marketplace: stores open at their own address and orders stay in each store', async ({ page, context }) => {
  const branch = (code: string, open = true) => ({ code, name: code, open, liveNow: false, delivery: true, takeaway: true, cashOnDelivery: false, deliveryEta: null, deliveryFeeFrom: null, minimumOrder: null, pickupMinutes: null });
  const store = (code: string, subdomain: string | null, branches: unknown[]) => ({ code, name: `Tienda ${code}`, subdomain, category: 'ROPA', logoUrl: null, coverUrl: null, brandColor: null, liveNow: false, branches });
  const stores = [store('UNA', 'tienda-una', [branch('CENTRAL')]), store('DOS', 'tienda-dos', [branch('NORTE'), branch('SUR', false)]), store('SIN', null, [branch('CENTRAL')])];
  const product = (tenantCode: string) => ({ productId: 'p-1', name: `Blusa ${tenantCode}`, tenantCode, tenantName: `Tienda ${tenantCode}`, branchCode: 'CENTRAL', price: 30, priceFrom: false, currency: 'BOB', imageUrl: null, categoryName: 'Blusas' });
  // The FastPay hosts are served by the app under test: the links depend on the address of the page.
  await context.route(/^https:\/\/(app|staging)\.fastpay\.com\.bo\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/catalog/stores')) return route.fulfill({ json: { categories: ['ROPA'], stores } });
    if (url.pathname.endsWith('/live/marketplace')) return route.fulfill({ json: { lives: [], auctions: [] } });
    if (url.pathname.endsWith('/catalog/search')) return route.fulfill({ json: { query: 'blusa', stores: [], products: [product('UNA'), product('SIN')] } });
    return route.fulfill({ response: await route.fetch({ url: `${env.baseUrl}${url.pathname}${url.search}` }) });
  });
  const open = (code: string) => page.getByRole('main').getByRole('link', { name: new RegExp(`Tienda ${code}`) });

  for (const [host, suffix] of [['app', ''], ['staging', '-staging']]) {
    await page.goto(`https://${host}.fastpay.com.bo/tiendas`);
    await expect(open('UNA')).toHaveAttribute('href', `https://tienda-una${suffix}.fastpay.com.bo/`);
    await expect(open('DOS')).toHaveAttribute('href', `https://tienda-dos${suffix}.fastpay.com.bo/?branch=NORTE`);
    await expect(open('SIN')).toHaveAttribute('href', '/tienda/SIN/CENTRAL');
  }
  await page.goto('https://app.fastpay.com.bo/tiendas/buscar?q=blusa');
  await expect(page.getByRole('link', { name: /Blusa UNA/ })).toHaveAttribute('href', 'https://tienda-una.fastpay.com.bo/?branch=CENTRAL&producto=p-1');
  await expect(page.getByRole('link', { name: /Blusa SIN/ })).toHaveAttribute('href', '/tienda/SIN/CENTRAL?producto=p-1');

  // The installed app stays in FastPay's address: notices only work there.
  await page.addInitScript(() => { (window as unknown as { Capacitor: unknown }).Capacitor = { isNativePlatform: () => true }; });
  await page.goto('https://app.fastpay.com.bo/tiendas');
  await expect(open('UNA')).toHaveAttribute('href', '/tienda/UNA/CENTRAL');
  // Nor do links opened in it move to the store's address.
  await expect.poll(async () => (await context.cookies('https://app.fastpay.com.bo/menu/UNA')).map((c) => c.name)).toContain('fastpay_stay');

  await expect(page.getByText('Tus pedidos están en la tienda donde compraste.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mis pedidos' })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button')).toHaveText(['Inicio', 'Buscar', 'En vivo']);

  // The old page still answers and opens the marketplace.
  await page.goto('/tiendas/pedidos');
  await expect(page).toHaveURL(/\/tiendas$/);
});

/** Stage 5: a link to a store's own address that opens the installed app is shown in FastPay's address. */
test('installed app: links to a store subdomain open inside the app', async ({ page, context }) => {
  // Every FastPay host is served by the app under test.
  await context.route(/^https:\/\/[a-z0-9-]+\.fastpay\.com\.bo\//, async (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({ response: await route.fetch({ url: `${env.baseUrl}${url.pathname}${url.search}` }) });
  });
  await page.addInitScript(() => {
    const w = window as unknown as { Capacitor: unknown; openLink?: (url: string) => void };
    w.Capacitor = { isNativePlatform: () => true, Plugins: { App: {
      getLaunchUrl: async () => ({ url: 'https://tienda-una.fastpay.com.bo/menu/NADIE/CENTRAL?producto=1#draft=x' }),
      addListener: async (_: string, cb: (e: { url: string }) => void) => { w.openLink = (url) => cb({ url }); return { remove: async () => undefined }; },
    } } };
  });
  const tap = async (url: string) => {
    await page.waitForFunction(() => 'openLink' in window);
    await page.evaluate((u) => (window as unknown as { openLink: (url: string) => void }).openLink(u), url);
  };

  // The link that launched the app, once.
  await page.goto('https://app.fastpay.com.bo/tiendas');
  await expect(page).toHaveURL('https://app.fastpay.com.bo/menu/NADIE/CENTRAL?producto=1#draft=x');
  await page.goto('https://app.fastpay.com.bo/tiendas');
  await tap('https://otro.sitio.com/menu/NADIE');
  await tap('https://tienda-una-staging.fastpay.com.bo/menu/NADIE');
  await tap('http://tienda-una.fastpay.com.bo/menu/NADIE');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL('https://app.fastpay.com.bo/tiendas');
  // Links tapped while it is open.
  await tap('https://tienda-dos.fastpay.com.bo/videos/NADIE/CENTRAL');
  await expect(page).toHaveURL('https://app.fastpay.com.bo/videos/NADIE/CENTRAL');
  await tap('https://app.fastpay.com.bo/live/NADIE/CENTRAL');
  await expect(page).toHaveURL('https://app.fastpay.com.bo/live/NADIE/CENTRAL');
  // From a page that stayed in a store's address, a new link comes back to FastPay; the first one is not followed again.
  await page.goto('https://tienda-una.fastpay.com.bo/terminos');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL('https://tienda-una.fastpay.com.bo/terminos');
  await tap('https://tienda-una.fastpay.com.bo/menu/NADIE');
  await expect(page).toHaveURL('https://app.fastpay.com.bo/menu/NADIE');
  await context.unrouteAll({ behavior: 'ignoreErrors' }); // the last page may still be loading
});

/** M1 home (Xt6TO / s8VQM) with fixed data: layout, landmarks and retry. */
test('marketplace home: one-row phone bar, landmarks and retry', async ({ page }) => {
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
  const account = await page.request.get('/api/v1/account/status');
  const accountsOn = account.ok() && ((await account.json()) as { phoneSignIn: boolean }).phoneSignIn;
  if (accountsOn) await expect(bar.getByRole('link', { name: 'Ingresar' })).toBeVisible();
  for (const width of [360, 375, 390]) {
    await page.setViewportSize({ width, height: 780 });
    const tops = await Promise.all(['FastPay', ...(accountsOn ? ['Ingresar'] : []), 'Crear mi tienda'].map(async (name) => (await bar.getByRole('link', { name, exact: true }).boundingBox())!.y));
    expect(Math.max(...tops) - Math.min(...tops), `bar in one row at ${width}`).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }

  await page.evaluate(() => {
    const entry = (n: string, total: number) => ({ trackingToken: `00000000-0000-4000-8000-00000000000${n}`, orderNumber: n, status: 'PENDING', paymentStatus: 'PENDING', orderType: 'TAKEAWAY', currency: 'BOB', total, createdAt: new Date().toISOString(), savedAt: new Date().toISOString() });
    localStorage.setItem('flashcommerce.orderVault:v1:AAA:CENTRAL', JSON.stringify([entry('1', 2450.5), entry('2', 8)]));
  });
  // The home never shows an order, not even to who placed it.
  await page.goto('/tiendas');
  await expect(card('Tienda B').first()).toBeVisible();
  await expect(page.getByText(/Pedido #/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Ver seguimiento' })).toHaveCount(0);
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

/** The rubros of the home open the list of stores on that rubro, even with a single store in it. */
test('home rubros open the stores of that rubro', async ({ page }) => {
  const store = (code: string, name: string, category: string) => ({
    code, name, category, logoUrl: null, coverUrl: null, brandColor: null, liveNow: false,
    branches: [{ code: 'CENTRAL', name: 'Central', open: true, liveNow: false, delivery: true, takeaway: true, cashOnDelivery: false, deliveryEta: null, deliveryFeeFrom: null, minimumOrder: null, pickupMinutes: null }],
  });
  const stores = [store('AAA', 'Ropa A', 'ROPA'), store('BBB', 'Comida B', 'COMIDA'), store('CCC', 'Comida C', 'COMIDA'), store('DDD', 'Hogar D', 'HOGAR')];
  await page.route('**/catalog/stores', (r) => r.fulfill({ json: { categories: ['ROPA', 'COMIDA', 'HOGAR'], stores } }));
  await page.route('**/live/marketplace', (r) => r.fulfill({ json: { lives: [], auctions: [] } }));
  const main = page.getByRole('main');
  const filter = page.getByRole('group', { name: 'Rubro' });

  await page.goto('/tiendas');
  await expect(main.locator('a[href="/tiendas/todas?rubro=hogar"]')).toBeVisible(); // «Explora por rubro»
  await page.getByRole('navigation', { name: 'Accesos' }).getByRole('link', { name: 'Comida' }).click();
  await expect(page).toHaveURL(/\/tiendas\/todas\?rubro=comida$/);
  await expect(page.getByText('2 tiendas de Comida')).toBeVisible();
  await expect(filter.getByRole('button', { name: 'Comida' })).toHaveAttribute('aria-pressed', 'true');
  await expect(main.getByText('Comida C', { exact: true })).toBeVisible();
  await expect(main.getByText('Ropa A', { exact: true })).toHaveCount(0);

  // The choice stays in the address; «Atrás» goes back to the home.
  await filter.getByRole('button', { name: 'Ropa y moda' }).click();
  await expect(page).toHaveURL(/\?rubro=ropa$/);
  await page.reload();
  await expect(page.getByText('1 tienda de Ropa y moda')).toBeVisible();
  await filter.getByRole('button', { name: 'Todas' }).click();
  await expect(page).toHaveURL(/\/tiendas\/todas$/);
  await expect(page.getByText('4 tiendas de Santa Cruz')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('navigation', { name: 'Accesos' })).toBeVisible();

  // A rubro without stores says so, and an unknown one shows every store.
  await page.goto('/tiendas/todas?rubro=farmacia');
  await expect(page.getByText('Todavía no hay tiendas de Farmacia.')).toBeVisible();
  await page.goto('/tiendas/todas?rubro=nada');
  await expect(page.getByText('4 tiendas de Santa Cruz')).toBeVisible();
});
