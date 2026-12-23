import { randomBytes } from 'node:crypto';

import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';

/**
 * Buyer account with the code by email (user decision, 2026-12-22). The account is still the phone, but the
 * code proves the email: a new phone gets it at the address typed with it, a phone with an account at that
 * account's own address. Such a phone is not proven, so it never takes over that number's PIN accounts.
 * The API under test needs CUSTOMER_CODE_PROVIDER=simulated-email.
 */
const url = (path: string) => `${env.apiUrl}/api/v1${path}`;
const ORIGIN = { Origin: env.baseUrl };
const PROFILE = { firstName: 'Ana', lastName: 'Gutiérrez', email: 'otra@correo.com', marketing: false, acceptTerms: true, termsVersion: '2026-12-22' };

let db: pg.Client;
let phones: string[];

test.beforeAll(async ({ request }) => {
  const status = await request.get(url('/account/status'));
  const answer = status.ok() ? ((await status.json()) as { phoneSignIn: boolean; channel?: string }) : null;
  test.skip(answer?.channel !== 'EMAIL', 'The API does not send the code by email');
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
async function sendCode(request: APIRequestContext, phone: string, email: string) {
  const sent = await post(request, '/account/code', { phone, email });
  expect(sent.status(), await sent.text()).toBe(200);
  return (await sent.json()) as { channel: string; testCode: string };
}
const verify = (request: APIRequestContext, phone: string, code: string) => post(request, '/account/code/verify', { phone, code });
async function errorCode(response: APIResponse) {
  return ((await response.json()) as { code?: string }).code;
}

test('a new buyer gets the code by email, and the account keeps that address as verified', async ({ request }) => {
  const phone = newPhone();
  const { channel, testCode } = await sendCode(request, phone, ' Ana.Gutierrez@Correo.com ');
  expect(channel).toBe('EMAIL');
  const verified = await verify(request, phone, testCode);
  expect(await verified.json()).toEqual({ status: 'PROFILE_REQUIRED' });
  // The address in the form is not the one proven: the account keeps the one the code went to.
  const created = await post(request, '/account/signup', PROFILE, cookie(verified, 'signup'));
  expect(created.status(), await created.text()).toBe(200);
  const row = await db.query<{ email: string; email_ok: boolean; phone_ok: boolean }>(
    'select email, email_verified_at is not null as email_ok, phone_verified_at is not null as phone_ok from public.fastpay_customers where phone_normalized=$1',
    [phone],
  );
  expect(row.rows[0]).toEqual({ email: 'ana.gutierrez@correo.com', email_ok: true, phone_ok: false });

  // Coming back, the code works again; the address typed does not change the account.
  const again = await sendCode(request, phone, 'alguien@correo.com');
  expect(await (await verify(request, phone, again.testCode)).json()).toEqual({ status: 'SIGNED_IN' });
  expect((await db.query('select email from public.fastpay_customers where phone_normalized=$1', [phone])).rows[0].email).toBe('ana.gutierrez@correo.com');
});

test('without a valid address no code is sent, with or without an account', async ({ request }) => {
  const phone = newPhone();
  for (const email of [undefined, '', 'ana@correo', 'ana correo.com']) {
    const sent = await post(request, '/account/code', { phone, email });
    expect(sent.status()).toBe(400);
    expect(await errorCode(sent)).toBe('EMAIL');
  }
  expect((await db.query('select count(*)::int as n from public.fastpay_phone_codes where phone_normalized=$1', [phone])).rows[0].n).toBe(0);
});

test("a sign-up started with another address does not open the account the phone's owner made meanwhile", async ({ request }) => {
  const phone = newPhone();
  // Someone types this phone with their own address and keeps the sign-up open.
  const first = await sendCode(request, phone, 'otra.persona@correo.com');
  const intruder = await verify(request, phone, first.testCode);
  expect(await intruder.json()).toEqual({ status: 'PROFILE_REQUIRED' });
  // The owner of the number signs up with theirs.
  const own = await sendCode(request, phone, 'duena@correo.com');
  const owner = await verify(request, phone, own.testCode);
  expect((await post(request, '/account/signup', PROFILE, cookie(owner, 'signup'))).status()).toBe(200);
  // The first sign-up cannot finish into that account.
  const late = await post(request, '/account/signup', PROFILE, cookie(intruder, 'signup'));
  expect(late.status()).toBeGreaterThanOrEqual(400);
  expect(cookie(late, 'fastpay_session')).toBe('');
  expect((await db.query('select count(*)::int as n from public.fastpay_customer_sessions s join public.fastpay_customers c on c.id=s.customer_id where c.phone_normalized=$1', [phone])).rows[0].n).toBe(1);
});

test('an unproven phone does not take over the PIN account of that number in a store', async ({ request }) => {
  const phone = newPhone();
  const tenant = await db.query<{ id: string; code: string }>("select id::text, code from public.tenants where status='ACTIVE' order by created_at limit 1");
  test.skip(!tenant.rows[0], 'No store to test with');
  // Someone else's old store account with a PIN, under this number.
  const pin = await db.query<{ id: string }>(
    `insert into public.customer_accounts (tenant_id, phone_normalized, full_name, pin_hash)
     values ($1::uuid, $2, 'Dueña del número', 'scrypt$x$y') returning id::text`,
    [tenant.rows[0].id, phone],
  );
  const { testCode } = await sendCode(request, phone, 'nueva@correo.com');
  const verified = await verify(request, phone, testCode);
  const created = await post(request, '/account/signup', PROFILE, cookie(verified, 'signup'));
  expect(created.status(), await created.text()).toBe(200);
  const store = await post(request, '/account/store-session', { tenantCode: tenant.rows[0].code }, cookie(created, 'fastpay_session'));
  expect(store.status()).toBeLessThan(500);
  const account = await db.query<{ pin: boolean; linked: boolean }>(
    'select pin_hash is not null as pin, fastpay_customer_id is not null as linked from public.customer_accounts where id=$1::uuid',
    [pin.rows[0].id],
  );
  expect(account.rows[0]).toEqual({ pin: true, linked: false });
});
