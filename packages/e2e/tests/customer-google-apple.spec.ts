import { randomBytes } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';

/**
 * Buyer account, stage 4: Google and Apple on the web (design/auth/PLAN.md, skill fc-auth-seguridad §6 and §10).
 * The API under test needs CUSTOMER_OAUTH_PROVIDER=simulated: a test page stands in for both providers, and its
 * answer goes through the same checks as a real one.
 */
test.use({ viewport: { width: 390, height: 844 } });

let db: pg.Client;
let phones: string[];
let emails: string[];

test.beforeEach(async ({ request }) => {
  const status = await request.get('/api/v1/account/status');
  const providers = status.ok() ? ((await status.json()) as { providers?: string[] }).providers ?? [] : [];
  test.skip(providers.length < 2, 'The API runs without CUSTOMER_OAUTH_PROVIDER');
  db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  phones = [];
  emails = [];
});
test.afterEach(async () => {
  if (!db) return;
  await db.query('delete from public.customer_accounts where phone_normalized = any($1)', [phones]);
  for (const table of ['fastpay_customers', 'fastpay_phone_codes', 'fastpay_phone_locks', 'fastpay_signup_tickets'])
    await db.query(`delete from public.${table} where phone_normalized = any($1)`, [phones]);
  await db.query('delete from public.fastpay_oauth_tickets where email = any($1) or phone_normalized = any($2)', [emails, phones]);
  await db.end();
});

const newPhone = () => {
  const phone = `7${String(randomBytes(4).readUInt32BE() % 10_000_000).padStart(7, '0')}`;
  phones.push(phone);
  return phone;
};
const newEmail = () => {
  const email = `${randomBytes(5).toString('hex')}@example.com`;
  emails.push(email);
  return email;
};
/** Another code for the same phone without waiting a minute. */
const age = (phone: string) =>
  db.query("update public.fastpay_phone_codes set created_at=created_at-interval '2 minutes', expires_at=expires_at-interval '2 minutes' where phone_normalized=$1", [phone]);

async function atProvider(page: Page, provider: 'Google' | 'Apple', email: string, hide = false) {
  await page.getByRole('link', { name: `Continuar con ${provider}` }).click();
  await expect(page.getByRole('heading', { name: `Prueba de ${provider}` })).toBeVisible();
  await page.getByLabel('Correo', { exact: true }).fill(email);
  if (hide) await page.getByLabel('Ocultar mi correo').check();
  await page.getByRole('button', { name: 'Continuar' }).click();
}
async function typeCode(page: Page) {
  await expect(page.getByRole('heading', { name: 'Ingresa tu código' })).toBeVisible();
  await page.getByLabel('Código de 6 dígitos').fill((await page.getByText('Modo de prueba').locator('b').textContent())!);
  await page.getByRole('button', { name: 'Confirmar código' }).click();
}
async function fillProfile(page: Page, phone: string) {
  await expect(page.getByRole('heading', { name: 'Completa tus datos' })).toBeVisible();
  await page.getByLabel('Celular').fill(phone);
  await page.getByLabel(/Acepto los Términos/).check();
  await page.getByRole('button', { name: 'Enviar código por SMS' }).click();
}
const signOut = async (page: Page) => {
  await page.goto('/cuenta');
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/tiendas$/);
};

test('a new buyer signs up with Google and next time enters directly', async ({ page }) => {
  const [phone, email] = [newPhone(), newEmail()];
  await page.goto('/ingresar?next=/cuenta');
  await atProvider(page, 'Google', email);
  await expect(page.getByText('Trajimos tu nombre y tu correo de Google. Solo falta tu celular.')).toBeVisible();
  await expect(page.getByLabel('Correo')).toHaveValue(email);
  await expect(page.getByLabel('Correo')).not.toBeEditable();

  await page.getByRole('button', { name: 'Enviar código por SMS' }).click();
  await expect(page.getByText('Escribe un celular de Bolivia')).toBeVisible();
  await expect(page.getByText('Acepta los términos para crear tu cuenta.')).toBeVisible();
  // The button is far below on a small phone: a failure must be seen and read.
  await page.setViewportSize({ width: 360, height: 640 });
  await page.route('**/account/oauth/code', (route) => route.abort(), { times: 1 });
  await fillProfile(page, phone);
  const problem = page.getByRole('alert').filter({ hasText: 'No pudimos conectarnos' });
  await expect(problem).toBeInViewport();
  await expect(problem).toBeFocused();
  await page.getByRole('button', { name: 'Enviar código por SMS' }).click();
  await typeCode(page);
  await expect(page).toHaveURL(/\/cuenta$/);
  await expect(page.getByText('Celular y Google, 1 dispositivo')).toBeVisible();
  await page.getByRole('link', { name: /Ingreso y seguridad/ }).click();
  await expect(page.getByText(email)).toBeVisible();

  await signOut(page);
  await page.goto('/ingresar?next=/cuenta');
  await atProvider(page, 'Google', email);
  await expect(page).toHaveURL(/\/cuenta$/);
  await expect(page.getByRole('heading', { name: 'Ana Gutiérrez' })).toBeVisible();
});

