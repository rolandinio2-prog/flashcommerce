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
    data: { code, subdomain: code.toLowerCase(), name: `Tienda ${code}`, products: ['COMMERCE'], admin: { firstName: 'Lia', lastName: 'Catálogo' } },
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
test('catalog setup: categories, product photo and logo for a new business', async ({ page, request }) => {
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

    // The name «Pollos» carries no rules: this store sells no food, so it cannot ask for rice either.
    const pollos = (await (await request.post(cfg('/categories'), { headers: admin, data: { name: 'Pollos' } })).json()) as { id: string };
    expect((await request.post(cfg('/products'), {
      headers: admin,
      data: { requestId: randomUUID(), name: 'Pollo de peluche', description: '', categoryId: pollos.id, price: '25.00', available: true, presentations: [], reason: 'Alta del catálogo' },
    })).status()).toBe(201);
    expect((await request.patch(cfg(`/categories/${pollos.id}`), { headers: admin, data: { requiresRice: true } })).status()).toBe(409);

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

    // T4: a product link opens the product; Escape closes it and the focus goes back to its name.
    await page.goto(`/tienda/${code}/CENTRAL?producto=${productId}`);
    const sheet = page.getByRole('dialog', { name: 'Blusa de lino' });
    await expect(sheet.getByRole('heading', { name: 'Blusa de lino' })).toBeVisible({ timeout: 20_000 });
    await expect(sheet.getByRole('button', { name: 'Compartir Blusa de lino' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('button', { name: 'Blusa de lino', exact: true })).toBeFocused();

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

test('store design: Admin «Diseño de la tienda» uploads a logo, fixes the color and publishes', async ({ page, context, request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const { code, token } = await newBusiness(request, platform);
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/admin?section=catalog');
    await page.getByLabel('Nueva categoría').fill('Pantalones');
    await page.getByRole('button', { name: 'Agregar', exact: true }).click();
    await expect(page.getByRole('switch', { name: 'Pantalones visible en la tienda' })).toBeChecked({ timeout: 20_000 });

    await page.getByRole('button', { name: 'Diseño de la tienda', exact: true }).click();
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

/** Fogón (design/modelos/PLAN.md): a restaurant picks the model, fills it in and only publishing changes its store. */
test('store models: a restaurant chooses Fogón and buyers order from its dishes', async ({ page, context, request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const { code, admin, token } = await newBusiness(request, platform);
    const clothes = await newBusiness(request, platform);
    for (const [tenant, category] of [[code, 'COMIDA'], [clothes.code, 'ROPA']]) await db.query('update public.tenants set business_category=$2 where code=$1', [tenant, category]);
    const cfg = (path: string) => api(`/ops/branch-configuration${path}`);
    const store = async () => ((await (await request.get(api(`/catalog?tenant=${code}&branch=CENTRAL`))).json()) as { tenant: Record<string, unknown> }).tenant;
    const upload = async (headers: Record<string, string>, rgb: [number, number, number]) =>
      (await (await request.post(cfg('/images'), { headers: { ...headers, 'Content-Type': 'image/png' }, data: png(rgb) })).json()) as { id: string; url: string };
    const dish = async (headers: Record<string, string>, name: string) => {
      const category = (await (await request.post(cfg('/categories'), { headers, data: { name: `Carta ${name}` } })).json()) as { id: string };
      const r = await request.post(cfg('/products'), { headers, data: { requestId: randomUUID(), name, description: 'Con yuca y ensalada.', categoryId: category.id, price: '62.00', available: true, presentations: [], reason: 'Alta del catálogo' } });
      expect(r.status(), await r.text()).toBe(201);
      const { id } = (await r.json()) as { id: string };
      const photo = await upload(headers, [120, 40, 20]);
      expect((await request.patch(cfg(`/products/${id}/image`), { headers, data: { imageId: photo.id } })).status()).toBe(200);
      return id;
    };
    const punta = await dish(admin, 'Punta de S');
    const foreignDish = await dish(clothes.admin, 'Blusa');
    const foreignPhoto = await upload(clothes.admin, [1, 2, 3]);

    // The server says who can use it, and never takes a photo or a product of another business.
    const design = async (headers: Record<string, string>) => (await (await request.get(cfg('/store-design'), { headers })).json()) as { models: string[] };
    expect((await design(admin)).models).toContain('FOGON');
    expect((await design(clothes.admin)).models).not.toContain('FOGON');
    const draft = (headers: Record<string, string>, data: unknown) => request.patch(cfg('/store-design/draft'), { headers, data });
    expect((await draft(clothes.admin, { storeLayout: 'FOGON' })).status()).toBe(400);
    expect((await request.patch(cfg('/branding/store-layout'), { headers: clothes.admin, data: { storeLayout: 'FOGON' } })).status()).toBe(400);
    expect((await draft(admin, { houseDishes: [{ productId: foreignDish }] })).status()).toBe(404);
    expect((await draft(admin, { houseDishes: [{ productId: punta, fireImageId: foreignPhoto.id }] })).status()).toBe(404);
    expect((await draft(admin, { storyImageId: foreignPhoto.id })).status()).toBe(404);

    // The owner chooses it in «Diseño de la tienda»: a dish with a photo is already there.
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/admin?section=store');
    await page.getByRole('button', { name: 'Cambiar modelo' }).click({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'Elige el modelo de tu tienda' })).toBeFocused();
    await expect(page.getByRole('radio', { name: /^Tarjetas/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Ver con mi tienda' }).click();
    await expect(page.getByText('Te faltan fotos de tus platos en el fuego')).toBeVisible();
    await page.getByRole('button', { name: 'Usar Fogón' }).click();
    await expect(page.getByText('Elegiste Fogón')).toBeVisible();
    await page.getByLabel('Subir foto de Punta de S en el fuego').setInputFiles({ name: 'fuego.png', mimeType: 'image/png', buffer: png([200, 80, 10]) });
    await expect(page.getByRole('img', { name: 'Punta de S en el fuego' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('region', { name: 'Título de la portada' }).getByLabel('Título', { exact: true }).fill('Carne');
    await page.getByLabel('Título de la historia').fill('Tres generaciones');
    await page.getByLabel('Tu historia', { exact: true }).fill('El abuelo prendía la parrilla.');
    await page.getByLabel('Tu historia', { exact: true }).blur();
    await expect(page.getByText(/platos de la casa/).first()).toBeVisible();

    // Nothing changes for buyers until it is published, and no sample photo ever reaches the store.
    expect(await store()).toMatchObject({ storeLayout: 'VITRINA', houseDishes: [], story: null });
    // One press publishes even when it is what takes the owner out of the field.
    await page.getByRole('region', { name: 'Título de la portada' }).getByLabel('Título', { exact: true }).fill('Carne a la brasa');
    await page.getByRole('button', { name: 'Publicar cambios' }).click();
    await expect(page.getByText('Listo, tu tienda ya muestra los cambios.')).toBeVisible({ timeout: 15_000 });
    const published = await store();
    expect(published).toMatchObject({ storeLayout: 'FOGON', coverTitle: 'Carne a la brasa', houseDishes: [{ productId: punta }], story: { title: 'Tres generaciones', text: 'El abuelo prendía la parrilla.', imageUrl: null } });
    expect(JSON.stringify(published)).not.toContain('/models/fogon');

    // The buyer adds the dish from its photos, on a computer and on a phone.
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/menu/${code}/CENTRAL`);
      await expect(page.getByRole('heading', { level: 1, name: 'Carne a la brasa' })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('heading', { name: 'Del fuego a tu plato' })).toBeVisible();
      const top = async (selector: string) => (await page.locator(selector).first().boundingBox())!.y;
      expect(await top('nav[aria-label="Categorías"]')).toBeLessThan(await top('[id^="menu-category-"]'));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    }
    const dishes = page.getByRole('region', { name: 'Del fuego a tu plato' });
    const add = dishes.getByRole('button', { name: 'Agregar al pedido: Punta de S' });
    await add.click();
    await expect(dishes.getByRole('group', { name: 'Cantidad de Punta de S' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /^Ver mi pedido\s*, 1 producto/ })).toContainText('Bs 62');

    // «Reservar una mesa» and the icon of «Mis pedidos» use FastPay's red only while the store has no colour of its own.
    // So does the window it opens: «Ingresar», or «Continuar» where the FastPay account is off.
    await db.query(`update public.branch_service_settings s set states = s.states || '{"DINE_IN":"ENABLED","RESERVATIONS":"ENABLED"}'::jsonb
      from public.tenants t where t.id = s.tenant_id and t.code = $1`, [code]);
    const reserve = page.getByRole('button', { name: 'Reservar una mesa' });
    for (const [colour, rgb] of [[null, 'rgb(214, 40, 40)'], ['#1F5F4A', 'rgb(31, 95, 74)']] as const) {
      await db.query('update public.tenant_branding b set brand_color = $2 from public.tenants t where t.id = b.tenant_id and t.code = $1', [code, colour]);
      await page.goto(`/menu/${code}/CENTRAL`);
      await expect(reserve).toHaveCSS('background-color', rgb, { timeout: 20_000 });
      await expect(page.getByRole('button', { name: /^Mis pedidos.+/ }).locator('svg').first()).toHaveCSS('color', rgb);
      await page.getByRole('button', { name: /^Mis pedidos.+/ }).click();
      const orders = page.getByRole('dialog', { name: 'Mis pedidos' });
      const action = orders.getByRole('button', { name: /^(Ingresar|Continuar)$/ });
      await expect(action).toBeVisible();
      if (await action.isDisabled()) await orders.locator('input[type="tel"]').fill('70012345');
      await expect(action).toHaveCSS('background-color', rgb);
      await orders.getByRole('button', { name: 'Cerrar Mis pedidos' }).click();
      await page.getByRole('button', { name: /^Ver mi pedido\s*, 1 producto/ }).click();
      const cart = page.getByRole('dialog', { name: 'Tu pedido' });
      await page.mouse.move(0, 0); // away from the button: the pointer darkens it
      await expect(cart.getByRole('button', { name: /^Continuar/ })).toHaveCSS('background-color', rgb);
      await cart.getByRole('button', { name: 'Cerrar carrito' }).click();
    }
    await reserve.click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Reservar ahora' })).toHaveCSS('background-color', 'rgb(31, 95, 74)');
    expect(errors).toEqual([]);
  });
});

/** Escaparate (design/modelos/PLAN.md): what the owner writes reaches the store only when it is published. */
test('store models: Escaparate keeps its line, phrases and first tab in the draft until it is published', async ({ request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const { code, admin } = await newBusiness(request, platform);
    const other = await newBusiness(request, platform);
    await db.query("update public.tenants set business_category='ROPA' where code=$1", [code]);
    const cfg = (path: string) => api(`/ops/branch-configuration${path}`);
    const store = async () => ((await (await request.get(api(`/catalog?tenant=${code}&branch=CENTRAL`))).json()) as { tenant: Record<string, unknown> }).tenant;
    const category = async (headers: Record<string, string>, name: string) =>
      ((await (await request.post(cfg('/categories'), { headers, data: { name } })).json()) as { id: string }).id;
    const draft = (data: unknown) => request.patch(cfg('/store-design/draft'), { headers: admin, data });
    const lips = await category(admin, 'Labios');
    const foreign = await category(other.admin, 'Ajena');

    // Another business's category is not found, with or without valid fields next to it.
    expect((await draft({ noticeText: 'Hola', noticeCategoryId: foreign })).status()).toBe(404);
    expect((await draft({ phrases: ['a', 'b', 'c', 'd', 'e'] })).status()).toBe(400);

    const saved = await draft({ storeLayout: 'ESCAPARATE', noticeText: 'Llegó lo nuevo', noticeLink: 'Ver labios', noticeCategoryId: lips, phrases: ['Hecho en Santa Cruz', ' ', 'Envíos a todo el país'], showcaseTitle: 'Lo de hoy' });
    expect(saved.status(), await saved.text()).toBe(200);
    const view = (await saved.json()) as { models: string[]; draft: Record<string, unknown>; showcaseWords: Record<string, unknown> };
    expect(view.models).toContain('ESCAPARATE');
    expect(view.draft).toMatchObject({ noticeCategoryId: lips, phrases: ['Hecho en Santa Cruz', 'Envíos a todo el país'] });
    expect(view.showcaseWords).toMatchObject({ size: 'Talla', title: 'Nuestra vitrina' });
    expect(await store()).toMatchObject({ storeLayout: 'VITRINA', showcase: null });

    expect((await request.post(cfg('/store-design/publish'), { headers: admin, data: {} })).status()).toBe(201);
    expect(await store()).toMatchObject({
      storeLayout: 'ESCAPARATE',
      collection: null,
      showcase: { title: 'Lo de hoy', picksTab: 'Nuevo', videosTitle: 'Míralo en uso', picks: [], phrases: ['Hecho en Santa Cruz', 'Envíos a todo el país'], notice: { text: 'Llegó lo nuevo', link: 'Ver labios', categoryId: lips } },
    });

    // The same phrases again are not a change, and an empty line takes its link away from the store.
    expect(((await (await draft({ phrases: ['Hecho en Santa Cruz', 'Envíos a todo el país'] })).json()) as { changed: string[] }).changed).toEqual([]);
    expect((await draft({ noticeText: ' ' })).status()).toBe(200);
    expect((await request.post(cfg('/store-design/publish'), { headers: admin, data: {} })).status()).toBe(201);
    expect(await store()).toMatchObject({ showcase: { notice: null } });
  });
});

/** Escaparate (design/modelos/PLAN.md): one showcase, its tabs change what is in it and «+» always adds something. */
test('store models: Escaparate shows one showcase with tabs, tones and sizes on the card, videos and a phone bar', async ({ page, request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const { code, admin } = await newBusiness(request, platform);
    await db.query("update public.tenants set business_category='BELLEZA' where code=$1 and exists (select 1 from pg_constraint where conname like '%business_category%' and pg_get_constraintdef(oid) like '%BELLEZA%')", [code]);
    const cfg = (path: string) => api(`/ops/branch-configuration${path}`);
    const category = async (name: string) => ((await (await request.post(cfg('/categories'), { headers: admin, data: { name } })).json()) as { id: string }).id;
    const product = async (name: string, categoryId: string, rgb: [number, number, number] | null) => {
      const r = await request.post(cfg('/products'), { headers: admin, data: { requestId: randomUUID(), name, description: '', categoryId, price: '55.00', available: true, presentations: [], reason: 'Alta del catálogo' } });
      expect(r.status(), await r.text()).toBe(201);
      const { id } = (await r.json()) as { id: string };
      if (rgb) {
        const image = (await (await request.post(cfg('/images'), { headers: { ...admin, 'Content-Type': 'image/png' }, data: png(rgb) })).json()) as { id: string };
        expect((await request.patch(cfg(`/products/${id}/image`), { headers: admin, data: { imageId: image.id } })).status()).toBe(200);
      }
      return id;
    };
    const publish = async (data: unknown) => {
      const r = await request.patch(cfg('/store-design/draft'), { headers: admin, data });
      expect(r.status(), await r.text()).toBe(200);
      expect((await request.post(cfg('/store-design/publish'), { headers: admin, data: {} })).status()).toBe(201);
    };
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const noSideScroll = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    const showcase = page.locator('#order-catalog');
    const cards = showcase.getByRole('article');
    const tab = (name: string) => showcase.getByRole('group', { name: 'Filtrar productos' }).getByRole('button', { name, exact: true });

    // A store that just started: one category, no cover, line, phrases or videos. None of those parts is there.
    const lips = await category('Labios');
    const lipstick = await product('Labial mate', lips, [200, 30, 90]);
    await publish({ storeLayout: 'ESCAPARATE' });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`/tienda/${code}/CENTRAL`);
    await expect(cards).toHaveCount(1, { timeout: 20_000 });
    await expect(showcase.getByRole('group', { name: 'Filtrar productos' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Pausar las frases' })).toHaveCount(0);
    const bar = page.getByRole('navigation', { name: 'Accesos de la tienda' });
    await expect(bar.getByRole('button')).toHaveText(['Tienda', 'Mis pedidos', 'Mi pedido']);
    await noSideScroll();

    // Six tones in two sizes; the first tone has nothing left.
    const sheet = (await (await request.get(cfg(`/products/${lipstick}/sheet`), { headers: admin })).json()) as Sheet;
    const tones = [['Rosa', '#B5175E'], ['Vino', '#7B1F3F'], ['Coral', '#E2574C'], ['Nude', '#C98B7B'], ['Ciruela', '#4A1526'], ['Fucsia', '#D6277F']];
    const cells = tones.flatMap(([color], i) => ['Chico', 'Grande'].map((size) => ({ color, size, stock: i === 0 ? 0 : size === 'Grande' ? 1 : 3, price: size === 'Grande' ? '70.00' : null })));
    const saved = await request.patch(cfg(`/products/${lipstick}/sheet`), { headers: admin, data: { revision: sheet.revision, reason: 'Llegó mercadería', variants: { revision: sheet.variants.revision, colors: tones.map(([name, hex]) => ({ name, hex })), sizes: ['Chico', 'Grande'], cells } } });
    expect(saved.status(), await saved.text()).toBe(200);
    const hair = await category('Cabello');
    const shampoo = await product('Shampoo sólido de romero y menta', hair, [60, 120, 90]);
    const oil = await product('Aceite de cusi', hair, null);
    for (let i = 1; i <= 12; i++) await product(`Crema ${i}`, hair, [120, 90 + i * 8, 180]);
    await publish({ picks: [lipstick, oil], noticeText: 'Llegó la línea de cusi para el cabello', noticeLink: 'Ver la línea', noticeCategoryId: hair, phrases: ['Hecho en Santa Cruz', 'Cusi, copaibo y cacao'] });
    const video = { title: null, durationSeconds: 12, playback: { kind: 'file', src: '/api/v1/none.mp4', posterUrl: null }, product: { imageUrl: null, price: 55, currency: 'BOB', available: true } };
    await page.route('**/api/v1/catalog/videos?*', (route) => route.fulfill({ json: { videos: [{ ...video, id: randomUUID(), product: { ...video.product, id: shampoo, name: 'Shampoo sólido de romero y menta' } }, { ...video, id: randomUUID(), product: { ...video.product, id: lipstick, name: 'Labial mate' } }] } }));

    for (const width of [1440, 1280, 1024, 900, 390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/tienda/${code}/CENTRAL`);
      await expect(cards).toHaveCount(2, { timeout: 20_000 });
      await expect(page.locator('#escaparate-videos').getByRole('article')).toHaveCount(2);
      await noSideScroll();
      await showcase.getByRole('button', { name: 'Ver todo' }).click();
      await expect(tab('Todo')).toHaveAttribute('aria-pressed', 'true');
      await noSideScroll();
    }

    // «Ver todo» opens the same showcase in groups of 12, and «Ver menos» goes back to where it started.
    await expect(cards).toHaveCount(12);
    await showcase.getByRole('button', { name: 'Ver más productos' }).click();
    await expect(cards).toHaveCount(15);
    await expect(cards.nth(12).getByRole('heading').getByRole('button')).toBeFocused();
    await showcase.getByRole('button', { name: 'Ver menos' }).click();
    await expect(tab('Nuevo').or(tab('Destacados'))).toHaveAttribute('aria-pressed', 'true');
    await expect(tab('Todo')).toHaveCount(0);

    // The line at the top opens its category.
    await page.getByRole('button', { name: 'Ver la línea' }).click();
    await expect(tab('Cabello')).toHaveAttribute('aria-pressed', 'true');
    await expect(cards).toHaveCount(12);
    await expect(showcase.getByRole('button', { name: 'Ver los 14' })).toBeAttached();

    // The first tone with stock comes chosen, so «+» adds at once.
    await tab('Labios').click();
    const card = cards.filter({ hasText: 'Labial mate' });
    await expect(card.getByRole('radio', { name: 'Vino' })).toBeChecked();
    await expect(card.getByRole('radio', { name: 'Rosa, agotado' })).toBeDisabled();
    await expect(card.getByRole('button', { name: 'Ver 2 colores más de Labial mate' })).toBeVisible();
    await card.getByRole('button', { name: 'Agregar al pedido: Labial mate, Vino, Chico' }).click();
    await expect(card.getByRole('group', { name: 'Cantidad de Labial mate' })).toContainText('1', { timeout: 15_000 });
    await expect(bar.getByRole('button', { name: 'Ver mi pedido, 1 producto, Bs 55' })).toBeVisible();

    // The last one of a size: its own price, and the limit is told.
    await card.getByRole('radio', { name: 'Grande' }).check();
    await expect(card.getByText('Bs 70')).toBeVisible();
    await expect(card.getByText('Tienes 1 de otra opción')).toBeVisible();
    await card.getByRole('button', { name: /^Agregar al pedido: Labial mate/ }).click();
    await expect(card.getByText('Ya tienes el único que queda')).toBeVisible({ timeout: 15_000 });
    await card.getByRole('button', { name: 'Quitar Labial mate de tu pedido' }).click();
    await expect(card.getByRole('button', { name: /^Agregar al pedido: Labial mate/ })).toBeVisible({ timeout: 15_000 });

    // Someone else buys the last one: the card says it and keeps the choice instead of adding another.
    await db.query("update public.branch_products bp set available_quantity=0 from public.products p where p.id=bp.product_id and p.presentation_parent_id=$1::uuid and p.variant_color='Vino' and p.variant_size='Grande'", [lipstick]);
    await card.getByRole('button', { name: 'Agregar al pedido: Labial mate, Vino, Grande' }).click();
    await expect(card.getByRole('alert')).toHaveText('Se agotó Vino, Grande. Elige otra opción.', { timeout: 15_000 });
    await expect(card.getByText('Agotado', { exact: true })).toBeVisible();

    // Without connection «+» tries again, and adds one, not two.
    await tab('Cabello').click();
    const soap = cards.filter({ hasText: 'Aceite de cusi' });
    await page.route('**/api/v1/carts/**', (route) => route.abort());
    await soap.getByRole('button', { name: /^Agregar al pedido/ }).click();
    await expect(soap.getByRole('alert')).toHaveText('No se agregó. Toca + para reintentar.', { timeout: 15_000 });
    await page.unroute('**/api/v1/carts/**');
    await soap.getByRole('button', { name: /^Reintentar/ }).click();
    await expect(soap.getByRole('group', { name: /^Cantidad de/ })).toContainText('1', { timeout: 15_000 });
    await expect(bar.getByRole('button', { name: 'Ver mi pedido, 2 productos, Bs 110' })).toBeVisible();

    // A video plays in its place; a product with options opens its sheet; the phrases can be paused.
    const videos = page.locator('#escaparate-videos');
    await bar.getByRole('button', { name: 'Videos' }).click();
    await expect(videos).toBeFocused();
    await videos.getByRole('button', { name: 'Ver el video de Labial mate' }).click();
    await expect(videos.locator('video')).toHaveCount(1);
    await videos.getByRole('button', { name: 'Elegir Labial mate' }).click();
    await expect(page.getByRole('dialog', { name: 'Labial mate' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Pausar las frases' }).click();
    await expect(page.getByRole('button', { name: 'Mover las frases' })).toBeVisible();
    await page.goto(`/tienda/${code}/CENTRAL?producto=${oil}`);
    await expect(page.getByRole('dialog', { name: 'Aceite de cusi' })).toBeVisible({ timeout: 20_000 });
    expect(errors).toEqual([]);
  });
});

/** Escaparate for the owner (design/modelos/PLAN.md): sees it with the store's data, chooses it, fills it and publishes. */
test('store models: the owner previews Escaparate, fills its cards and publishes it', async ({ page, context, request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const { code, admin, token } = await newBusiness(request, platform);
    await db.query("update public.tenants set business_category='ROPA' where code=$1", [code]);
    const cfg = (path: string) => api(`/ops/branch-configuration${path}`);
    const store = async () => ((await (await request.get(api(`/catalog?tenant=${code}&branch=CENTRAL`))).json()) as { tenant: Record<string, unknown> }).tenant;
    const ids: string[] = [];
    for (const [i, name] of ['Labios', 'Cabello'].entries()) {
      const { id: categoryId } = (await (await request.post(cfg('/categories'), { headers: admin, data: { name } })).json()) as { id: string };
      const r = await request.post(cfg('/products'), { headers: admin, data: { requestId: randomUUID(), name: `Producto de ${name}`, description: '', categoryId, price: '55.00', available: true, presentations: [], reason: 'Alta del catálogo' } });
      expect(r.status(), await r.text()).toBe(201);
      const { id } = (await r.json()) as { id: string };
      ids.push(id, categoryId);
      if (i) continue;
      const image = (await (await request.post(cfg('/images'), { headers: { ...admin, 'Content-Type': 'image/png' }, data: png([200, 30, 90]) })).json()) as { id: string };
      expect((await request.patch(cfg(`/products/${id}/image`), { headers: admin, data: { imageId: image.id } })).status()).toBe(200);
    }
    const [lipstick, , shampoo, hair] = ids;
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const noSideScroll = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

    await page.goto('/admin?section=store');
    await page.getByRole('button', { name: 'Cambiar modelo' }).click({ timeout: 20_000 });
    await page.getByRole('radio', { name: /^Escaparate/ }).check();
    await page.getByRole('button', { name: 'Ver con mi tienda' }).click();
    await expect(page.getByRole('heading', { name: 'Modelo Escaparate' })).toBeFocused();
    await page.getByRole('button', { name: 'Morado' }).click();
    await expect(page.getByRole('button', { name: 'Morado' })).toHaveAttribute('aria-pressed', 'true');
    for (const width of [1440, 390, 360]) { await page.setViewportSize({ width, height: 900 }); await noSideScroll(); }
    await page.getByRole('button', { name: 'Celular' }).click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Usar Escaparate' }).click();
    await expect(page.getByText('Elegiste Escaparate')).toBeVisible();

    // The product with a photo is already there; the line, a second product and two phrases are written here.
    const card = (name: string) => page.getByRole('region', { name, exact: true });
    await expect(card('Vitrina').getByRole('listitem')).toHaveText([/Producto de Labios/]);
    await card('Vitrina').getByLabel('Agregar otro producto').selectOption(shampoo);
    await expect(card('Vitrina').getByRole('listitem')).toHaveCount(2);
    const write = async (field: ReturnType<typeof page.getByLabel>, value: string) => {
      const saved = page.waitForResponse((r) => r.url().includes('/store-design/draft') && r.request().method() === 'PATCH');
      await field.fill(value);
      await field.blur();
      expect((await saved).status()).toBe(200);
    };
    const notice = card('Franja de aviso');
    await write(notice.getByLabel('Texto', { exact: true }), 'Llegó la línea para el cabello');
    await expect(notice.getByLabel('A dónde lleva')).toHaveCount(0);
    await write(notice.getByLabel('Texto del enlace'), 'Ver la línea');
    await notice.getByLabel('A dónde lleva').selectOption(hair);
    await expect(notice.getByLabel('A dónde lleva')).toHaveValue(hair);
    const phrases = card('Cinta de frases');
    await write(phrases.getByLabel('Frase 1'), 'Hecho en Santa Cruz');
    await phrases.getByRole('button', { name: 'Agregar otra frase' }).click();
    await write(phrases.getByLabel('Frase 2'), 'Cusi y cacao');
    await write(card('Videos de tus productos').getByLabel('Título de los videos'), 'Así se usa');
    await expect(card('Videos de tus productos').getByRole('link', { name: 'Ir a Videos' })).toHaveAttribute('href', '/ops?tab=VIDEOS');
    for (const width of [1440, 1024, 390, 360]) { await page.setViewportSize({ width, height: 900 }); await noSideScroll(); }
    await page.setViewportSize({ width: 1440, height: 900 });

    expect(await store()).toMatchObject({ storeLayout: 'VITRINA', showcase: null });
    await page.getByRole('button', { name: 'Publicar cambios' }).first().click();
    await expect(page.getByText('Listo, tu tienda ya muestra los cambios.')).toBeVisible({ timeout: 15_000 });
    const published = await store();
    expect(published).toMatchObject({ storeLayout: 'ESCAPARATE', brandColor: '#7B2D8E', showcase: {
      picks: [lipstick, shampoo], phrases: ['Hecho en Santa Cruz', 'Cusi y cacao'], videosTitle: 'Así se usa', notice: { text: 'Llegó la línea para el cabello', link: 'Ver la línea', categoryId: hair },
    } });
    expect(JSON.stringify(published)).not.toContain('/models/');

    // Emptying a phrase takes it out.
    await write(phrases.getByLabel('Frase 1'), '');
    await expect(phrases.getByLabel('Frase 1')).toHaveValue('Cusi y cacao');
    await expect(phrases.getByLabel('Frase 2')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

/** Colección (design/modelos/PLAN.md): colour and size are chosen on the card, and only publishing changes the store. */
test('store models: a clothing store chooses Colección and buyers pick colour and size on the card', async ({ page, context, request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const { code, admin, token } = await newBusiness(request, platform);
    const other = await newBusiness(request, platform);
    await db.query("update public.tenants set business_category='ROPA' where code=$1", [code]);
    const cfg = (path: string) => api(`/ops/branch-configuration${path}`);
    const store = async () => ((await (await request.get(api(`/catalog?tenant=${code}&branch=CENTRAL`))).json()) as { tenant: Record<string, unknown> }).tenant;
    const upload = async (headers: Record<string, string>, rgb: [number, number, number]) =>
      ((await (await request.post(cfg('/images'), { headers: { ...headers, 'Content-Type': 'image/png' }, data: png(rgb) })).json()) as { id: string }).id;
    const category = async (headers: Record<string, string>, name: string) =>
      ((await (await request.post(cfg('/categories'), { headers, data: { name } })).json()) as { id: string }).id;
    const product = async (headers: Record<string, string>, name: string, categoryId: string) => {
      const r = await request.post(cfg('/products'), { headers, data: { requestId: randomUUID(), name, description: '', categoryId, price: '320.00', available: true, presentations: [], reason: 'Alta del catálogo' } });
      expect(r.status(), await r.text()).toBe(201);
      const { id } = (await r.json()) as { id: string };
      expect((await request.patch(cfg(`/products/${id}/image`), { headers, data: { imageId: await upload(headers, [40, 120, 70]) } })).status()).toBe(200);
      return id;
    };
    const dresses = await category(admin, 'Vestidos');
    const bags = await category(admin, 'Bolsos');
    const dress = await product(admin, 'Vestido midi', dresses);
    await product(admin, 'Bolso tejido', bags);
    const sheet = (await (await request.get(cfg(`/products/${dress}/sheet`), { headers: admin })).json()) as Sheet;
    const cells = ['Verde', 'Negro'].flatMap((color) => ['S', 'M', 'L'].map((size) => ({ color, size, stock: color === 'Negro' && size !== 'S' ? 0 : size === 'L' ? 1 : 2, price: null })));
    const saved = await request.patch(cfg(`/products/${dress}/sheet`), { headers: admin, data: { revision: sheet.revision, reason: 'Llegó mercadería', variants: { revision: sheet.variants.revision, colors: [{ name: 'Verde', hex: '#2F7D4F' }, { name: 'Negro', hex: '#1E1E1E' }], sizes: ['S', 'M', 'L'], cells } } });
    expect(saved.status(), await saved.text()).toBe(200);

    // Nothing of another business gets in, not even by its id.
    const foreignCategory = await category(other.admin, 'Ajena');
    const foreignProduct = await product(other.admin, 'Ajeno', foreignCategory);
    const foreignPhoto = await upload(other.admin, [1, 2, 3]);
    const draft = (data: unknown) => request.patch(cfg('/store-design/draft'), { headers: admin, data });
    for (const bad of [{ picks: [foreignProduct] }, { entries: [{ categoryId: foreignCategory }] }, { entries: [{ categoryId: dresses, imageId: foreignPhoto }] }, { pieceImageId: foreignPhoto }])
      expect((await draft(bad)).status(), JSON.stringify(bad)).toBe(404);

    // The owner chooses it: products and categories with a photo are already there.
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/admin?section=store');
    await page.getByRole('button', { name: 'Cambiar modelo' }).click({ timeout: 20_000 });
    await page.getByRole('radio', { name: /^Colección/ }).check();
    await page.getByRole('button', { name: 'Ver con mi tienda' }).click();
    await expect(page.getByText('Productos: usamos sus fotos, colores y tallas')).toBeVisible();
    await page.getByRole('button', { name: 'Usar Colección' }).click();
    await expect(page.getByText('Elegiste Colección')).toBeVisible();
    await page.getByLabel('Frase de Vestidos').fill('Livianos, para todo el día.');
    await page.getByLabel('Título de la pieza').fill('Cosido en nuestro taller');
    await page.getByLabel('Título de la pieza').blur();
    await expect(page.getByText(/título de la pieza/i).first()).toBeVisible();
    expect(await store()).toMatchObject({ storeLayout: 'VITRINA', collection: null });
    await page.getByRole('button', { name: 'Publicar cambios' }).click();
    await expect(page.getByText('Listo, tu tienda ya muestra los cambios.')).toBeVisible({ timeout: 15_000 });
    const published = await store();
    // The piece has a title but no photo, so it does not appear.
    expect(published).toMatchObject({ storeLayout: 'COLECCION', collection: { size: 'Talla', piece: null, entries: [{ categoryId: dresses, phrase: 'Livianos, para todo el día.' }, { categoryId: bags, phrase: null }] } });
    expect(JSON.stringify(published)).not.toContain('/models/');

    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/tienda/${code}/CENTRAL`);
      await expect(page.getByRole('heading', { name: 'Recién llegado' })).toBeVisible({ timeout: 20_000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    }

    // Colour, size and «Agregar», all on the card.
    const card = page.getByRole('region', { name: 'Recién llegado' }).getByRole('article').filter({ hasText: 'Vestido midi' });
    await card.getByRole('button', { name: 'Elige tu talla de Vestido midi' }).click();
    await expect(card.getByRole('radio', { name: 'S', exact: true })).toBeFocused();
    await card.getByRole('radio', { name: 'Negro' }).check();
    await expect(card.getByRole('radio', { name: 'M, agotada' })).toBeDisabled();
    await card.getByRole('radio', { name: 'Verde' }).check();
    await card.getByRole('radio', { name: 'L', exact: true }).check();
    await card.getByRole('button', { name: 'Agregar al pedido: Vestido midi, talla L' }).click();
    await expect(card.getByText('1 en tu pedido')).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText('Talla: L. Ya tienes la única que queda')).toBeVisible();
    await card.getByRole('radio', { name: 'S', exact: true }).check();
    await expect(card.getByText('Talla: S. Tienes 1 en talla L')).toBeVisible();

    // Someone else buys the last M: the card says it and the other sizes keep working.
    await card.getByRole('radio', { name: 'M', exact: true }).check();
    await db.query("update public.branch_products bp set available_quantity=0 from public.products p where p.id=bp.product_id and p.presentation_parent_id=$1::uuid and p.variant_color='Verde' and p.variant_size='M'", [dress]);
    await card.getByRole('button', { name: 'Agregar al pedido: Vestido midi, talla M' }).click();
    await expect(card.getByRole('alert')).toHaveText('Se agotó la talla M. Elige otra.', { timeout: 15_000 });
    await expect(card.getByRole('radio', { name: 'M, agotada' })).toBeDisabled();

    // Without connection it says so, and trying again adds one, not two.
    await card.getByRole('radio', { name: 'S', exact: true }).check();
    await page.route('**/api/v1/carts/**', (route) => route.abort());
    await card.getByRole('button', { name: 'Agregar al pedido: Vestido midi, talla S' }).click();
    await expect(card.getByRole('alert')).toContainText('No pudimos agregarlo', { timeout: 15_000 });
    await page.unroute('**/api/v1/carts/**');
    await card.getByRole('button', { name: 'Reintentar: Vestido midi' }).click();
    await expect(card.getByText('1 en tu pedido')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /^Ver mi pedido\s*, 2 productos/ })).toContainText('Bs 640');

    // A category with a photo filters the catalog; a product opens in its sheet, also from a link.
    await page.getByRole('button', { name: 'Ver bolsos' }).click();
    const all = page.getByRole('region', { name: 'Todas las prendas' });
    await expect(all.getByRole('article')).toHaveCount(1);
    await expect(all.getByRole('button', { name: 'Bolsos', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.goto(`/tienda/${code}/CENTRAL?producto=${dress}`);
    await expect(page.getByRole('dialog', { name: 'Vestido midi' }).getByText('Talla: elige una')).toBeVisible({ timeout: 20_000 });
    expect(errors).toEqual([]);
  });
});

/** Category bar of Colección (design/modelos/PLAN.md): photo and name, one tap filters, and every category can be reached. */
test('store models: Colección filters the catalog with a bar of categories with photos', async ({ page, request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const { code, admin } = await newBusiness(request, platform);
    await db.query("update public.tenants set business_category='ROPA' where code=$1", [code]);
    const cfg = (path: string) => api(`/ops/branch-configuration${path}`);
    const add = async (name: string, photo: [number, number, number] | null) => {
      const { id: categoryId } = (await (await request.post(cfg('/categories'), { headers: admin, data: { name } })).json()) as { id: string };
      const r = await request.post(cfg('/products'), { headers: admin, data: { requestId: randomUUID(), name: `Prenda de ${name}`, description: '', categoryId, price: '90.00', available: true, presentations: [], reason: 'Alta del catálogo' } });
      expect(r.status(), await r.text()).toBe(201);
      if (!photo) return;
      const image = (await (await request.post(cfg('/images'), { headers: { ...admin, 'Content-Type': 'image/png' }, data: png(photo) })).json()) as { id: string };
      expect((await request.patch(cfg(`/products/${((await r.json()) as { id: string }).id}/image`), { headers: admin, data: { imageId: image.id } })).status()).toBe(200);
    };
    const layout = await request.patch(cfg('/branding/store-layout'), { headers: admin, data: { storeLayout: 'COLECCION' } });
    expect(layout.status(), await layout.text()).toBe(200);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const all = page.getByRole('region', { name: 'Todas las prendas' });
    const bar = all.getByRole('group', { name: 'Filtrar por categoría' });
    const next = all.getByRole('button', { name: 'Ver más categorías' });
    const back = all.getByRole('button', { name: 'Ver categorías anteriores' });

    // With one category there is nothing to choose.
    await add('Vestidos', [47, 125, 79]);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/tienda/${code}/CENTRAL`);
    await expect(all.getByRole('article')).toHaveCount(1, { timeout: 20_000 });
    await expect(bar).toHaveCount(0);

    for (const [i, name] of ['Abrigos', 'Pantalones', 'Camisas y poleras', 'Electrodomésticos', 'Accesorios para el hogar y la cocina', 'Zapatos'].entries()) await add(name, [40 + i * 30, 90, 160 - i * 20]);
    await add('Repuestos', null);
    await page.reload();
    await expect(bar.getByRole('button')).toHaveCount(9, { timeout: 20_000 });
    await expect(bar.getByRole('button', { name: 'Todo', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(bar.getByRole('button', { name: 'Vestidos', exact: true }).locator('img')).toHaveCount(1);
    await expect(bar.getByRole('button', { name: 'Repuestos', exact: true }).locator('img')).toHaveCount(0);

    // On a computer the arrows reach the end, and the focus is not lost when one goes away.
    await bar.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect(back).toHaveCount(0);
    await next.click();
    await expect(back).toBeVisible();
    await expect(async () => { if (await next.count()) await next.click({ timeout: 1_000 }); await expect(next).toHaveCount(0, { timeout: 1_000 }); }).toPass({ timeout: 10_000 });
    const last = bar.getByRole('button', { name: 'Repuestos', exact: true });
    await expect(last).toBeInViewport({ ratio: 0.99 });
    await expect(last).toBeFocused();
    await last.press('Enter');
    await expect(all.getByRole('article')).toHaveCount(1);
    await expect(all.getByText('Prenda de Repuestos')).toBeVisible();

    // On a phone the chosen category comes whole into view and the page does not scroll sideways.
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.reload();
      const pants = bar.getByRole('button', { name: 'Pantalones', exact: true });
      await pants.click({ timeout: 20_000 });
      await expect(all.getByRole('article')).toHaveCount(1);
      await expect(pants).toBeInViewport({ ratio: 0.99 });
      await expect(next).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    }

    // A photo that does not load leaves the name.
    await page.route('**/api/v1/catalog/images/**', (route) => route.abort());
    await page.reload();
    await expect(bar.getByRole('button', { name: 'Vestidos', exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(bar.getByRole('button', { name: 'Vestidos', exact: true }).locator('img')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

/** A deleted product cannot leave the owner unable to change the house dishes; an unknown one is still refused. */
test('store models: house dishes can be changed after deleting their products', async ({ request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const { code, admin } = await newBusiness(request, platform);
    await db.query("update public.tenants set business_category='COMIDA' where code=$1", [code]);
    const cfg = (path: string) => api(`/ops/branch-configuration${path}`);
    const category = (await (await request.post(cfg('/categories'), { headers: admin, data: { name: 'Platos' } })).json()) as { id: string };
    const ids: string[] = [];
    for (const name of ['Pacumutu', 'Costilla', 'Punta de S']) {
      const r = await request.post(cfg('/products'), { headers: admin, data: { requestId: randomUUID(), name, description: '', categoryId: category.id, price: '62.00', available: true, presentations: [], reason: 'Alta del catálogo' } });
      expect(r.status(), await r.text()).toBe(201);
      ids.push(((await r.json()) as { id: string }).id);
    }
    const [first, second, kept] = ids;
    const save = (list: string[]) => request.patch(cfg('/store-design/draft'), { headers: admin, data: { houseDishes: list.map((productId) => ({ productId })) } });
    const dishes = async (r: Awaited<ReturnType<typeof save>>) => {
      expect(r.status(), await r.text()).toBe(200);
      return ((await r.json()) as { draft: { houseDishes: { productId: string }[] } }).draft.houseDishes.map((d) => d.productId);
    };
    expect(await dishes(await save([first, second]))).toEqual([first, second]);
    await db.query('delete from public.branch_products where product_id = any($1::uuid[])', [[first, second]]);
    await db.query('delete from public.products where id = any($1::uuid[])', [[first, second]]);

    expect((await save([first, randomUUID()])).status()).toBe(404);
    expect(await dishes(await save([first, second, kept]))).toEqual([kept]);
    // Once out of the list, a deleted product is as unknown as any other.
    expect((await save([kept, first])).status()).toBe(404);
  });
});

/** I1 Inventario: a product created with stock, adjusted three ways, and its movement history. */
test('inventory: initial stock, adjustments and movements', async ({ request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const { admin } = await newBusiness(request, platform);
    const cfg = (path: string) => api(`/ops/branch-configuration${path}`);
    const cat = (await (await request.post(cfg('/categories'), { headers: admin, data: { name: 'Poleras' } })).json()) as { id: string };
    const base = { description: '', categoryId: cat.id, price: '45.00', available: true, presentations: [], reason: 'Alta del catálogo' };

    expect((await request.post(cfg('/products'), { headers: admin, data: { ...base, requestId: randomUUID(), name: 'Polera mala', stock: -1 } })).status()).toBe(400);
    const created = await request.post(cfg('/products'), { headers: admin, data: { ...base, requestId: randomUUID(), name: 'Polera básica', stock: 5 } });
    expect(created.status(), await created.text()).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const free = (await (await request.post(cfg('/products'), { headers: admin, data: { ...base, requestId: randomUUID(), name: 'Polera libre' } })).json()) as { id: string };

    const list = async () => ((await (await request.get(cfg('/products'), { headers: admin })).json()) as { products: { id: string; stock: number | null }[] }).products;
    expect((await list()).find((p) => p.id === id)?.stock).toBe(5);
    expect((await list()).find((p) => p.id === free.id)?.stock).toBeNull();

    const adjust = (data: unknown) => request.post(cfg(`/products/${id}/stock`), { headers: admin, data });
    expect(await (await adjust({ kind: 'RECEIVED', quantity: 3, note: 'Llegó el proveedor' })).json()).toEqual({ stock: 8, changed: true });
    const tooMuch = await adjust({ kind: 'LOSS', quantity: 9 });
    expect(tooMuch.status()).toBe(409);
    expect(await tooMuch.text()).toContain('No puedes restar más de las 8 unidades que tienes.');
    expect(await (await adjust({ kind: 'LOSS', quantity: 1, note: 'Mancha en la tela' })).json()).toEqual({ stock: 7, changed: true });
    expect(await (await adjust({ kind: 'COUNT', quantity: 6 })).json()).toEqual({ stock: 6, changed: true });
    expect((await adjust({ kind: 'RECEIVED', quantity: 0 })).status()).toBe(400);
    expect((await request.post(cfg(`/products/${free.id}/stock`), { headers: admin, data: { kind: 'LOSS', quantity: 1 } })).status()).toBe(409);

    const history = (await (await request.get(cfg(`/products/${id}/stock-movements`), { headers: admin })).json()) as {
      stock: number; movements: { kind: string; delta: number; balance: number; note: string | null; person: string | null }[];
    };
    expect(history.stock).toBe(6);
    expect(history.movements.map((m) => [m.kind, m.delta, m.balance])).toEqual([['COUNT', -1, 6], ['LOSS', -1, 7], ['RECEIVED', 3, 8], ['INITIAL', 5, 5]]);
    expect(history.movements[2]).toMatchObject({ note: 'Llegó el proveedor', person: 'Lia C.' });

    expect(await (await adjust({ kind: 'UNTRACK' })).json()).toEqual({ stock: null, changed: true });
    expect((await list()).find((p) => p.id === id)?.stock).toBeNull();
  });
});

type Sheet = {
  revision: string; name: string; price: string; categoryId: string; available: boolean; stock: number | null;
  variants: { revision: string; colors: { name: string; hex: string | null }[]; sizes: string[]; cells: { color: string | null; size: string; stock: number; price: string | null }[] };
};

/** T8: one page per product. Everything is saved together, or nothing is. */
test('product page: one save for name, category and sizes; an old copy is refused', async ({ request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const { admin } = await newBusiness(request, platform);
    const { admin: other } = await newBusiness(request, platform);
    const cfg = (path: string) => api(`/ops/branch-configuration${path}`);
    const category = async (name: string) => ((await (await request.post(cfg('/categories'), { headers: admin, data: { name } })).json()) as { id: string }).id;
    const blusas = await category('Blusas');
    const poleras = await category('Poleras');
    const created = await request.post(cfg('/products'), {
      headers: admin,
      data: { requestId: randomUUID(), name: 'Blusa', description: '', categoryId: blusas, price: '30.00', available: true, presentations: [], reason: 'Alta del catálogo' },
    });
    const { id } = (await created.json()) as { id: string };
    const read = async () => {
      const response = await request.get(cfg(`/products/${id}/sheet`), { headers: admin });
      expect(response.status(), await response.text()).toBe(200);
      return (await response.json()) as Sheet;
    };
    const save = (data: unknown, headers = admin) => request.patch(cfg(`/products/${id}/sheet`), { headers, data });

    const first = await read();
    const sizes = { revision: first.variants.revision, colors: [], sizes: ['S', 'M'], cells: [{ color: null, size: 'S', stock: 4, price: null }, { color: null, size: 'M', stock: 2, price: '32.00' }] };
    const all = await save({ revision: first.revision, reason: 'Llegó mercadería', name: 'Blusa de lino', categoryId: poleras, variants: sizes });
    expect(all.status(), await all.text()).toBe(200);
    const second = await read();
    expect(second).toMatchObject({ name: 'Blusa de lino', categoryId: poleras });
    expect(second.variants.cells.map((c) => [c.size, c.stock])).toEqual([['S', 4], ['M', 2]]);

    // The copy read before that save no longer counts, and nothing of it stays.
    const old = await save({ revision: first.revision, reason: 'Copia vieja', name: 'Otro nombre' });
    expect(old.status()).toBe(409);
    expect((await read()).name).toBe('Blusa de lino');
    // Without a reason nothing is saved either.
    expect((await save({ revision: second.revision, reason: 'x', name: 'Otro nombre' })).status()).toBe(400);
    // One wrong part refuses the whole change.
    expect((await save({ revision: second.revision, reason: 'Precio mal escrito', name: 'Otro nombre', price: '-1' })).status()).toBe(400);
    expect((await read()).name).toBe('Blusa de lino');
    // Another store neither reads nor changes it.
    expect((await request.get(cfg(`/products/${id}/sheet`), { headers: other })).status()).toBe(404);
    expect((await save({ revision: second.revision, reason: 'Otra tienda', name: 'Ajena' }, other)).status()).toBe(404);

    // Switched off, it keeps its stock.
    expect((await save({ revision: second.revision, reason: 'Fuera de temporada', available: false })).status()).toBe(200);
    const off = await read();
    expect(off.available).toBe(false);
    expect(off.variants.cells.map((c) => c.stock)).toEqual([4, 2]);
  });
});

/** The categories go first: a product needs one, so «Nuevo producto» waits until there is a visible category. */
test('product list: «Nuevo producto» waits for the first category', async ({ page, context, request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const { token } = await newBusiness(request, platform);
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    await page.goto('/admin?section=products');
    const create = page.getByRole('button', { name: 'Nuevo producto', exact: true });
    await expect(page.getByRole('heading', { name: 'Primero crea una categoría' })).toBeVisible({ timeout: 20_000 });
    await expect(create).toBeDisabled();
    await expect(page.getByRole('group', { name: 'Productos' }).getByRole('button')).toHaveText(['Categorías y tallas', 'Productos y precios']);

    await page.getByRole('button', { name: 'Ir a Categorías y tallas' }).click();
    await page.getByLabel('Nueva categoría').fill('Bolsos');
    await page.getByRole('button', { name: 'Agregar', exact: true }).click();
    const visible = page.getByRole('switch', { name: 'Bolsos visible en la tienda' });
    await expect(visible).toBeChecked({ timeout: 20_000 });
    const products = page.getByRole('button', { name: 'Productos y precios', exact: true });
    await products.click();
    await expect(create).toBeEnabled({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'Primero crea una categoría' })).toBeHidden();
    await create.click();
    await expect(page.getByLabel('Categoría').getByRole('option', { name: 'Bolsos' })).toBeAttached({ timeout: 20_000 });

    // A hidden category does not take new products.
    await page.getByRole('button', { name: 'Categorías y tallas', exact: true }).click();
    await visible.click();
    await expect(visible).not.toBeChecked({ timeout: 20_000 });
    await products.click();
    await expect(page.getByRole('heading', { name: 'Primero crea una categoría' })).toBeVisible({ timeout: 20_000 });
    await expect(create).toBeDisabled();
  });
});

test('product page: Admin renames a product, is warned before leaving and finds it in the list', async ({ page, context, request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const { admin, token } = await newBusiness(request, platform);
    const cfg = (path: string) => api(`/ops/branch-configuration${path}`);
    const cat = (await (await request.post(cfg('/categories'), { headers: admin, data: { name: 'Bolsos' } })).json()) as { id: string };
    await request.post(cfg('/products'), { headers: admin, data: { requestId: randomUUID(), name: 'Bolso', description: '', categoryId: cat.id, price: '60.00', available: true, presentations: [], reason: 'Alta del catálogo', stock: 3 } });
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/admin?section=products');
    await page.getByRole('button', { name: 'Editar Bolso' }).click();
    await expect(page.getByRole('heading', { name: 'Bolso', level: 1 })).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/product=/);
    await page.getByLabel('Nombre', { exact: true }).fill('Bolso tejido');

    // Leaving with changes asks first; staying keeps what was written.
    await page.getByRole('button', { name: 'Productos y precios' }).first().click();
    await page.getByRole('dialog', { name: '¿Salir sin guardar?' }).getByRole('button', { name: 'Seguir editando' }).click();
    await expect(page.getByLabel('Nombre', { exact: true })).toHaveValue('Bolso tejido');

    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Escribe el motivo del cambio' })).toBeVisible();
    await page.getByLabel('Motivo del cambio').fill('Nombre más claro');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Guardamos los cambios de Bolso tejido.')).toBeVisible({ timeout: 15_000 });

    await page.goBack();
    const row = page.getByRole('row', { name: /Bolso tejido/ });
    await expect(row.getByText('3 unidades')).toBeVisible({ timeout: 15_000 });
    expect(errors).toEqual([]);
  });
});
