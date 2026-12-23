import { createHash, randomBytes, scryptSync } from 'node:crypto';

import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';

/**
 * Buyer account, stage 3: the phone is proven with a one-time code (design/auth/PLAN.md, skill fc-auth-seguridad §10).
 * The API under test needs CUSTOMER_CODE_PROVIDER=simulated: it sends nothing and answers the code.
 */
const url = (path: string) => `${env.apiUrl}/api/v1${path}`;
const ORIGIN = { Origin: env.baseUrl };
const PROFILE = { firstName: 'Ana', lastName: 'Gutiérrez', email: '', marketing: false, acceptTerms: true, termsVersion: '2026-12-22' };
const sha = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

let db: pg.Client;
let phones: string[];

test.beforeAll(async ({ request }) => {
  const status = await request.get(url('/account/status'));
  const answer = status.ok() ? ((await status.json()) as { phoneSignIn: boolean; channel?: string }) : null;
  test.skip(!answer?.phoneSignIn, 'The API runs without CUSTOMER_CODE_PROVIDER');
});
test.beforeEach(async () => {
  db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  phones = [];
});
test.afterEach(async () => {
  await db.query('delete from public.customer_accounts where phone_normalized = any($1) or phone_normalized = any($2)', [phones, phones.map((p) => `591${p}`)]);
  for (const table of ['fastpay_customers', 'fastpay_phone_codes', 'fastpay_phone_locks', 'fastpay_signup_tickets'])
    await db.query(`delete from public.${table} where phone_normalized = any($1)`, [phones]);
  await db.end();
});

function newPhone() {
  const phone = `7${String(randomBytes(4).readUInt32BE() % 10_000_000).padStart(7, '0')}`;
  phones.push(phone);
  return phone;
}
/** Cookies the answer sets, as `name=value`. Sent by hand: the API's `__Host-` cookie needs HTTPS. */
const cookiesOf = (response: APIResponse) =>
  response.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value.split(';')[0]).filter((pair) => !pair.endsWith('='));
const cookie = (response: APIResponse, part: string) => cookiesOf(response).find((pair) => pair.split('=')[0].includes(part)) ?? '';
const post = (request: APIRequestContext, path: string, data: object = {}, Cookie = '') =>
  request.post(url(path), { headers: { ...ORIGIN, ...(Cookie ? { Cookie } : {}) }, data });

/** Moves the phone's codes to the past, as if the time had gone by. */
const age = (phone: string, interval: string) =>
  db.query('update public.fastpay_phone_codes set created_at=created_at-$2::interval, expires_at=expires_at-$2::interval where phone_normalized=$1', [phone, interval]);
async function sendCode(request: APIRequestContext, phone: string) {
  const sent = await post(request, '/account/code', { phone });
  expect(sent.status(), await sent.text()).toBe(200);
  return (await sent.json()) as { channel: string; testCode: string; resendInSeconds: number };
}
const verify = (request: APIRequestContext, phone: string, code: string, Cookie = '') => post(request, '/account/code/verify', { phone, code }, Cookie);
const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
async function errorCode(response: APIResponse) {
  return ((await response.json()) as { code?: string }).code;
}
/** Each phone signs up with its own address, so the per-address limits of one test do not reach another. */
const emailOf = (phone: string) => `ana.${phone.replace(/\D/g, '').slice(-8)}@correo.com`;
/** «Completa tus datos» and «Confirma tu correo»: the address gets a code, and the account is created with it. */
async function profileWithCode(request: APIRequestContext, phone: string, ticket: string) {
  const email = emailOf(phone);
  const sent = await post(request, '/account/signup/email-code', { email }, ticket);
  expect(sent.status(), await sent.text()).toBe(200);
  return { ...PROFILE, email, emailCode: ((await sent.json()) as { testCode: string }).testCode };
}
/** Signs up and returns the session cookie. */
async function signUp(request: APIRequestContext, phone: string) {
  const { testCode } = await sendCode(request, phone);
  const verified = await verify(request, phone, testCode);
  expect(await verified.json()).toEqual({ status: 'PROFILE_REQUIRED' });
  const ticket = cookie(verified, 'signup');
  const created = await post(request, '/account/signup', await profileWithCode(request, phone, ticket), ticket);
  expect(created.status(), await created.text()).toBe(200);
  return cookie(created, 'fastpay_session');
}
const me = (request: APIRequestContext, Cookie: string) => request.get(url('/account'), { headers: { Cookie } });

