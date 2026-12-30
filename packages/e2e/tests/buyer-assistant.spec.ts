import { expect, test } from '@playwright/test';

import { env } from '../support/env';
import { liveBusiness } from '../support/live-fixture';
import { origin, platformApi as api, platformLogin, withOperator } from '../support/platform-fixture';

/**
 * Buyer chat (design/chat/PLAN.md) with ASSISTANT_PROVIDER=simulated: the assistant shows products, hands the chat
 * to the store, the store answers and closes it from Ops «Mensajes». Skipped where the assistant is off.
 */
type Msg = { id: number; author: string; body: string; staffName: string | null; cards: { type: string; name?: string }[] };
type State = { status: string; assistant: boolean; messages: Msg[] };

test.beforeEach(async ({ request }) => {
  const r = (await (await request.get(api('/assistant/status'))).json()) as { available: boolean };
  test.skip(!r.available, 'ASSISTANT_PROVIDER is off here');
});

test('buyer assistant: products, hand-off and the store answers from Mensajes', async ({ request }) => {
  await withOperator(async ({ email, password }) => {
    const b = await liveBusiness(request, await platformLogin(request, email, password));
    const opened = await request.post(api('/assistant/conversations'), { headers: origin, data: { tenant: b.code, branch: 'CENTRAL' } });
    expect(opened.status(), await opened.text()).toBe(201);
    const c = (await opened.json()) as { id: string; token: string };
    const buyer = { ...origin, 'X-Chat-Token': c.token };
    const say = async (text: string) => {
      const r = await request.post(api(`/assistant/conversations/${c.id}/messages`), { headers: buyer, data: { text, orders: [] } });
      expect(r.status(), await r.text()).toBe(201);
      return (await r.json()) as State;
    };

    const first = await say('busco un vestido');
    expect(first.status).toBe('BOT');
    const answer = first.messages.find((m) => m.author === 'ASSISTANT')!;
    expect(answer.cards).toEqual([expect.objectContaining({ type: 'product', name: 'Vestido rojo' })]);

    // Someone else's token never opens the chat.
    expect((await request.get(api(`/assistant/conversations/${c.id}`), { headers: { ...origin, 'X-Chat-Token': 'x'.repeat(43) } })).status()).toBe(404);

    const handed = await say('quiero hablar con una persona');
    expect(handed.status).toBe('HANDOFF');
    expect((await say('¿hola?')).messages.filter((m) => m.author === 'ASSISTANT')).toHaveLength(2); // no new AI answer

    const ops = (p = '') => api(`/ops/messages${p}`);
    expect(await (await request.get(ops('/unread'), { headers: b.admin })).json()).toEqual({ unread: 1 });
    const list = (await (await request.get(ops(), { headers: b.admin })).json()) as { conversations: { id: string; unread: boolean }[] };
    expect(list.conversations).toEqual([expect.objectContaining({ id: c.id, unread: true })]);
    const thread = (await (await request.get(ops(`/${c.id}`), { headers: b.admin })).json()) as { messages: Msg[] };
    expect(thread.messages.map((m) => m.author)).toEqual(['BUYER', 'ASSISTANT', 'BUYER', 'ASSISTANT', 'BUYER']);
    expect(await (await request.get(ops('/unread'), { headers: b.admin })).json()).toEqual({ unread: 0 });

    expect((await request.post(ops(`/${c.id}/reply`), { headers: b.admin, data: { text: 'Hola, soy Vera. ¿En qué te ayudo?' } })).status()).toBe(201);
    const read = (await (await request.get(api(`/assistant/conversations/${c.id}?after=0`), { headers: buyer })).json()) as State;
    expect(read.messages.at(-1)).toMatchObject({ author: 'STAFF', staffName: 'Vera', body: 'Hola, soy Vera. ¿En qué te ayudo?' });

    expect((await request.post(ops(`/${c.id}/close`), { headers: b.admin, data: {} })).status()).toBe(201);
    expect((await say('gracias')).status).toBe('BOT');

    // Another store never sees this chat.
    const other = await liveBusiness(request, await platformLogin(request, email, password));
    expect((await request.get(ops(`/${c.id}`), { headers: other.admin })).status()).toBe(404);
  });
});

/** Message ids are numbers: the chat keeps its order when they gain a digit (999 to 1000). */
test('buyer assistant: messages keep their order when their number gains a digit', async ({ request }) => {
  await withOperator(async ({ email, password, db }) => {
    const b = await liveBusiness(request, await platformLogin(request, email, password));
    const c = (await (await request.post(api('/assistant/conversations'), { headers: origin, data: { tenant: b.code, branch: 'CENTRAL' } })).json()) as { id: string; token: string };
    const buyer = { ...origin, 'X-Chat-Token': c.token };
    await db.query(
      `insert into public.assistant_messages (id, conversation_id, author, body) overriding system value values
         (999999999998, $1::uuid, 'BUYER', 'hola'), (999999999999, $1::uuid, 'ASSISTANT', 'busca un vestido'), (1000000000000, $1::uuid, 'BUYER', 'quiero hablar con una persona')`,
      [c.id],
    );
    const bodies = (m: Msg[]) => m.filter((x) => Number(x.id) >= 999999999998).map((x) => x.body);
    const inOrder = ['hola', 'busca un vestido', 'quiero hablar con una persona'];
    const read = (await (await request.get(api(`/assistant/conversations/${c.id}?after=0`), { headers: buyer })).json()) as State;
    expect(bodies(read.messages)).toEqual(inOrder);

    // The assistant answers the last message, the one asking for a person.
    const r = await request.post(api(`/assistant/conversations/${c.id}/messages`), { headers: buyer, data: { text: 'busco un vestido', orders: [] } });
    expect(((await r.json()) as State).status).toBe('HANDOFF');
    const thread = (await (await request.get(api(`/ops/messages/${c.id}`), { headers: b.admin })).json()) as { messages: Msg[] };
    expect(bodies(thread.messages)).toEqual(inOrder);
  });
});

