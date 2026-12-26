import { randomBytes } from 'node:crypto';

import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';

/**
 * Buyer account, stage 6: deleting it (design/auth/PLAN.md, skill fc-auth-seguridad §8).
 * The API under test needs CUSTOMER_CODE_PROVIDER=simulated.
 */
const url = (path: string) => `${env.apiUrl}/api/v1${path}`;
const ORIGIN = { Origin: env.baseUrl };
const PROFILE = { firstName: 'Ana', lastName: 'Rojas', email: '', marketing: true, acceptTerms: true, termsVersion: '2026-12-26' };

let db: pg.Client;
let phones: string[];
let made: string[];
let customers: string[];
let store: { tenant: string; branch: string };

test.beforeAll(async ({ request }) => {
  const status = await request.get(url('/account/status'));
  const answer = status.ok() ? ((await status.json()) as { phoneSignIn: boolean; channel?: string }) : null;
  test.skip(!answer?.phoneSignIn, 'The API runs without CUSTOMER_CODE_PROVIDER');
});
test.beforeEach(async () => {
  db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  phones = [];
  made = [];
  customers = [];
  const found = await db.query<{ tenant: string; branch: string }>(
    'select t.id::text as tenant, b.id::text as branch from public.tenants t join public.branches b on b.tenant_id=t.id where t.code=$1 and b.code=$2',
    [env.tenantCode, env.branchCode]);
  store = found.rows[0];
});
test.afterEach(async () => {
  await db.query("delete from public.live_sessions where title='E2E eliminar cuenta'");
  await db.query('delete from public.orders where order_number = any($1::bigint[])', [made]);
  await db.query("delete from public.table_reservations where reservation_code like 'E2EDEL%'");
  await db.query('delete from public.customer_accounts where phone_normalized = any($1)', [phones]);
  for (const table of ['fastpay_customers', 'fastpay_phone_codes', 'fastpay_phone_locks', 'fastpay_signup_tickets'])
    await db.query(`delete from public.${table} where phone_normalized = any($1)`, [phones]);
  await db.query('delete from public.fastpay_customers where id = any($1::uuid[])', [customers]);
  await db.end();
});

const newPhone = () => {
  const phone = `7${String(randomBytes(4).readUInt32BE() % 10_000_000).padStart(7, '0')}`;
  phones.push(phone);
  return phone;
};
const cookie = (response: APIResponse, part: string) =>
  response.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value.split(';')[0])
    .find((pair) => pair.split('=')[0].includes(part) && !pair.endsWith('=')) ?? '';
const post = (request: APIRequestContext, path: string, data: object = {}, Cookie = '') =>
  request.post(url(path), { headers: { ...ORIGIN, ...(Cookie ? { Cookie } : {}) }, data });
const errorCode = async (response: APIResponse) => ((await response.json()) as { code?: string }).code;
const blockers = async (request: APIRequestContext, Cookie: string) => {
  const response = await request.get(url('/account/deletion'), { headers: { Cookie } });
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { blockers: { kind: string; store: string; orderNumber: string | null }[] }).blockers;
};

/** Signs up, enters the test store and returns the session and that store's account. */
async function buyer(request: APIRequestContext) {
  const phone = newPhone();
  const { testCode } = (await (await post(request, '/account/code', { phone })).json()) as { testCode: string };
  const ticket = cookie(await post(request, '/account/code/verify', { phone, code: testCode }), 'signup');
  // The sign-up's address is confirmed with its own code when codes go by email.
  const email = `ana.${phone}@correo.com`;
  const sent = await post(request, '/account/signup/email-code', { email }, ticket);
  const emailCode = sent.ok() ? ((await sent.json()) as { testCode: string }).testCode : undefined;
  const session = cookie(await post(request, '/account/signup', { ...PROFILE, email, emailCode }, ticket), 'fastpay_session');
  const opened = await post(request, '/account/store-session', { tenantCode: env.tenantCode }, session);
  expect(await opened.json()).toEqual({ opened: true });
  const account = await db.query<{ id: string; customer: string }>(
    'select id::text, fastpay_customer_id::text as customer from public.customer_accounts where phone_normalized=$1', [phone]);
  customers.push(account.rows[0].customer);
  return { phone, session, accountId: account.rows[0].id, customerId: account.rows[0].customer };
}
async function order(values: { account?: string; phone: string; status?: string; payment?: string; type?: string; age?: string }) {
  const created = await db.query<{ id: string; order_number: string }>(
    `insert into public.orders (tenant_id, branch_id, order_type, status, payment_status, subtotal, total, customer_name, customer_phone,
                                customer_notes, delivery_address, customer_account_id, created_at)
     values ($1,$2,$3,$4,$5,40,40,'Ana Rojas',$6,'Timbre roto','Calle Libertad 310',$7,now()-$8::interval) returning id::text, order_number::text`,
    [store.tenant, store.branch, values.type ?? 'TAKEAWAY', values.status ?? 'COMPLETED', values.payment ?? 'PAID', values.phone, values.account ?? null, values.age ?? '1 hour']);
  made.push(created.rows[0].order_number);
  return created.rows[0];
}
const readOrder = async (id: string) =>
  (await db.query('select customer_name, customer_phone, customer_notes, delivery_address, customer_account_id, total::float8 from public.orders where id=$1', [id])).rows[0] as Record<string, unknown>;