test('a new buyer proves the phone, fills in their data and comes back with another code', async ({ request }) => {
  const phone = newPhone();
  const session = await signUp(request, `+591 ${phone}`);
  expect(await (await me(request, session)).json()).toMatchObject({ firstName: 'Ana', lastName: 'Gutiérrez', phone, email: emailOf(phone), marketing: false, methods: ['PHONE'] });
  const row = await db.query('select phone_verified_at is not null as phone, email_verified_at is not null as email from public.fastpay_customers where phone_normalized=$1', [phone]);
  expect(row.rows[0]).toEqual({ phone: true, email: true });

  // The first code was used, so another one can be asked for at once.
  const again = await verify(request, phone, (await sendCode(request, phone)).testCode, session);
  expect(await again.json()).toEqual({ status: 'SIGNED_IN' });
  expect((await me(request, cookie(again, 'fastpay_session'))).status()).toBe(200);
  // The session this browser had before ends with the new one.
  expect((await me(request, session)).status()).toBe(401);
});

test('the answer is the same with and without an account, and no code or phone is stored in clear', async ({ request }) => {
  const known = newPhone();
  await signUp(request, known);
  await age(known, '2 minutes');
  const unknown = newPhone();
  const [a, b] = [await sendCode(request, known), await sendCode(request, unknown)];
  expect({ ...a, testCode: '' }).toEqual({ ...b, testCode: '' });

  const { rows } = await db.query<Record<string, unknown>>('select * from public.fastpay_phone_codes where phone_normalized=$1', [unknown]);
  expect(JSON.stringify(rows)).not.toContain(b.testCode);
  expect(rows[0].code_hash).not.toBe(sha(b.testCode));

  for (const phone of ['41234567', '+5491171234567', '7123'])
    expect(await errorCode(await post(request, '/account/code', { phone }))).toBe('PHONE_INVALID');
  expect(await errorCode(await post(request, '/account/code', { phone: unknown, channel: 'WHATSAPP' }))).toBe('CHANNEL_OFF');
  const foreign = await request.post(url('/account/code'), { headers: { Origin: 'https://example.com' }, data: { phone: unknown } });
  expect(foreign.status()).toBe(403);
});

test('an expired, replaced, reused or foreign code opens nothing', async ({ request }) => {
  const phone = newPhone();
  const other = newPhone();
  const first = await sendCode(request, phone);
  expect(await errorCode(await post(request, '/account/code', { phone }))).toBe('SEND_COOLDOWN');

  // Another phone's code.
  const foreign = await sendCode(request, other);
  if (foreign.testCode !== first.testCode) expect(await errorCode(await verify(request, other, first.testCode))).toBe('CODE_WRONG');

  // A code made for something else.
  await db.query("update public.fastpay_phone_codes set purpose='DELETE_ACCOUNT' where phone_normalized=$1", [other]);
  expect(await errorCode(await verify(request, other, foreign.testCode))).toBe('CODE_EXPIRED');

  // Replaced by a newer one.
  await age(phone, '61 seconds');
  const second = await sendCode(request, phone);
  if (second.testCode !== first.testCode) expect(await errorCode(await verify(request, phone, first.testCode))).toBe('CODE_WRONG');

  // Two requests with the same right code: only one gets in.
  const both = await Promise.all([verify(request, phone, second.testCode), verify(request, phone, second.testCode)]);
  expect(both.map((r) => r.status()).sort()).toEqual([200, 400]);
  expect(await errorCode(await verify(request, phone, second.testCode))).toBe('CODE_EXPIRED');

  // Out of time.
  await age(phone, '61 seconds');
  const third = await sendCode(request, phone);
  await age(phone, '5 minutes');
  expect(await errorCode(await verify(request, phone, third.testCode))).toBe('CODE_EXPIRED');
});