test('Apple with a hidden email joins the account that phone already has', async ({ page }) => {
  const phone = newPhone();
  await page.goto('/ingresar?next=/cuenta');
  await page.getByLabel('Celular').fill(phone);
  await page.getByRole('button', { name: 'Enviar código', exact: true }).click();
  await typeCode(page);
  await page.getByLabel('Nombre').fill('Ana');
  await page.getByLabel('Apellido').fill('Rojas');
  await page.getByLabel(/Acepto los Términos/).check();
  // Signing up with the phone also confirms an address.
  await page.getByLabel('Correo', { exact: true }).fill(newEmail());
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Confirma tu correo' })).toBeVisible();
  await page.getByLabel('Código de 6 dígitos').fill((await page.getByText('Modo de prueba').locator('b').textContent())!);
  await page.getByRole('button', { name: 'Crear mi cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Ana Rojas' })).toBeVisible();
  await signOut(page);

  const email = newEmail();
  await page.goto('/ingresar?next=/cuenta');
  await atProvider(page, 'Apple', email, true);
  await expect(page.getByText('mantenemos tu correo oculto')).toBeVisible();
  await expect(page.getByLabel('Correo')).toHaveValue('Correo oculto por Apple');
  await fillProfile(page, phone);
  await typeCode(page);
  await expect(page.getByRole('heading', { name: 'Ya tienes una cuenta' })).toBeVisible();
  await expect(page.getByText(`Ana R., celular terminado en ${phone.slice(-4)}`)).toBeVisible();
  // Nothing is joined until the person says so.
  const joined = () => db.query('select 1 from public.fastpay_customer_identities i join public.fastpay_customers c on c.id=i.customer_id where c.phone_normalized=$1', [phone]);
  expect((await joined()).rows).toHaveLength(0);
  await page.getByRole('button', { name: 'Unir mis cuentas' }).click();
  await expect(page).toHaveURL(/\/cuenta$/);
  await expect(page.getByRole('heading', { name: 'Ana Rojas' })).toBeVisible();
  await expect(page.getByText('Celular y Apple, 1 dispositivo')).toBeVisible();
  expect((await joined()).rows).toHaveLength(1);

  // A second Apple account cannot take the place of the first one.
  await signOut(page);
  await age(phone);
  await page.goto('/ingresar?next=/cuenta');
  await atProvider(page, 'Apple', newEmail());
  await fillProfile(page, phone);
  await typeCode(page);
  await page.getByRole('button', { name: 'Unir mis cuentas' }).click();
  await expect(page.getByText('ya usa otra cuenta de Apple')).toBeVisible();
});

test('the same email as another buyer does not open their account', async ({ page }) => {
  const [phone, email] = [newPhone(), newEmail()];
  await db.query(
    `insert into public.fastpay_customers (first_name, last_name, phone_normalized, phone_verified_at, email, terms_version, terms_accepted_at)
     values ('Eva','Otra',$1,now(),$2,'e2e',now())`,
    [phone, email],
  );
  await page.goto('/ingresar?next=/cuenta');
  await atProvider(page, 'Google', email);
  await expect(page.getByRole('heading', { name: 'Completa tus datos' })).toBeVisible();
  expect((await page.request.get('/api/v1/account')).status()).toBe(401);
  // Nor can it be joined without proving the phone.
  const link = await page.request.post('/api/v1/account/oauth/link', { headers: { Origin: env.baseUrl }, data: {} });
  expect(link.status()).toBe(401);
  await page.getByLabel('Celular').fill(phone);
  await page.getByLabel(/Acepto los Términos/).check();
  await page.getByRole('button', { name: 'Enviar código por SMS' }).click();
  await expect(page.getByRole('heading', { name: 'Ingresa tu código' })).toBeVisible();
  expect((await page.request.post('/api/v1/account/oauth/link', { headers: { Origin: env.baseUrl }, data: {} })).status()).toBe(401);
});