const CLEAN = { customer_name: 'Cliente eliminado', customer_phone: null, customer_notes: null, delivery_address: null, customer_account_id: null, total: 40 };

test('deleting the account removes the buyer everywhere and keeps what the store sold', async ({ request }) => {
  const me = await buyer(request);
  const mine = await order({ account: me.accountId, phone: me.phone, type: 'DELIVERY' });
  const guest = await order({ phone: `+591 ${me.phone}` });
  const abandoned = await order({ account: me.accountId, phone: me.phone, status: 'PENDING', payment: 'PENDING', age: '2 days' });
  const someoneElse = await order({ phone: newPhone() });
  await db.query(
    `insert into public.deliveries (tenant_id, branch_id, order_id, zone_id, status, recipient_name, recipient_phone, address_text, address_reference, destination, quoted_delivery_fee)
     select $1,$2,$3,z.id,'DELIVERED','Ana Rojas',$4,'Calle Libertad 310','Portón verde',gis.ST_SetSRID(gis.ST_MakePoint(-63.18234,-17.78345),4326)::gis.geography,10
       from public.delivery_zones z where z.tenant_id=$1 limit 1`, [store.tenant, store.branch, mine.id, me.phone]);
  await db.query(
    `insert into public.table_reservations (tenant_id, branch_id, table_id, reservation_code, status, reserved_for, reserved_until, party_size, customer_name, customer_phone, customer_notes, cancelled_at)
     select $1,$2,d.id,'E2EDEL'||left(md5(random()::text),6),'CANCELLED',now()-interval '2 days',now()-interval '47 hours',2,'Ana Rojas',$3,'Cumpleaños',now() from public.dining_tables d where d.tenant_id=$1 limit 1`,
    [store.tenant, store.branch, me.phone]);
  const live = await db.query<{ id: string }>(
    "insert into public.live_sessions (tenant_id, branch_id, title, video_provider, video_url) values ($1,$2,'E2E eliminar cuenta','YOUTUBE','https://youtu.be/dQw4w9WgXcQ') returning id::text", [store.tenant, store.branch]);
  await db.query("insert into public.live_chat_messages (tenant_id, session_id, customer_account_id, author_name, body) values ($1,$2,$3,'Ana','Lo quiero')", [store.tenant, live.rows[0].id, me.accountId]);
  await db.query("insert into public.fastpay_customer_identities (customer_id, provider, subject, email) values ($1,'GOOGLE',$2,'ana@example.com')", [me.customerId, me.phone]);

  expect(await blockers(request, me.session)).toEqual([]);
  // A code to sign in does not delete.
  await db.query("update public.fastpay_phone_codes set created_at=created_at-interval '2 minutes' where phone_normalized=$1", [me.phone]);
  const login = (await (await post(request, '/account/code', { phone: me.phone })).json()) as { testCode: string };
  expect(await errorCode(await post(request, '/account/deletion', { code: login.testCode }, me.session))).toBe('CODE_EXPIRED');

  await db.query("update public.fastpay_phone_codes set created_at=created_at-interval '2 minutes' where phone_normalized=$1", [me.phone]);
  const sent = await post(request, '/account/deletion/code', { phone: someoneElse.id }, me.session);
  expect(sent.status(), await sent.text()).toBe(200);
  const { testCode } = (await sent.json()) as { testCode: string };
  const wrong = String((Number(testCode) + 1) % 1_000_000).padStart(6, '0');
  expect(await errorCode(await post(request, '/account/deletion', { code: wrong }, me.session))).toBe('CODE_WRONG');
  // Pressed twice: once is enough, and the second finds no account.
  const both = await Promise.all([1, 2].map(() => post(request, '/account/deletion', { code: testCode }, me.session)));
  expect(both.map((r) => r.status()).sort()[0]).toBe(200);
  expect(both.filter((r) => r.status() === 200)).toHaveLength(1);

  for (const id of [mine.id, guest.id, abandoned.id]) expect(await readOrder(id)).toEqual(CLEAN);
  expect(await readOrder(someoneElse.id)).toMatchObject({ customer_name: 'Ana Rojas', delivery_address: 'Calle Libertad 310' });
  const delivery = await db.query('select recipient_name, address_text, address_reference, gis.ST_X(destination::gis.geometry)::numeric(9,5)::text as x from public.deliveries where order_id=$1', [mine.id]);
  expect(delivery.rows[0]).toEqual({ recipient_name: 'Cliente eliminado', address_text: 'Dirección eliminada', address_reference: null, x: '-63.18000' });
  expect((await db.query("select customer_name, customer_notes from public.table_reservations where reservation_code like 'E2EDEL%'")).rows).toEqual([{ customer_name: 'Cliente eliminado', customer_notes: null }]);
  expect((await db.query('select author_name, customer_account_id from public.live_chat_messages where session_id=$1', [live.rows[0].id])).rows).toEqual([{ author_name: 'Cliente', customer_account_id: null }]);
  const customer = await db.query('select status, first_name, last_name, phone_normalized, email, marketing_accepted_at from public.fastpay_customers where id=$1', [me.customerId]);
  expect(customer.rows[0]).toEqual({ status: 'DELETED', first_name: null, last_name: null, phone_normalized: null, email: null, marketing_accepted_at: null });
  for (const [table, column] of [['fastpay_customer_identities', 'customer_id'], ['fastpay_customer_sessions', 'customer_id'], ['customer_accounts', 'fastpay_customer_id']])
    expect((await db.query(`select 1 from public.${table} where ${column}=$1`, [me.customerId])).rows, table).toEqual([]);

  // The session is over, and the same phone starts from nothing.
  expect((await request.get(url('/account'), { headers: { Cookie: me.session } })).status()).toBe(401);
  await db.query("update public.fastpay_phone_codes set created_at=created_at-interval '2 minutes' where phone_normalized=$1", [me.phone]);
  const again = (await (await post(request, '/account/code', { phone: me.phone })).json()) as { testCode: string };
  expect(await (await post(request, '/account/code/verify', { phone: me.phone, code: again.testCode })).json()).toEqual({ status: 'PROFILE_REQUIRED' });
});