test('five wrong attempts lock the phone, and another code does not give more', async ({ request }) => {
  const phone = newPhone();
  const first = await sendCode(request, phone);
  for (const left of [4, 3]) {
    const answer = await verify(request, phone, wrong(first.testCode));
    expect(await answer.json()).toMatchObject({ code: 'CODE_WRONG', attemptsLeft: left, message: `El código no coincide. Te quedan ${left} intentos.` });
  }
  await age(phone, '61 seconds');
  const second = await sendCode(request, phone);
  // At the same time: each one counts.
  const rest = await Promise.all([1, 2, 3].map(() => verify(request, phone, wrong(second.testCode))));
  expect((await Promise.all(rest.map(errorCode))).sort()).toEqual(['CODE_WRONG', 'CODE_WRONG', 'PHONE_LOCKED']);

  const right = await verify(request, phone, second.testCode);
  expect(right.status()).toBe(429);
  expect(await right.json()).toMatchObject({ code: 'PHONE_LOCKED' });
  await age(phone, '61 seconds');
  expect(await errorCode(await post(request, '/account/code', { phone }))).toBe('PHONE_LOCKED');

  // The lock lives in the database, so it survives a restart; it ends by itself.
  await db.query("update public.fastpay_phone_locks set locked_until=now()-interval '1 second' where phone_normalized=$1", [phone]);
  expect(await errorCode(await verify(request, phone, second.testCode))).toBe('CODE_EXPIRED');
  const third = await sendCode(request, phone);
  expect((await verify(request, phone, third.testCode)).status()).toBe(200);
});

test('a phone gets five codes per hour', async ({ request }) => {
  const phone = newPhone();
  for (let i = 0; i < 5; i++) {
    await sendCode(request, phone);
    await age(phone, '61 seconds');
  }
  const sixth = await post(request, '/account/code', { phone });
  expect(sixth.status()).toBe(429);
  const body = (await sixth.json()) as { code: string; retryAfterSeconds: number };
  expect(body.code).toBe('SEND_LIMIT');
  expect(body.retryAfterSeconds).toBeGreaterThan(3000);
});

test('signing up needs the proof of the phone, the required data and the terms', async ({ request, playwright }) => {
  const phone = newPhone();
  const verified = await verify(request, phone, (await sendCode(request, phone)).testCode);
  const ticket = cookie(verified, 'signup');
  const data = await profileWithCode(request, phone, ticket);
  const stranger = await playwright.request.newContext();
  expect(await errorCode(await post(stranger, '/account/signup', data))).toBe('SIGNUP_EXPIRED');
  await stranger.dispose();
  expect(await errorCode(await post(request, '/account/signup', { ...data, firstName: ' ' }, ticket))).toBe('FIRST_NAME');
  expect(await errorCode(await post(request, '/account/signup', { ...data, email: 'ana@gmail' }, ticket))).toBe('EMAIL');
  expect(await errorCode(await post(request, '/account/signup', { ...data, acceptTerms: false }, ticket))).toBe('TERMS');
  expect(await errorCode(await post(request, '/account/signup', { ...data, termsVersion: '2020-01-01' }, ticket))).toBe('TERMS_CHANGED');
  // Another address than the one the code went to.
  expect(await errorCode(await post(request, '/account/signup', { ...data, email: 'otra@correo.com' }, ticket))).toBe('EMAIL_CHANGED');
  // Twice at once: one account, one entry (the address's code is used once).
  const both = await Promise.all([post(request, '/account/signup', data, ticket), post(request, '/account/signup', data, ticket)]);
  expect(both.map((r) => r.status()).sort()).toEqual([200, 400]);
  const { rows } = await db.query('select 1 from public.fastpay_customers where phone_normalized=$1', [phone]);
  expect(rows).toHaveLength(1);
});

test("someone else's PIN account: proving the phone takes it over and their session dies", async ({ request }) => {
  const phone = newPhone();
  const { rows: tenants } = await db.query<{ id: string }>('select id from public.tenants where code=$1', [env.tenantCode]);
  const salt = randomBytes(16);
  const pin = `scrypt$${salt.toString('base64url')}$${scryptSync('123456', salt, 64).toString('base64url')}`;
  const { rows: accounts } = await db.query<{ id: string }>(
    "insert into public.customer_accounts (tenant_id, phone_normalized, pin_hash, full_name) values ($1,$2,$3,'Impostor') returning id",
    [tenants[0].id, `591${phone}`, pin],
  );
  const login = () => post(request, '/orders/recovery/login', { tenantCode: env.tenantCode, phone, pin: '123456' });
  const impostor = cookie(await login(), 'flash_customer_session');
  const profile = (Cookie: string) => request.get(url(`/orders/recovery/profile?tenant=${env.tenantCode}`), { headers: { Cookie } });
  expect((await profile(impostor)).status()).toBe(200);

  const session = await signUp(request, phone);
  expect((await profile(impostor)).status()).toBe(401);
  expect((await login()).status()).toBe(401);

  // The owner enters that store with the same account, so its orders are there.
  const opened = await post(request, '/account/store-session', { tenantCode: env.tenantCode }, session);
  expect(await opened.json()).toEqual({ opened: true });
  const store = cookie(opened, 'flash_customer_session');
  expect(await (await profile(store)).json()).toMatchObject({ fullName: 'Ana Gutiérrez', phone, fastpayAccount: true });
  const { rows } = await db.query<{ id: string; pin_hash: string | null }>('select id, pin_hash from public.customer_accounts where phone_normalized = any($1)', [[phone, `591${phone}`]]);
  expect(rows).toEqual([{ id: accounts[0].id, pin_hash: null }]);

  // Signing out of FastPay also closes the store.
  await post(request, '/account/logout', {}, session);
  expect((await profile(store)).status()).toBe(401);
});

