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
