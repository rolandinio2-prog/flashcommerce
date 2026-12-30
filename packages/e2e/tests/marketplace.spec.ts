import { expect, test } from '@playwright/test';

import { env } from '../support/env';

/**
 * Etapa 3: the customer app home lists every FastPay store and searches stores and products across
 * them. Read-only: it uses the test business already in the environment.
 */
test('marketplace: store directory, global search and the /tiendas page', async ({ page, request }) => {
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;

  const directory = await request.get(api('/catalog/stores'));
  expect(directory.status(), await directory.text()).toBe(200);
  const { stores, categories } = (await directory.json()) as {
    categories: string[];
    stores: { code: string; name: string; category: string; branches: { code: string; open: boolean }[] }[];
  };
  expect(categories).toContain('COMIDA');
  const mine = stores.find((s) => s.code === env.tenantCode);
  expect(mine, 'the test business is listed').toBeTruthy();
  expect(mine!.branches.map((b) => b.code)).toContain(env.branchCode);

  // Short or long terms are refused; a product name finds it in the test business.
  expect((await request.get(api('/catalog/search?q=a'))).status()).toBe(400);
  const search = await request.get(api('/catalog/search?q=Coca'));
  expect(search.status(), await search.text()).toBe(200);
  const found = (await search.json()) as { products: { tenantCode: string; name: string; price: number; priceFrom: boolean }[] };
  expect(found.products.some((p) => p.tenantCode === env.tenantCode && /Coca/i.test(p.name))).toBe(true);
  // T6: every result says whether its price is «Desde».
  expect(found.products.every((p) => p.price > 0 && typeof p.priceFrom === 'boolean')).toBe(true);
  // LIKE wildcards are searched as text, not as patterns.
  const wildcard = (await (await request.get(api('/catalog/search?q=%25%25'))).json()) as { products: unknown[] };
  expect(wildcard.products).toEqual([]);

  // M4: the store host vouches for the FastPay app, so its links open the app when installed.
  const links = await request.get(`${env.baseUrl}/.well-known/assetlinks.json`);
  expect(links.status()).toBe(200);
  expect(links.headers()['content-type']).toContain('application/json');
  const statements = (await links.json()) as { target: { package_name: string; sha256_cert_fingerprints: string[] } }[];
  expect(statements[0].target.package_name).toBe('bo.com.fastpay.app');
  expect(statements[0].target.sha256_cert_fingerprints.length).toBeGreaterThan(0);

  // M2: a rubro lists its products without a term; an unknown rubro is refused.
  const rubro = await request.get(api('/catalog/search?rubro=COMIDA'));
  expect(rubro.status(), await rubro.text()).toBe(200);
  expect(((await rubro.json()) as { category: string }).category).toBe('COMIDA');
  expect((await request.get(api('/catalog/search?rubro=AUTOS'))).status()).toBe(400);
  expect(categories).toContain('ELECTRODOMESTICOS');
  expect((await request.get(api('/catalog/search?rubro=ELECTRODOMESTICOS'))).status()).toBe(200);
  // M1: lives on air and running auctions for the home.
  const feed = await request.get(api('/live/marketplace'));
  expect(feed.status(), await feed.text()).toBe(200);
  const live = (await feed.json()) as { lives: unknown[]; auctions: unknown[]; upcoming: unknown[] };
  expect([live.lives, live.auctions, live.upcoming].every(Array.isArray)).toBe(true);

  // M1 home on a computer: hero, store carousel and the big search, which opens the M2 page.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/tiendas');
  await expect(page.getByRole('heading', { name: 'Compra en vivo en las tiendas de Santa Cruz' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tiendas en FastPay' })).toBeVisible();
  await expect(page.getByText(mine!.name, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await page.getByPlaceholder('¿Qué estás buscando hoy?').fill('Coca');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(page).toHaveURL(/\/tiendas\/buscar\?q=Coca/);
  await expect(page.getByRole('heading', { name: 'Resultados para «Coca»' })).toBeVisible();
  await expect(page.getByText(/Coca/).nth(1)).toBeVisible({ timeout: 20_000 });

  // On a phone the app keeps its bottom bar.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tiendas');
  await expect(page.getByRole('navigation', { name: 'Navegación principal' })).toBeVisible();
});