test('a PIN login running while the owner takes the account over gets no session', async ({ request }) => {
  const phone = newPhone();
  const salt = randomBytes(16);
  const { rows } = await db.query<{ id: string }>(
    'insert into public.customer_accounts (tenant_id, phone_normalized, pin_hash) select id, $2, $3 from public.tenants where code=$1 returning id',
    [env.tenantCode, phone, `scrypt$${salt.toString('base64url')}$${scryptSync('123456', salt, 64).toString('base64url')}`],
  );
  // What the sign-in does with an account it claims, held open while the PIN is checked.
  await db.query('begin');
  await db.query('update public.customer_accounts set pin_hash=null where id=$1', [rows[0].id]);
  const login = post(request, '/orders/recovery/login', { tenantCode: env.tenantCode, phone, pin: '123456' });
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  await db.query('commit');
  expect((await login).status()).toBe(401);
  const sessions = await db.query('select 1 from public.customer_sessions where customer_account_id=$1', [rows[0].id]);
  expect(sessions.rows).toHaveLength(0);
});

test('a store session needs an open account, and a blocked store account stays closed', async ({ request }) => {
  expect(await (await post(request, '/account/store-session', { tenantCode: env.tenantCode })).json()).toEqual({ opened: false });
  const phone = newPhone();
  const session = await signUp(request, phone);
  expect(await (await post(request, '/account/store-session', { tenantCode: 'NO-EXISTE' }, session)).json()).toEqual({ opened: false });
  const both = await Promise.all([1, 2].map(() => post(request, '/account/store-session', { tenantCode: env.tenantCode }, session)));
  for (const answer of both) expect(await answer.json()).toEqual({ opened: true });
  const { rowCount } = await db.query("update public.customer_accounts set status='DISABLED' where phone_normalized=$1", [phone]);
  expect(rowCount).toBe(1);
  expect(await (await post(request, '/account/store-session', { tenantCode: env.tenantCode }, session)).json()).toEqual({ opened: false });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the buyer signs up, sees the account and signs out', async ({ page }) => {
    const phone = newPhone();
    await page.goto('/cuenta');
    await expect(page).toHaveURL(/\/ingresar\?next=%2Fcuenta$/);
    const field = page.getByLabel('Celular');
    await field.fill('2123456');
    await field.blur();
    await expect(page.getByText('Escribe un celular de Bolivia')).toBeVisible();
    await field.fill(phone);
    await page.getByRole('button', { name: 'Enviar código', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Ingresa tu código' })).toBeVisible();
    // It does not say where the code went, so it does not tell whether the phone has an account.
    await expect(page.getByText(`Si es tu primera vez, llega por SMS al número terminado en ${phone.slice(-4)}.`)).toBeVisible();
    const code = (await page.getByText('Modo de prueba').locator('b').textContent())!;
    const boxes = page.getByLabel('Código de 6 dígitos');
    await boxes.fill(wrong(code));
    await page.getByRole('button', { name: 'Confirmar código' }).click();
    await expect(page.getByText('El código no coincide. Te quedan 4 intentos.')).toBeVisible();
    await expect(boxes).toBeFocused();
    await boxes.fill(code);
    await page.getByRole('button', { name: 'Confirmar código' }).click();

    await expect(page.getByRole('heading', { name: 'Completa tus datos' })).toBeVisible();
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByText('Escribe tu nombre.')).toBeVisible();
    await expect(page.getByLabel('Nombre')).toBeFocused();
    await page.getByLabel('Nombre').fill('Ana');
    await page.getByLabel('Apellido').fill('Gutiérrez');
    await page.getByLabel(/Acepto los Términos/).check();
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByText('Escribe tu correo.')).toBeVisible();
    await page.getByLabel('Correo').fill(emailOf(phone));
    await page.getByRole('button', { name: 'Continuar' }).click();

    await expect(page.getByRole('heading', { name: 'Confirma tu correo' })).toBeVisible();
    await expect(page.getByText(`a ${emailOf(phone)}`)).toBeVisible();
    await page.getByLabel('Código de 6 dígitos').fill((await page.getByText('Modo de prueba').locator('b').textContent())!);
    await page.getByRole('button', { name: 'Crear mi cuenta' }).click();

    await expect(page).toHaveURL(/\/cuenta$/);
    await expect(page.getByRole('heading', { name: 'Ana Gutiérrez' })).toBeVisible();
    await page.getByRole('link', { name: /Ingreso y seguridad/ }).click();
    await expect(page.getByText(`Terminado en ${phone.slice(-4)}`)).toBeVisible();
    await page.getByRole('link', { name: 'Volver a Mi cuenta' }).click();
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/tiendas$/);
    await expect(page.getByRole('link', { name: 'Ingresar' })).toBeVisible();
  });

  test('signing in from the checkout keeps it open, and the order shows up on another phone', async ({ page, browser, request }) => {
    test.setTimeout(150_000);
    const phone = newPhone();
    await signUp(request, phone);
    await age(phone, '2 minutes');
    const signIn = async (on: typeof page) => {
      const dialog = on.getByRole('dialog', { name: 'Ingresar' });
      await dialog.getByLabel('Celular').fill(phone);
      await dialog.getByRole('button', { name: 'Enviar código', exact: true }).click();
      await dialog.getByLabel('Código de 6 dígitos').fill((await dialog.getByText('Modo de prueba').locator('b').textContent())!);
      await dialog.getByRole('button', { name: 'Confirmar código' }).click();
      await expect(dialog).toBeHidden();
      await age(phone, '2 minutes');
    };

    await page.goto(`/menu/${env.tenantCode}/${env.branchCode}`);
    const choose = page.getByRole('button', { name: /^Elegir Coca-Cola/ }).first();
    await expect(choose).toBeEnabled({ timeout: 30_000 });
    await choose.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Agregar Coca-Cola · Personal al pedido' }).click();
    await page.getByRole('button', { name: 'Ver mi pedido' }).click();
    await page.getByRole('dialog', { name: 'Tu pedido' }).getByRole('button', { name: 'Continuar pedido' }).click();
    const checkout = page.getByRole('dialog', { name: 'Confirma tu pedido' });
    await checkout.getByRole('radio', { name: /Retiro en tienda/ }).check();
    await checkout.getByRole('button', { name: 'Ingresar' }).click();
    await signIn(page);

    await expect(checkout.getByRole('radio', { name: /Retiro en tienda/ })).toBeChecked();
    await expect(checkout.getByRole('textbox', { name: 'Nombre completo' })).toHaveValue('Ana Gutiérrez');
    await expect(checkout.getByRole('textbox', { name: /Celular/ })).toHaveValue(phone);
    await expect(checkout.getByRole('button', { name: 'Ingresar' })).toHaveCount(0);
    await expect(checkout.getByRole('heading', { name: 'Tus datos' })).toBeFocused();
    const confirm = checkout.getByRole('button', { name: /^Pagar con QR/ });
    await expect(confirm).toBeEnabled({ timeout: 20_000 });
    await confirm.click();
    const order = await page.getByRole('dialog', { name: 'Paga con QR' }).getByText(/Pedido #\d+/).first().textContent({ timeout: 30_000 });
    const number = /#(\d+)/.exec(order ?? '')![1];

    const other = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await other.goto(`${env.baseUrl}/menu/${env.tenantCode}/${env.branchCode}`);
    await other.getByRole('button', { name: /^Mis pedidos/ }).first().click();
    await other.getByRole('dialog', { name: 'Mis pedidos' }).getByRole('button', { name: 'Ingresar' }).click();
    await signIn(other);
    await expect(other.getByText(new RegExp(`Pedido #${number}\\b`)).first()).toBeVisible({ timeout: 20_000 });
    await other.close();
  });

  test('«next» never leaves the site', async ({ page }) => {
    for (const next of ['https://example.com', '//example.com', '/\\example.com', 'javascript:alert(1)']) {
      await page.goto(`/ingresar?next=${encodeURIComponent(next)}`);
      await page.getByRole('button', { name: 'Seguir como invitado' }).click();
      await expect(page).toHaveURL(/\/tiendas$/);
    }
  });
});