test('an order, a refund, an auction or a reservation in progress prevents it', async ({ request }) => {
  const me = await buyer(request);
  const kinds = async () => (await blockers(request, me.session)).map((b) => b.kind);

  // The code was sent, and an order arrived before it was written: nothing is lost and the code still works.
  const sent = (await (await post(request, '/account/deletion/code', {}, me.session)).json()) as { testCode: string };
  const cooking = await order({ account: me.accountId, phone: me.phone, status: 'PREPARING' });
  expect(await blockers(request, me.session)).toMatchObject([{ kind: 'ORDER', orderNumber: cooking.order_number }]);
  const busy = await post(request, '/account/deletion', { code: sent.testCode }, me.session);
  expect(busy.status()).toBe(409);
  expect(await errorCode(busy)).toBe('ACCOUNT_BUSY');
  expect((await request.get(url('/account'), { headers: { Cookie: me.session } })).status()).toBe(200);
  expect((await readOrder(cooking.id)).customer_name).toBe('Ana Rojas');
  expect(await errorCode(await post(request, '/account/deletion/code', {}, me.session))).toBe('ACCOUNT_BUSY');

  // Paid and cancelled: first the store registers the refund, then FastPay transfers it.
  await db.query("update public.orders set status='CANCELLED' where id=$1", [cooking.id]);
  expect(await kinds()).toEqual([]);
  await db.query("insert into public.order_payments (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, paid_at, verified_at) values ($1,$2,$3,1,'QR','MOCK','PAID',40,now(),now())", [store.tenant, store.branch, cooking.id]);
  await db.query("insert into public.tenant_ledger_entries (tenant_id, order_id, kind, amount, sale_date) select $1,$2,'SALE',40,current_date where not exists (select 1 from public.tenant_ledger_entries where order_id=$2 and kind='SALE')", [store.tenant, cooking.id]);
  expect(await kinds()).toEqual(['REFUND']);
  await db.query(
    "insert into public.order_refunds (tenant_id, order_id, amount, reason, items, bank, account_type, account_number, holder_name, holder_document, refund_date) values ($1,$2,40,'Cancelado','[]','BCP','SAVINGS','123456789','Ana Rojas','1234567',current_date)",
    [store.tenant, cooking.id]);
  expect(await kinds()).toEqual(['REFUND']);
  await db.query('delete from public.order_refunds where order_id=$1', [cooking.id]);
  await db.query('delete from public.tenant_ledger_entries where order_id=$1', [cooking.id]);

  const live = await db.query<{ id: string }>(
    "insert into public.live_sessions (tenant_id, branch_id, title, video_provider, video_url) values ($1,$2,'E2E eliminar cuenta','YOUTUBE','https://youtu.be/dQw4w9WgXcQ') returning id::text", [store.tenant, store.branch]);
  const auction = await db.query<{ id: string }>(
    `insert into public.live_auctions (tenant_id, branch_id, session_id, product_id, start_price, min_increment, duration_seconds, status, started_at, ends_at)
     select $1,$2,$3,p.id,50,5,3600,'RUNNING',now(),now()+interval '1 hour' from public.products p where p.tenant_id=$1 limit 1 returning id::text`, [store.tenant, store.branch, live.rows[0].id]);
  expect(await kinds()).toEqual([]);
  await db.query("insert into public.live_auction_bids (tenant_id, auction_id, customer_account_id, bidder_name, amount) values ($1,$2,$3,'Ana',60)", [store.tenant, auction.rows[0].id, me.accountId]);
  expect(await kinds()).toEqual(['AUCTION']);
  await db.query("update public.live_auctions set status='CLOSED', outcome='PENDING_PAYMENT', winner_customer_account_id=$2 where id=$1", [auction.rows[0].id, me.accountId]);
  expect(await kinds()).toEqual(['AUCTION']);
  await db.query("update public.live_auctions set outcome='UNPAID' where id=$1", [auction.rows[0].id]);
  expect(await kinds()).toEqual([]);

  await db.query(
    `insert into public.table_reservations (tenant_id, branch_id, table_id, reservation_code, reserved_for, reserved_until, party_size, customer_name, customer_phone)
     select $1,$2,d.id,'E2EDEL'||left(md5(random()::text),6),now()+interval '300 days',now()+interval '300 days 90 minutes',2,'Ana Rojas',$3 from public.dining_tables d where d.tenant_id=$1 limit 1`,
    [store.tenant, store.branch, me.phone]);
  expect(await kinds()).toEqual(['RESERVATION']);
});

