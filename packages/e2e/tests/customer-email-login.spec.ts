import { randomBytes } from 'node:crypto';

import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';

/**
 * Buyer account, SMS first and then email (user decision, 2026-12-22). The first code proves the phone by SMS;
 * the sign-up's address is confirmed with its own code; later codes go to that address, with the SMS as a
 * fallback. «Ingresar» never says which one went. Needs codes by email (simulated, or the Mailer configured).
 */
const url = (path: string) => `${env.apiUrl}/api/v1${path}`;
const ORIGIN = { Origin: env.baseUrl };
const PROFILE = { firstName: 'Ana', lastName: 'Gutiérrez', email: 'otra@correo.com', marketing: false, acceptTerms: true, termsVersion: '2026-12-26' };

let db: pg.Client;
let phones: string[];

test.beforeAll(async ({ request }) => {
  const status = await request.get(url('/account/status'));
  const answer = status.ok() ? ((await status.json()) as { phoneSignIn: boolean; emailCodes?: boolean }) : null;
  test.skip(!answer?.emailCodes, 'The API does not send codes by email');
});
test.beforeEach(async () => {
  db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  phones = [];
});
test.afterEach(async () => {
  await db.query('delete from public.customer_accounts where phone_normalized = any($1)', [phones]);
  for (const table of ['fastpay_customers', 'fastpay_phone_codes', 'fastpay_phone_locks', 'fastpay_signup_tickets'])
    await db.query(`delete from public.${table} where phone_normalized = any($1)`, [phones]);
  await db.end();
});

function newPhone() {
  const phone = `7${String(randomBytes(4).readUInt32BE() % 10_000_000).padStart(7, '0')}`;
  phones.push(phone);
  return phone;
}
const cookiesOf = (response: APIResponse) =>
  response.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value.split(';')[0]).filter((pair) => !pair.endsWith('='));
const cookie = (response: APIResponse, part: string) => cookiesOf(response).find((pair) => pair.split('=')[0].includes(part)) ?? '';
const post = (request: APIRequestContext, path: string, data: object = {}, Cookie = '') =>
  request.post(url(path), { headers: { ...ORIGIN, ...(Cookie ? { Cookie } : {}) }, data });
async function sendCode(request: APIRequestContext, phone: string, channel?: string) {
  const sent = await post(request, '/account/code', { phone, channel });
  expect(sent.status(), await sent.text()).toBe(200);
  return (await sent.json()) as { channel: string; testCode: string };
}
const verify = (request: APIRequestContext, phone: string, code: string) => post(request, '/account/code/verify', { phone, code });
async function errorCode(response: APIResponse) {
  return ((await response.json()) as { code?: string }).code;
}

/** An account made by the sign-up: phone by SMS, address by its own code. */
async function account(request: APIRequestContext, phone: string, email: string) {
  const first = await sendCode(request, phone);
  expect(first.channel).toBe('AUTO');
  const ticket = cookie(await verify(request, phone, first.testCode), 'signup');
  const sent = await post(request, '/account/signup/email-code', { email }, ticket);
  expect(sent.status(), await sent.text()).toBe(200);
  const { testCode } = (await sent.json()) as { testCode: string };
  const created = await post(request, '/account/signup', { ...PROFILE, email, emailCode: testCode }, ticket);
  expect(created.status(), await created.text()).toBe(200);
  // The next code can be asked for at once.
  await db.query("update public.fastpay_phone_codes set created_at=created_at-interval '2 minutes' where phone_normalized=$1", [phone]);
}
const lastCode = async (phone: string) =>
  (await db.query<{ channel: string; email: string | null; purpose: string }>(
    'select channel, email, purpose from public.fastpay_phone_codes where phone_normalized=$1 order by created_at desc limit 1', [phone])).rows[0];

