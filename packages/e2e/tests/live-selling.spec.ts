import { expect, test } from '@playwright/test';

import { env } from '../support/env';
import { origin, platformApi as api, platformLogin, withOperator } from '../support/platform-fixture';
import { STAFF_SESSION_COOKIE } from '../support/staff-fixture';
import { customerCookie, liveBusiness } from '../support/live-fixture';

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
    // W6: a scheduled live can be moved to another date; empty clears it.
    const when = new Date(Date.now() + 2 * 86400000).toISOString();
    const moved = await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { scheduledFor: when } });
    expect(Date.parse(((await moved.json()) as { scheduledFor: string }).scheduledFor)).toBe(Date.parse(when));
    expect((await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { scheduledFor: 'mañana' } })).status()).toBe(400);

    await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { productIds: [b.productId] } });
    const pinned = await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { pinnedProductId: b.productId } });
    expect(await pinned.json()).toMatchObject({ pinnedProductId: b.productId, products: [{ id: b.productId, price: 90, available: true }] });
    // L3: a phone follows the store and asks for this live before it starts.
    const phone = { token: `e2e-push-${b.code}`, platform: 'ANDROID' };
    const fstate = () => request.post(api('/live/follows/state'), { headers: origin, data: { tenant: b.code, ...phone, sessionId: s.id } }).then((r) => r.json());
    expect(await fstate()).toEqual({ following: false, reminding: false });
    expect(await (await request.post(api('/live/follows'), { headers: origin, data: { tenant: b.code, ...phone, follow: true, source: 'ORDER' } })).json()).toEqual({ following: true });
    expect(await (await request.post(api(`/live/sessions/${s.id}/remind`), { headers: origin, data: { ...phone, on: true } })).json()).toEqual({ reminding: true });
    expect(await fstate()).toEqual({ following: true, reminding: true });
    expect(await (await request.get(ops('/sessions'), { headers: b.admin })).json()).toMatchObject({ followers: 1 });
    expect((await request.post(api('/live/follows'), { headers: origin, data: { tenant: 'NOPE-NO-LIVE', ...phone, follow: true } })).status()).toBe(404);
    expect((await request.post(ops(`/sessions/${s.id}/start`), { headers: b.admin, data: {} })).status()).toBe(201);
    expect((await request.patch(ops(`/sessions/${s.id}`), { headers: b.admin, data: { scheduledFor: null } })).status()).toBe(409);
    // L3: starting it notifies once (first live of the day reaches followers too); no new reminders now.
    await expect.poll(async () => (await db.query('select start_notified_at is not null as n, followers_notified as f from public.live_sessions where id=$1', [s.id])).rows[0], { timeout: 10_000 }).toEqual({ n: true, f: true });
    expect((await request.post(api(`/live/sessions/${s.id}/remind`), { headers: origin, data: { ...phone, on: true } })).status()).toBe(409);
    expect(await (await request.post(api('/live/follows'), { headers: origin, data: { tenant: b.code, ...phone, follow: false } })).json()).toEqual({ following: false });
    // A second session cannot go live at the same time.
    const other = (await (await request.post(ops('/sessions'), { headers: b.admin, data: { title: 'Otro', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' } })).json()) as { id: string };
    expect((await request.post(ops(`/sessions/${other.id}/start`), { headers: b.admin, data: {} })).status()).toBe(409);

    // Public page data.
    const current = (await (await request.get(api(`/live/current?tenant=${b.code}&branch=CENTRAL`))).json()) as {
      session: { id: string; status: string; pinnedProductId: string }; products: { name: string }[];
    };
    expect(current.session).toMatchObject({ id: s.id, status: 'LIVE', pinnedProductId: b.productId });
    expect(current.products.map((p) => p.name)).toEqual(['Vestido rojo']);
    // L2: viewers are counted per tab while the page sends heartbeats.
    const watch = api(`/live/sessions/${s.id}/watch`);
    expect((await request.post(watch, { headers: origin, data: { viewer: 'x' } })).status()).toBe(400);
    expect(await (await request.post(watch, { headers: origin, data: { viewer: 'e2e-viewer-aaaaaaaaaaaa' } })).json()).toEqual({ viewers: 1 });
    expect(await (await request.post(watch, { headers: origin, data: { viewer: 'e2e-viewer-bbbbbbbbbbbb' } })).json()).toEqual({ viewers: 2 });
    const counted = (await (await request.get(api(`/live/current?tenant=${b.code}&branch=CENTRAL`))).json()) as { session: { viewers: number; thumbnailUrl: string } };
    expect(counted.session).toMatchObject({ viewers: 2, thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' });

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
    expect(await (await request.post(watch, { headers: origin, data: { viewer: 'e2e-viewer-aaaaaaaaaaaa' } })).json()).toEqual({ viewers: 0 });
    // L2: the other live is still scheduled, so the store shows it before the ended one.
    await request.post(ops(`/sessions/${other.id}/end`), { headers: b.admin, data: {} });
    const after = (await (await request.get(api(`/live/current?tenant=${b.code}&branch=CENTRAL`))).json()) as { session: { status: string; endedAt: string } };
    expect(after.session.status).toBe('ENDED');
    expect(after.session.endedAt).toBeTruthy();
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
    // Design v3 (AeA89): the store name is the heading; the live title and the tag sit beside it.
    await expect(page.locator('iframe[title="Gran remate"]')).toHaveCount(1, { timeout: 20_000 });
    await expect(page.getByText('En vivo', { exact: true })).toBeVisible();
    // L2: this tab is counted.
    await expect(page.getByText('1 persona mirando')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('iframe[src*="youtube-nocookie.com/embed/dQw4w9WgXcQ"]')).toHaveCount(1);
    // V3: while live, the pinned garment is the «Lo quiero» card.
    await expect(page.getByRole('button', { name: 'Lo quiero' })).toBeVisible({ timeout: 15_000 });

    // L4: the page listens to «live:<id>»; unpinning reaches it through realtime, well before the 10 s fallback.
    const signals: string[] = [];
    page.on('websocket', (ws) => ws.on('framereceived', (f) => String(f.payload).includes('CHANGED') && signals.push(String(f.payload))));
    await page.reload();
    await expect(page.getByRole('button', { name: 'Lo quiero' })).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2_000); // let the channel subscribe
    await request.patch(api(`/ops/live/sessions/${s.id}`), { headers: b.admin, data: { pinnedProductId: null } });
    await expect.poll(() => signals.length, { timeout: 5_000 }).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: 'Lo quiero' })).toBeHidden({ timeout: 5_000 });
    await request.patch(api(`/ops/live/sessions/${s.id}`), { headers: b.admin, data: { pinnedProductId: b.productId } });
    await expect(page.getByRole('button', { name: 'Lo quiero' })).toBeVisible({ timeout: 5_000 });

    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: b.token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    await page.goto(`/ops?tenantCode=${b.code}&branchCode=CENTRAL`);
    await page.getByRole('button', { name: 'En vivo', exact: true }).click();
    // W6 (B6x8Zp): the live one opens by itself, with its controls and a confirmation before ending.
    await expect(page.getByRole('heading', { name: 'Tus vivos' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'Gran remate' })).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Chat abierto' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('button', { name: 'Fijado' })).toBeVisible();
    await page.getByRole('button', { name: 'Terminar vivo' }).click();
    const confirm = page.getByRole('dialog', { name: '¿Terminar el vivo?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Seguir en vivo' }).click();
    await expect(confirm).toBeHidden();
    await page.getByRole('button', { name: 'Nuevo vivo' }).click();
    const form = page.getByRole('form', { name: 'Nuevo vivo' });
    await form.getByLabel('Enlace del vivo').fill('https://instagram.com/boutique/live');
    await expect(form.getByText('Pega un enlace de YouTube, Facebook o TikTok. Instagram no deja mostrar sus vivos.')).toBeVisible();
    await form.getByRole('button', { name: 'Cancelar' }).click();
    expect(errors).toEqual([]);
  });
});