test('only the signed-in buyer can ask for it, from FastPay', async ({ request: signedIn, playwright }) => {
  const me = await buyer(signedIn);
  // Without the cookies the sign-up left.
  const request = await playwright.request.newContext();
  expect((await request.get(url('/account/deletion'))).status()).toBe(401);
  for (const path of ['/account/deletion', '/account/deletion/code']) {
    expect((await post(request, path, { code: '123456' })).status(), path).toBe(401);
    const foreign = await request.post(url(path), { headers: { Origin: 'https://example.com', Cookie: me.session }, data: { code: '123456' } });
    expect(foreign.status(), path).toBe(403);
  }
  expect((await request.get(url('/account'), { headers: { Cookie: me.session } })).status()).toBe(200);
  await request.dispose();
});

test('the buyer deletes the account from «Mi cuenta»', async ({ page, request }) => {
  const me = await buyer(request);
  const [name, value] = me.session.split('=');
  // Staging names it `__Host-…`, which is only accepted as secure; the browser still sends it to http://localhost.
  const url = name.startsWith('__Host-') ? env.baseUrl.replace(/^http:/, 'https:') : env.baseUrl;
  await page.context().addCookies([{ name, value, url }]);
  const cooking = await order({ account: me.accountId, phone: me.phone, status: 'PREPARING' });

  await page.goto('/cuenta');
  await page.evaluate(() => {
    localStorage.setItem('fp-live-person', '{"name":"Ana","phone":"70000000"}');
    localStorage.setItem('flashcommerce.checkoutDraft:v1:a:b', '{}');
    localStorage.setItem('flashcommerce.other', 'stays');
  });
  await page.getByRole('link', { name: 'Eliminar mi cuenta' }).click();
  await expect(page.getByText('Todavía no puedes eliminarla: tienes un pedido en curso.')).toBeVisible();
  await expect(page.getByText(`Pedido #${cooking.order_number} de`)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver seguimiento' })).toHaveAttribute('href', /^\/track\/.+/);
  await expect(page.getByRole('button', { name: 'Enviar código para eliminar' })).toHaveCount(0);

  // The code that signed up is recent: it must wait, and it is told so instead of asking for a code that does not exist.
  await db.query("update public.orders set status='COMPLETED' where id=$1", [cooking.id]);
  await db.query("update public.fastpay_phone_codes set closed_at=null, created_at=now()-interval '20 seconds' where phone_normalized=$1", [me.phone]);
  await page.reload();
  await page.getByRole('button', { name: 'Enviar código para eliminar' }).click();
  await expect(page.getByText(/Puedes pedir otro código en \d+ segundos/)).toBeVisible();

  await db.query("update public.fastpay_phone_codes set created_at=created_at-interval '2 minutes' where phone_normalized=$1", [me.phone]);
  await page.getByRole('button', { name: 'Enviar código para eliminar' }).click();
  await expect(page.getByRole('heading', { name: 'Confirma que eres tú' })).toBeVisible();
  // The account's address is verified, so the code goes there.
  await expect(page.getByText('Escribe el código que enviamos a tu correo. Al confirmarlo, se elimina tu cuenta.')).toBeVisible();
  // An order arrives meanwhile: the reason replaces the screen and takes the focus.
  await page.getByRole('button', { name: 'Volver a Eliminar mi cuenta' }).click();
  await db.query("update public.orders set status='PREPARING' where id=$1", [cooking.id]);
  await page.getByRole('button', { name: 'Enviar código para eliminar' }).click();
  await expect(page.getByText('Todavía no puedes eliminarla')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Eliminar mi cuenta' })).toBeFocused();
  await db.query("update public.orders set status='COMPLETED' where id=$1", [cooking.id]);
  await db.query("update public.fastpay_phone_codes set created_at=created_at-interval '2 minutes' where phone_normalized=$1", [me.phone]);
  await page.reload();
  await page.getByRole('button', { name: 'Enviar código para eliminar' }).click();
  await expect(page.getByRole('heading', { name: 'Confirma que eres tú' })).toBeVisible();
  // Going back and asking again returns to the code already sent.
  await page.getByRole('button', { name: 'Volver a Eliminar mi cuenta' }).click();
  await page.getByRole('button', { name: 'Enviar código para eliminar' }).click();
  const code = (await page.getByText('Modo de prueba').locator('b').textContent()) ?? '';
  const input = page.getByLabel('Código de 6 dígitos');
  await input.fill(String((Number(code) + 1) % 1_000_000).padStart(6, '0'));
  await page.getByRole('button', { name: 'Eliminar mi cuenta', exact: true }).click();
  await expect(page.getByText(/El código no coincide/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Conservar mi cuenta' })).toBeVisible();
  await input.fill(code);
  await page.getByRole('button', { name: 'Eliminar mi cuenta', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Eliminamos tu cuenta' })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /fp-live-person|checkoutDraft|\.other/.test(k)))).toEqual(['flashcommerce.other']);
  expect((await db.query('select status from public.fastpay_customers where id=$1', [me.customerId])).rows).toEqual([{ status: 'DELETED' }]);
  await page.getByRole('link', { name: 'Ir a Inicio' }).click();
  await expect(page).toHaveURL(/\/tiendas$/);
  await page.goto('/cuenta/eliminar');
  await expect(page).toHaveURL(/\/ingresar\?next=%2Fcuenta%2Feliminar$/);
});
