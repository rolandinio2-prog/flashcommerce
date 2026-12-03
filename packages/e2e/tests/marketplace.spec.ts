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
  const found = (await search.json()) as { products: { tenantCode: string; name: string; price: number }[] };
  expect(found.products.some((p) => p.tenantCode === env.tenantCode && /Coca/i.test(p.name))).toBe(true);
  // LIKE wildcards are searched as text, not as patterns.
  const wildcard = (await (await request.get(api('/catalog/search?q=%25%25'))).json()) as { products: unknown[] };
  expect(wildcard.products).toEqual([]);

  // The page shows the stores and the search results.
  await page.goto('/tiendas');
  await expect(page.getByRole('heading', { name: '¿Qué quieres pedir hoy?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: mine!.name }).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('searchbox', { name: 'Buscar tiendas y productos' }).fill('Coca');
  await expect(page.getByRole('heading', { name: 'Productos' })).toBeVisible({ timeout: 20_000 });
});