test('the first code goes by SMS, the address is confirmed, and later codes go to it', async ({ request }) => {
  const phone = newPhone();
  await account(request, phone, ' Ana.Gutierrez@Correo.com ');
  const row = await db.query('select email, email_verified_at is not null as email_ok, phone_verified_at is not null as phone_ok from public.fastpay_customers where phone_normalized=$1', [phone]);
  expect(row.rows[0]).toEqual({ email: 'ana.gutierrez@correo.com', email_ok: true, phone_ok: true });
  const codes = await db.query<{ channel: string; purpose: string }>('select channel, purpose from public.fastpay_phone_codes where phone_normalized=$1 order by created_at', [phone]);
  expect(codes.rows).toEqual([{ channel: 'SMS', purpose: 'LOGIN' }, { channel: 'EMAIL', purpose: 'VERIFY_EMAIL' }]);

  // Coming back: the code goes to the address, and the answer is the one a new phone gets.
  const again = await sendCode(request, phone);
  const stranger = await sendCode(request, newPhone());
  expect({ ...again, testCode: '' }).toEqual({ ...stranger, testCode: '' });
  expect(await lastCode(phone)).toEqual({ channel: 'EMAIL', email: 'ana.gutierrez@correo.com', purpose: 'LOGIN' });
  expect(await (await verify(request, phone, again.testCode)).json()).toEqual({ status: 'SIGNED_IN' });
});

test('«Enviar por SMS» works when the email does not arrive, twice an hour', async ({ request }) => {
  const phone = newPhone();
  await account(request, phone, `ana.${phone}@correo.com`);
  for (let i = 0; i < 2; i++) {
    const sms = await sendCode(request, phone, 'SMS');
    expect(sms.channel).toBe('SMS');
    expect(await lastCode(phone)).toMatchObject({ channel: 'SMS', email: null });
    // Closed instead of moved back in time: a code older than the account would not count for the limit.
    await db.query('update public.fastpay_phone_codes set closed_at=now() where phone_normalized=$1 and closed_at is null', [phone]);
  }
  const third = await post(request, '/account/code', { phone, channel: 'SMS' });
  expect(third.status()).toBe(429);
  expect(await errorCode(third)).toBe('SEND_LIMIT');
  // The email still works.
  expect((await sendCode(request, phone)).channel).toBe('AUTO');
  expect(await lastCode(phone)).toMatchObject({ channel: 'EMAIL' });
});

test('an account without a confirmed address gets its code by SMS', async ({ request }) => {
  const phone = newPhone();
  await db.query(
    `insert into public.fastpay_customers (first_name, last_name, phone_normalized, phone_verified_at, email, terms_version, terms_accepted_at)
     values ('Ana', 'Gutiérrez', $1, now(), 'sin.confirmar@correo.com', '2026-12-22', now())`, [phone]);
  const sent = await sendCode(request, phone);
  expect(sent.channel).toBe('AUTO');
  expect(await lastCode(phone)).toMatchObject({ channel: 'SMS', email: null });
});

test('a code that went to the email opens only the account that still has that address', async ({ request }) => {
  const phone = newPhone();
  await account(request, phone, `ana.${phone}@correo.com`);
  const sent = await sendCode(request, phone);
  await db.query("update public.fastpay_customers set email='otra.persona@correo.com' where phone_normalized=$1", [phone]);
  const late = await verify(request, phone, sent.testCode);
  expect(late.status()).toBe(400);
  expect(await errorCode(late)).toBe('CODE_EXPIRED');
  expect(cookie(late, 'fastpay_session')).toBe('');
});

test('the address code needs the proof of the phone and a valid address', async ({ request, playwright }) => {
  const phone = newPhone();
  const first = await sendCode(request, phone);
  const ticket = cookie(await verify(request, phone, first.testCode), 'signup');
  for (const email of [undefined, '', 'ana@correo', 'ana correo.com']) {
    const sent = await post(request, '/account/signup/email-code', { email }, ticket);
    expect(sent.status()).toBe(400);
    expect(await errorCode(sent)).toBe('EMAIL');
  }
  const stranger = await playwright.request.newContext();
  expect(await errorCode(await post(stranger, '/account/signup/email-code', { email: 'ana@correo.com' }))).toBe('SIGNUP_EXPIRED');
  await stranger.dispose();
  // Without the address's code there is no account.
  expect(await errorCode(await post(request, '/account/signup', { ...PROFILE, email: 'ana@correo.com' }, ticket))).toBe('CODE_INVALID');
  expect((await db.query("select count(*)::int as n from public.fastpay_phone_codes where phone_normalized=$1 and purpose='VERIFY_EMAIL'", [phone])).rows[0].n).toBe(0);
  expect((await db.query('select count(*)::int as n from public.fastpay_customers where phone_normalized=$1', [phone])).rows[0].n).toBe(0);
});
