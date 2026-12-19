import { randomBytes, randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';

import { expect, test, type APIRequestContext } from '@playwright/test';

import { env } from '../support/env';
import { origin, platformApi as api, platformLogin, withOperator } from '../support/platform-fixture';
import { STAFF_SESSION_COOKIE } from '../support/staff-fixture';

/** A real (tiny) PNG: 8x8 pixels of one colour, built without image libraries. */
function png(rgb: [number, number, number] = [220, 38, 38]): Buffer {
  const crc = (buf: Buffer) => {
    let c = ~0;
    for (const b of buf) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.from(type);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(8, 0);
  ihdr.writeUInt32BE(8, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(8).fill(rgb).flat())]);
  const raw = Buffer.concat(Array(8).fill(row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** New business with a signed-in ADMIN whose temporary password was already replaced. */
async function newBusiness(request: APIRequestContext, platform: Record<string, string>) {
  const code = `E2EC${randomBytes(3).toString('hex').toUpperCase()}`;
  const created = await request.post(api('/platform/tenants'), {
    headers: platform,
    data: { code, name: `Tienda ${code}`, products: ['COMMERCE'], admin: { firstName: 'Lia', lastName: 'Catálogo' } },
  });
  expect(created.status(), await created.text()).toBe(201);
  const t = (await created.json()) as { initialAdmin: { userCode: string; temporaryPassword: string } };
  const login = await request.post(api('/staff/auth/login'), {
    headers: origin, data: { tenantCode: code, branchCode: 'CENTRAL', userCode: t.initialAdmin.userCode, password: t.initialAdmin.temporaryPassword },
  });
  const token = login.headers()['set-cookie']!.match(new RegExp(`${STAFF_SESSION_COOKIE}=([^;]+)`))![1];
  const admin = { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, ...origin };
  await request.post(api('/staff/auth/change-password'), { headers: admin, data: { newPassword: `Nueva-${randomBytes(8).toString('hex')}` } });
  return { code, admin, token };
}

/**
 * R4c: a brand-new business creates its categories, a product with a photo and its logo,
 * and the public store catalog shows them.
 */
test('catalog setup: categories, product photo and logo for a new business', async ({ request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const { code, admin } = await newBusiness(request, platform);
    const cfg = (path: string) => api(`/ops/branch-configuration${path}`);

    // Categories: create two, reject a duplicate, rename, reorder.
    const blusas = (await (await request.post(cfg('/categories'), { headers: admin, data: { name: 'Blusas' } })).json()) as { id: string; slug: string };
    expect(blusas.slug).toBe('blusas');
    const acc = (await (await request.post(cfg('/categories'), { headers: admin, data: { name: 'Accesorios de Niño' } })).json()) as { id: string; slug: string };
    expect(acc.slug).toBe('accesorios-de-nino');
    expect((await request.post(cfg('/categories'), { headers: admin, data: { name: 'blusas' } })).status()).toBe(409);
    expect((await request.patch(cfg(`/categories/${acc.id}`), { headers: admin, data: { move: 'up' } })).status()).toBe(200);
    const cats = (await (await request.get(cfg('/categories'), { headers: admin })).json()) as { categories: { id: string }[] };
    expect(cats.categories.map((c) => c.id)).toEqual([acc.id, blusas.id]);

    // A product in the new category, through the existing product creation.
    const product = await request.post(cfg('/products'), {
      headers: admin,
      data: { requestId: randomUUID(), name: 'Blusa de lino', description: 'Talla única', categoryId: blusas.id, price: '120.00', available: true, presentations: [], reason: 'Alta del catálogo' },
    });
    expect(product.status(), await product.text()).toBe(201);
    const { id: productId } = (await product.json()) as { id: string };

    // Images: the real type is checked; SVG is refused.
    expect((await request.post(cfg('/images'), { headers: { ...admin, 'Content-Type': 'image/png' }, data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') })).status()).toBe(400);
    const up = await request.post(cfg('/images'), { headers: { ...admin, 'Content-Type': 'image/png' }, data: png() });
    expect(up.status(), await up.text()).toBe(201);
    const photo = (await up.json()) as { id: string; url: string };
    expect((await request.patch(cfg(`/products/${productId}/image`), { headers: admin, data: { imageId: photo.id } })).status()).toBe(200);
    const logo = (await (await request.post(cfg('/images'), { headers: { ...admin, 'Content-Type': 'image/png' }, data: png([37, 99, 235]) })).json()) as { id: string };
    expect(await (await request.patch(cfg('/branding/logo'), { headers: admin, data: { imageId: logo.id } })).json()).toMatchObject({ logoUrl: `/api/v1/catalog/images/${logo.id}` });

    // The public store catalog shows the category, the product with its photo and the logo.
    const catalog = (await (await request.get(api(`/catalog?tenant=${code}&branch=CENTRAL`))).json()) as {
      tenant: { logoUrl: string | null };
      categories: { name: string; products: { name: string; imageUrl: string | null }[] }[];
    };
    expect(catalog.tenant.logoUrl).toBe(`/api/v1/catalog/images/${logo.id}`);
    const shown = catalog.categories.find((c) => c.name === 'Blusas')?.products.find((p) => p.name === 'Blusa de lino');
    expect(shown?.imageUrl).toBe(photo.url);
    const image = await request.get(`${env.apiUrl}${photo.url}`);
    expect(image.status()).toBe(200);
    expect(image.headers()['content-type']).toBe('image/png');
    expect(image.headers()['cache-control']).toContain('immutable');

    // W1: the store style for computers starts as Vitrina; the admin changes it and the store gets it.
    expect((catalog.tenant as { storeLayout?: string }).storeLayout).toBe('VITRINA');
    expect(await (await request.get(cfg('/branding'), { headers: admin })).json()).toMatchObject({ storeLayout: 'VITRINA' });
    expect((await request.patch(cfg('/branding/store-layout'), { headers: admin, data: { storeLayout: 'NEON' } })).status()).toBe(400);
    expect(await (await request.patch(cfg('/branding/store-layout'), { headers: admin, data: { storeLayout: 'LIBRETA' } })).json()).toEqual({ storeLayout: 'LIBRETA' });
    const restyled = (await (await request.get(api(`/catalog?tenant=${code}&branch=CENTRAL`))).json()) as { tenant: { storeLayout: string; logoUrl: string | null } };
    expect(restyled.tenant).toMatchObject({ storeLayout: 'LIBRETA', logoUrl: `/api/v1/catalog/images/${logo.id}` });

    // V7: the cards style is accepted too.
    expect(await (await request.patch(cfg('/branding/store-layout'), { headers: admin, data: { storeLayout: 'TARJETAS' } })).json()).toEqual({ storeLayout: 'TARJETAS' });

    // Hiding a category hides it from the store.
    await request.patch(cfg(`/categories/${blusas.id}`), { headers: admin, data: { active: false } });
    const after = (await (await request.get(api(`/catalog?tenant=${code}&branch=CENTRAL`))).json()) as { categories: { name: string }[] };
    expect(after.categories.map((c) => c.name)).not.toContain('Blusas');
  });
});

/** P3: the store design is a draft until it is published; an unreadable brand color cannot be published. */
test('store design: draft, contrast check, publish and discard', async ({ request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const { code, admin } = await newBusiness(request, platform);
    const design = (p = '') => api(`/ops/branch-configuration/store-design${p}`);
    const store = async () => ((await (await request.get(api(`/catalog?tenant=${code}&branch=CENTRAL`))).json()) as { tenant: Record<string, unknown> }).tenant;

    expect(await (await request.get(design(), { headers: admin })).json()).toMatchObject({ changed: [], draft: { storeLayout: 'VITRINA', brandColor: null } });
    expect((await request.patch(design('/draft'), { headers: admin, data: { brandColor: 'rojo' } })).status()).toBe(400);
    expect((await request.patch(design('/draft'), { headers: admin, data: { theme: 'x' } })).status()).toBe(400);
    expect((await request.patch(design('/draft'), { headers: admin, data: { whatsapp: '123' } })).status()).toBe(400);

    // A light yellow does not read on white: the draft keeps it, publishing is refused and a darker shade is offered.
    const yellow = (await (await request.patch(design('/draft'), { headers: admin, data: { brandColor: '#ffd84d', welcomeMessage: '  Hola  mundo ', whatsapp: '70012345', instagram: '@tienda.bo' } })).json()) as { suggestedColor: string; changed: string[]; draft: Record<string, unknown> };
    expect(yellow.draft).toMatchObject({ brandColor: '#FFD84D', welcomeMessage: 'Hola mundo', whatsapp: '+59170012345', instagram: 'tienda.bo' });
    expect(yellow.changed.sort()).toEqual(['brandColor', 'instagram', 'welcomeMessage', 'whatsapp']);
    expect(yellow.suggestedColor).toMatch(/^#[0-9A-F]{6}$/);
    expect((await store()).brandColor).toBeNull();
    const refused = await request.post(design('/publish'), { headers: admin, data: {} });
    expect(refused.status()).toBe(400);
    expect(await refused.text()).toContain('elige un color que se lea bien');

    // The suggested shade publishes, and only then the store changes.
    await request.patch(design('/draft'), { headers: admin, data: { brandColor: yellow.suggestedColor } });
    const published = await request.post(design('/publish'), { headers: admin, data: {} });
    expect(published.status(), await published.text()).toBe(201);
    expect(await published.json()).toMatchObject({ changed: [] });
    expect(await store()).toMatchObject({ brandColor: yellow.suggestedColor, welcomeMessage: 'Hola mundo', whatsapp: '+59170012345', instagram: 'tienda.bo' });

    // A value equal to the published one leaves the draft; discard brings back what is published.
    expect(await (await request.patch(design('/draft'), { headers: admin, data: { welcomeMessage: 'Hola mundo' } })).json()).toMatchObject({ changed: [] });
    await request.patch(design('/draft'), { headers: admin, data: { storeLayout: 'LIBRETA' } });
    expect(await (await request.delete(design('/draft'), { headers: admin, data: {} })).json()).toMatchObject({ changed: [], draft: { storeLayout: 'VITRINA' } });
    expect((await request.post(design('/publish'), { headers: admin, data: {} })).status()).toBe(400);

    // T2: a promotion needs its text and end time, and the store shows it until it ends.
    await request.patch(design('/draft'), { headers: admin, data: { promoText: '2x1 en jeans' } });
    const half = await request.post(design('/publish'), { headers: admin, data: {} });
    expect(await half.text()).toContain('escribe el texto y la fecha de fin');
    const ends = new Date(Date.now() + 86_400_000).toISOString();
    await request.patch(design('/draft'), { headers: admin, data: { promoEndsAt: ends } });
    expect((await request.post(design('/publish'), { headers: admin, data: {} })).status()).toBe(201);
    expect((await store()).promotion).toMatchObject({ text: '2x1 en jeans' });
    await request.patch(design('/draft'), { headers: admin, data: { promoText: null, promoEndsAt: null } });
    expect((await request.post(design('/publish'), { headers: admin, data: {} })).status()).toBe(201);
    expect((await store()).promotion).toBeNull();
  });
});

test('store design: Admin «Tienda» uploads a logo, fixes the color and publishes', async ({ page, context, request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const { code, token } = await newBusiness(request, platform);
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/admin');
    await page.getByLabel('Nueva categoría').fill('Pantalones');
    await page.getByRole('button', { name: 'Agregar', exact: true }).click();
    await expect(page.getByText('Pantalones')).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: 'Tienda', exact: true }).click();
    await expect(page.getByText('Tu tienda está al día')).toBeVisible({ timeout: 20_000 });
    await page.getByLabel('Subir logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png([16, 185, 129]) });
    await expect(page.getByRole('img', { name: 'Logo del negocio' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Cambios sin publicar')).toBeVisible();
    await expect(page.getByLabel('Cambiar logo')).toBeAttached();

    await page.getByRole('button', { name: 'Otro', exact: true }).click();
    await page.getByLabel('Código del color').fill('#FFD84D');
    await page.getByLabel('Código del color').blur();
    await expect(page.getByText('Este color no se lee bien.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publicar cambios' })).toHaveAttribute('aria-disabled', 'true');
    await page.getByRole('button', { name: /^Usar #/ }).click();
    await expect(page.getByText(/Se lee bien en botones y precios/)).toBeVisible();

    await page.getByRole('button', { name: 'Publicar cambios' }).click();
    await expect(page.getByText('Listo, tu tienda ya muestra los cambios.')).toBeVisible();
    const tenant = ((await (await request.get(api(`/catalog?tenant=${code}&branch=CENTRAL`))).json()) as { tenant: { logoUrl: string | null; brandColor: string | null } }).tenant;
    expect(tenant.logoUrl?.startsWith('/api/v1/catalog/images/')).toBe(true);
    expect(tenant.brandColor).toMatch(/^#[0-9A-F]{6}$/);
    expect(errors).toEqual([]);
  });
});