test('the proof belongs to one phone and one use, and a deleted buyer starts again', async ({ page }) => {
  const [mine, theirs, email] = [newPhone(), newPhone(), newEmail()];
  for (const phone of [mine, theirs])
    await db.query(
      `insert into public.fastpay_customers (first_name, last_name, phone_normalized, phone_verified_at, terms_version, terms_accepted_at)
       values ('Ana','Rojas',$1,now(),'e2e',now())`, [phone]);
  const post = (path: string, data: object = {}) => page.request.post(`/api/v1/account/oauth/${path}`, { headers: { Origin: env.baseUrl }, data });
  const profile = { firstName: 'Ana', lastName: 'Rojas', acceptTerms: true, termsVersion: '2026-12-28', marketing: false };
  const prove = async (phone: string) => {
    const sent = await post('code', { ...profile, phone });
    expect(sent.status(), await sent.text()).toBe(200);
    return post('verify', { code: ((await sent.json()) as { testCode: string }).testCode });
  };
  await page.goto('/ingresar?next=/cuenta');
  await atProvider(page, 'Google', email);
  await expect(page.getByRole('heading', { name: 'Completa tus datos' })).toBeVisible();

  expect(await (await prove(mine)).json()).toMatchObject({ status: 'LINK_REQUIRED' });
  // Writing another phone after proving this one throws the proof away.
  expect((await post('code', { ...profile, phone: theirs })).status()).toBe(200);
  expect((await post('link')).status()).toBe(401);

  expect(await (await prove(mine)).json()).toMatchObject({ status: 'LINK_REQUIRED' });
  const both = await Promise.all([post('link'), post('link')]);
  expect(both.map((answer) => answer.status()).sort()).toEqual([200, 401]);
  const { rows } = await db.query<{ phone: string }>(
    'select c.phone_normalized as phone from public.fastpay_customer_identities i join public.fastpay_customers c on c.id=i.customer_id where i.email=$1', [email]);
  expect(rows).toEqual([{ phone: mine }]);

  // Deleted: the same Google account no longer opens it.
  await db.query(`update public.fastpay_customers set status='DELETED', deleted_at=now(), first_name=null, last_name=null, phone_normalized=null where phone_normalized=$1`, [mine]);
  await page.context().clearCookies();
  await page.goto('/ingresar?next=/cuenta');
  await atProvider(page, 'Google', email);
  await expect(page.getByRole('heading', { name: 'Completa tus datos' })).toBeVisible();
  await db.query("delete from public.fastpay_customers where id in (select customer_id from public.fastpay_customer_identities where email=$1)", [email]);
});

test('cancelling, reusing the answer or finishing in another browser opens nothing', async ({ page, browser }) => {
  await page.goto('/ingresar?next=/cuenta');
  await page.getByRole('link', { name: 'Continuar con Google' }).click();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByText('No se completó el ingreso con Google. Inténtalo otra vez o usa tu celular.')).toBeVisible();

  const email = newEmail();
  await page.getByRole('link', { name: 'Continuar con Google' }).click();
  const state = await page.locator('input[name=state]').inputValue();
  const nonce = await page.locator('input[name=nonce]').inputValue();
  const answer = (changes = {}) =>
    `/api/v1/account/oauth/google/callback?${new URLSearchParams({ state, nonce, code: 'simulated', email, firstName: 'Ana', lastName: 'G', ...changes }).toString()}`;

  // Someone sends their own answer to another person: that browser did not start it.
  const victim = await browser.newPage({ baseURL: env.baseUrl });
  await victim.goto(answer());
  await expect(victim.getByText('No se completó el ingreso con Google')).toBeVisible();
  await victim.close();

  // A nonce that is not the one we sent, and then the same trip again.
  await page.goto(answer({ nonce: 'x'.repeat(43) }));
  await expect(page.getByText('No se completó el ingreso con Google')).toBeVisible();
  await page.goto(answer());
  await expect(page.getByText('No se completó el ingreso con Google')).toBeVisible();
  const { rows } = await db.query('select 1 from public.fastpay_oauth_tickets where email=$1', [email]);
  expect(rows).toHaveLength(0);
});

test('Google from the checkout comes back to the checkout', async ({ page }) => {
  test.setTimeout(120_000);
  const [phone, email] = [newPhone(), newEmail()];
  await page.goto(`/menu/${env.tenantCode}/${env.branchCode}`);
  const choose = page.getByRole('button', { name: /^Elegir Coca-Cola/ }).first();
  await expect(choose).toBeEnabled({ timeout: 30_000 });
  await choose.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Agregar Coca-Cola · Personal al pedido' }).click();
  await page.getByRole('button', { name: 'Ver mi pedido' }).click();
  await page.getByRole('dialog', { name: 'Tu pedido' }).getByRole('button', { name: /^Continuar/ }).click();
  const checkout = page.getByRole('dialog', { name: 'Confirma tu pedido' });
  await checkout.getByRole('radio', { name: /Retiro en la tienda/ }).check();
  await checkout.getByRole('button', { name: 'Ingresar' }).click();
  await atProvider(page, 'Google', email);
  await fillProfile(page, phone);
  await typeCode(page);

  await expect(checkout).toBeVisible({ timeout: 30_000 });
  await expect(checkout.getByRole('heading', { name: 'Confirma tu pedido' })).toBeFocused();
  await expect(checkout.getByRole('radio', { name: /Retiro en la tienda/ })).toBeChecked();
  await expect(checkout.getByRole('textbox', { name: 'Nombre completo' })).toHaveValue('Ana Gutiérrez');
  await expect(checkout.getByRole('textbox', { name: /Celular/ })).toHaveValue(phone);
  await expect(checkout.getByRole('button', { name: /^Pagar con QR/ })).toBeEnabled({ timeout: 20_000 });
});