test('buyer assistant: «Agregar» on a recommended product puts it in the order', async ({ page, request }) => {
  await withOperator(async ({ email, password }) => {
    const b = await liveBusiness(request, await platformLogin(request, email, password));
    await page.goto(`${env.baseUrl}/menu/${b.code}/CENTRAL`);
    await page.getByRole('button', { name: `Escribir a Vivo ${b.code}` }).click();
    const chat = page.getByRole('dialog');
    await expect(chat.getByText(`¡Hola! Soy el asistente virtual de Vivo ${b.code}.`)).toBeVisible();
    await chat.getByRole('button', { name: '¿Qué me recomiendas?' }).click();
    await chat.getByRole('button', { name: 'Agregar Vestido rojo' }).click();
    await expect(chat).toBeHidden();
    await expect(page.getByRole('button', { name: /Ver mi pedido/ })).toBeVisible();
  });
});

test('FastPay help: the hand-off reaches «Ayuda» in the console and the usage counts the store', async ({ request, playwright }) => {
  await withOperator(async ({ email, password }) => {
    const op = await platformLogin(request, email, password);
    const b = await liveBusiness(request, op);

    // A store conversation shows up in «Asistente» with its pilot quota.
    const store = (await (await request.post(api('/assistant/conversations'), { headers: origin, data: { tenant: b.code, branch: 'CENTRAL' } })).json()) as { id: string; token: string };
    await request.post(api(`/assistant/conversations/${store.id}/messages`), { headers: { ...origin, 'X-Chat-Token': store.token }, data: { text: 'busco un vestido', orders: [] } });
    const usage = (await (await request.get(api('/platform/assistant/usage'), { headers: op })).json()) as { quota: number; stores: { tenantId: string; conversations: number; quotaOut: boolean }[] };
    expect(usage.quota).toBe(100);
    expect(usage.stores).toContainEqual(expect.objectContaining({ tenantId: b.tenantId, conversations: 1, quotaOut: false }));
    const anonymous = await playwright.request.newContext();
    expect([401, 403]).toContain((await anonymous.get(api('/platform/assistant/usage'))).status());
    await anonymous.dispose();

    // FastPay help: asking for a person hands the chat to the FastPay team.
    const c = (await (await request.post(api('/assistant/conversations'), { headers: origin, data: {} })).json()) as { id: string; token: string };
    const buyer = { ...origin, 'X-Chat-Token': c.token };
    // M7: orders belong to each store; the help only tells where they are.
    const where = await request.post(api(`/assistant/conversations/${c.id}/messages`), { headers: buyer, data: { text: '¿Dónde está mi pedido?', orders: [] } });
    const told = ((await where.json()) as State).messages.find((m) => m.author === 'ASSISTANT')!;
    expect(told.body).toContain('en la tienda donde compraste');
    expect(told.cards).toEqual([]);
    const r = await request.post(api(`/assistant/conversations/${c.id}/messages`), { headers: buyer, data: { text: 'quiero hablar con una persona', orders: [] } });
    expect(((await r.json()) as State).status).toBe('HANDOFF');

    const help = (p = '') => api(`/platform/assistant/help${p}`);
    const list = (await (await request.get(help(), { headers: op })).json()) as { conversations: { id: string; unread: boolean }[] };
    expect(list.conversations).toContainEqual(expect.objectContaining({ id: c.id, unread: true }));
    expect((await request.get(help(`/${c.id}`), { headers: op })).status()).toBe(200);
    const reply = await request.post(help(`/${c.id}/reply`), { headers: op, data: { text: 'Hola, te ayudo con tu pedido.' } });
    expect(reply.status(), await reply.text()).toBe(200);
    const read = (await (await request.get(api(`/assistant/conversations/${c.id}?after=0`), { headers: buyer })).json()) as State;
    expect(read.messages.at(-1)).toMatchObject({ author: 'STAFF', staffName: 'Operador, de FastPay', body: 'Hola, te ayudo con tu pedido.' });

    // A store's chat never shows up in the FastPay inbox.
    expect((await request.get(help(`/${store.id}`), { headers: op })).status()).toBe(404);

    expect((await request.post(help(`/${c.id}/close`), { headers: op, data: {} })).status()).toBe(200);
    const closed = (await (await request.get(help('?state=closed'), { headers: op })).json()) as { conversations: { id: string }[] };
    expect(closed.conversations.map((x) => x.id)).toContain(c.id);

    // Clean up: the help conversation has no store, so it is not removed with the test business.
    const { Client } = await import('pg');
    const db = new Client({ connectionString: env.databaseUrl });
    await db.connect();
    await db.query('delete from public.assistant_conversations where id = $1::uuid', [c.id]);
    await db.end();
  });
});
