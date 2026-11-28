import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { expect, test, type APIRequestContext } from '@playwright/test';
import type pg from 'pg';

import { env } from '../support/env';
import { origin, platformApi as api, platformLogin, withOperator } from '../support/platform-fixture';
import { STAFF_SESSION_COOKIE } from '../support/staff-fixture';

/** A business with COMMERCE + LIVE, a signed-in ADMIN (password already changed) and one product. */
async function liveBusiness(request: APIRequestContext, platform: Record<string, string>) {
  const code = `E2EL${randomBytes(3).toString('hex').toUpperCase()}`;
  const created = await request.post(api('/platform/tenants'), {
    headers: platform,
    data: { code, name: `Vivo ${code}`, products: ['COMMERCE', 'LIVE'], admin: { firstName: 'Vera', lastName: 'Vivo' } },
  });
  expect(created.status(), await created.text()).toBe(201);
  const t = (await created.json()) as { id: string; initialAdmin: { userCode: string; temporaryPassword: string } };
  const login = await request.post(api('/staff/auth/login'), {
    headers: origin, data: { tenantCode: code, branchCode: 'CENTRAL', userCode: t.initialAdmin.userCode, password: t.initialAdmin.temporaryPassword },
  });
  const token = login.headers()['set-cookie']!.match(new RegExp(`${STAFF_SESSION_COOKIE}=([^;]+)`))![1];
  const admin = { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, ...origin };
  await request.post(api('/staff/auth/change-password'), { headers: admin, data: { newPassword: `Nueva-${randomBytes(8).toString('hex')}` } });
  const cat = (await (await request.post(api('/ops/branch-configuration/categories'), { headers: admin, data: { name: 'Vestidos' } })).json()) as { id: string };
  const prod = await request.post(api('/ops/branch-configuration/products'), {
    headers: admin,
    data: { requestId: randomUUID(), name: 'Vestido rojo', description: '', categoryId: cat.id, price: '90.00', available: true, presentations: [], reason: 'Alta para el vivo' },
  });
  expect(prod.status(), await prod.text()).toBe(201);
  return { code, tenantId: t.id, admin, token, productId: ((await prod.json()) as { id: string }).id };
}

/** A verified store customer (same format as the recovery session the API issues). */
async function customerCookie(db: pg.Client, tenantId: string, name: string) {
  const phone = `7${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const a = await db.query<{ id: string }>(
    "insert into public.customer_accounts (tenant_id, phone_normalized, pin_hash, full_name) values ($1::uuid,$2,'scrypt$x$y',$3) returning id::text",
    [tenantId, phone, name],
  );
  const raw = randomBytes(32).toString('base64url');
  await db.query(
    "insert into public.customer_sessions (tenant_id, customer_account_id, token_hash, expires_at) values ($1::uuid,$2::uuid,$3, now() + interval '1 hour')",
    [tenantId, a.rows[0].id, createHash('sha256').update(raw, 'utf8').digest('hex')],
  );
  return { cookie: `flash_customer_session=${raw}`, accountId: a.rows[0].id };
}

/**
 * R5a: a business runs a live session with a featured, pinned product; a verified customer comments;
 * staff hides a message and blocks the author; ending the live closes the chat.
 */
test('live selling: session, featured product, chat and moderation', async ({ request }) => {
  await withOperator(async ({ email, password, db }) => {
    const platform = await platformLogin(request, email, password);
    const b = await liveBusiness(request, platform);
    const ops = (p: string) => api(`/ops/live${p}`);

    expect((await request.post(ops('/sessions'), { headers: b.admin, data: { title: 'Mal link', videoUrl: 'https://vimeo.com/1' } })).status()).toBe(400);
    const created = await request.post(ops('/sessions'), { headers: b.admin, data: { title: 'Colección verano', videoUrl: 'https://www.youtube.com/live/dQw4w9WgXcQ' } });
    expect(created.status(), await created.text()).toBe(201);
    const s = (await created.json()) as { id: string; status: string; embedUrl: string };
    expect(s).toMatchObject({ status: 'SCHEDULED' });
    expect(s.embedUrl).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ');

    await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { productIds: [b.productId] } });
    const pinned = await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { pinnedProductId: b.productId } });
    expect(await pinned.json()).toMatchObject({ pinnedProductId: b.productId, products: [{ id: b.productId, price: 90, available: true }] });
    expect((await request.post(ops(`/sessions/${s.id}/start`), { headers: b.admin, data: {} })).status()).toBe(201);
    // A second session cannot go live at the same time.
    const other = (await (await request.post(ops('/sessions'), { headers: b.admin, data: { title: 'Otro', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' } })).json()) as { id: string };
    expect((await request.post(ops(`/sessions/${other.id}/start`), { headers: b.admin, data: {} })).status()).toBe(409);

    // Public page data.
    const current = (await (await request.get(api(`/live/current?tenant=${b.code}&branch=CENTRAL`))).json()) as {
      session: { id: string; status: string; pinnedProductId: string }; products: { name: string }[];
    };
    expect(current.session).toMatchObject({ id: s.id, status: 'LIVE', pinnedProductId: b.productId });
    expect(current.products.map((p) => p.name)).toEqual(['Vestido rojo']);

    // Chat: anonymous cannot write; a verified customer can; flood is limited.
    const chat = api(`/live/sessions/${s.id}/chat`);
    expect((await request.post(chat, { headers: origin, data: { body: 'hola' } })).status()).toBe(401);
    const ana = await customerCookie(db, b.tenantId, 'Ana Pérez');
    const sent = await request.post(chat, { headers: { ...origin, Cookie: ana.cookie }, data: { body: '¿Tienen talla M?' } });
    expect(sent.status(), await sent.text()).toBe(201);
    expect(await sent.json()).toMatchObject({ author: 'Ana', body: '¿Tienen talla M?' });
    expect((await request.post(chat, { headers: { ...origin, Cookie: ana.cookie }, data: { body: 'otra' } })).status()).toBe(409);
    const read = (await (await request.get(chat)).json()) as { messages: { id: string; body: string }[] };
    expect(read.messages.map((m) => m.body)).toEqual(['¿Tienen talla M?']);

    // Moderation: hide the message, block the author.
    const staffChat = (await (await request.get(ops(`/sessions/${s.id}/chat`), { headers: b.admin })).json()) as { messages: { id: string; customerId: string }[] };
    expect((await request.post(ops(`/sessions/${s.id}/chat/${staffChat.messages[0].id}/hide`), { headers: b.admin, data: {} })).status()).toBe(201);
    expect(((await (await request.get(chat)).json()) as { messages: unknown[] }).messages).toEqual([]);
    await request.post(ops(`/sessions/${s.id}/chat/block`), { headers: b.admin, data: { customerId: ana.accountId } });
    await new Promise((r) => setTimeout(r, 3100));
    expect((await request.post(chat, { headers: { ...origin, Cookie: ana.cookie }, data: { body: 'de nuevo' } })).status()).toBe(403);

    // Ending closes the chat.
    expect(await (await request.post(ops(`/sessions/${s.id}/end`), { headers: b.admin, data: {} })).json()).toMatchObject({ status: 'ENDED' });
    const beto = await customerCookie(db, b.tenantId, 'Beto');
    expect((await request.post(chat, { headers: { ...origin, Cookie: beto.cookie }, data: { body: 'tarde' } })).status()).toBe(409);
  });
});

test('live selling: store page shows the live and Ops shows the En vivo tab', async ({ page, context, request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const b = await liveBusiness(request, platform);
    const s = (await (await request.post(api('/ops/live/sessions'), { headers: b.admin, data: { title: 'Gran remate', videoUrl: 'https://www.youtube.com/live/dQw4w9WgXcQ' } })).json()) as { id: string };
    await request.patch(api(`/ops/live/sessions/${s.id}`), { headers: b.admin, data: { productIds: [b.productId], pinnedProductId: b.productId } });
    await request.post(api(`/ops/live/sessions/${s.id}/start`), { headers: b.admin, data: {} });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(`/live/${b.code}/CENTRAL`);
    await expect(page.getByRole('heading', { name: 'Gran remate' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('● EN VIVO')).toBeVisible();
    await expect(page.locator('iframe[src*="youtube-nocookie.com/embed/dQw4w9WgXcQ"]')).toHaveCount(1);
    await expect(page.getByText('Ahora en el vivo')).toBeVisible();

    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: b.token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    await page.goto(`/ops?tenantCode=${b.code}&branchCode=CENTRAL`);
    await page.getByRole('button', { name: 'En vivo', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Nuevo vivo' })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /Gran remate/ }).click();
    await expect(page.getByRole('button', { name: 'Terminar vivo' })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
