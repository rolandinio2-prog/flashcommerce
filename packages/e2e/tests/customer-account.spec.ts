import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';

/**
 * Buyer account, stage 2: sessions of the FastPay customer (design/auth/PLAN.md). There is no sign-in yet,
 * so the test writes the customer and its sessions the way stage 3 will.
 */
const api = (path: string) => `${env.apiUrl}/api/v1/account${path}`;
// The API names the cookie by its own settings (`__Host-` when it runs with HTTPS, as staging does), which
// the test cannot see from its URL. Send the token under both names; the API reads only its own.
const COOKIES = ['__Host-fastpay_session', 'fastpay_session'];
const cookies = (token: string) => COOKIES.map((name) => `${name}=${token}`).join('; ');

class Buyers {
  private readonly ids: string[] = [];
  private constructor(readonly db: pg.Client) {}

  static async open() {
    const db = new pg.Client({ connectionString: env.databaseUrl });
    await db.connect();
    return new Buyers(db);
  }

  async create(firstName: string): Promise<string> {
    const id = randomUUID();
    const phone = `7${String(randomBytes(4).readUInt32BE() % 10_000_000).padStart(7, '0')}`;
    await this.db.query(
      `insert into public.fastpay_customers (id, first_name, last_name, phone_normalized, phone_verified_at, terms_version, terms_accepted_at)
       values ($1, $2, 'E2E', $3, now(), 'e2e', now())`,
      [id, firstName, phone],
    );
    this.ids.push(id);
    return id;
  }

  async session(customerId: string, device: string, expired = false) {
    const token = randomBytes(32).toString('base64url');
    const row = await this.db.query<{ id: string }>(
      `insert into public.fastpay_customer_sessions (customer_id, token_hash, device_label, created_at, expires_at)
       values ($1, $2, $3, now() - interval '31 days', now() + $4::interval) returning id`,
      [customerId, createHash('sha256').update(token).digest('hex'), device, expired ? '-1 minute' : '1 day'],
    );
    return { id: row.rows[0].id, headers: { Cookie: cookies(token), Origin: env.baseUrl } };
  }

  async close() {
    await this.db.query('delete from public.fastpay_customers where id = any($1::uuid[])', [this.ids]);
    await this.db.end();
  }
}

let buyers: Buyers;
test.beforeEach(async () => { buyers = await Buyers.open(); });
test.afterEach(async () => { await buyers.close(); });

test('a buyer sees their account and closes sessions, only their own', async ({ request }) => {
  const ana = await buyers.create('Ana');
  const luis = await buyers.create('Luis');
  const phone = await buyers.session(ana, 'App en Android');
  const laptop = await buyers.session(ana, 'Chrome en Windows');
  const tablet = await buyers.session(ana, 'Safari en iPad');
  const other = await buyers.session(luis, 'App en iPhone');

  const me = await request.get(api(''), { headers: phone.headers });
  expect(me.status(), await me.text()).toBe(200);
  expect(me.headers()['cache-control']).toBe('no-store');
  expect(await me.json()).toMatchObject({ firstName: 'Ana', lastName: 'E2E', email: null, marketing: false, methods: ['PHONE'] });

  const { sessions } = (await (await request.get(api('/sessions'), { headers: phone.headers })).json()) as {
    sessions: { id: string; device: string; current: boolean }[];
  };
  expect(sessions).toHaveLength(3);
  expect(sessions[0]).toMatchObject({ id: phone.id, device: 'App en Android', current: true });

  const foreign = await request.post(api(`/sessions/${other.id}/close`), { headers: phone.headers, data: {} });
  expect(await foreign.json()).toEqual({ closed: 0 });
  expect((await request.get(api(''), { headers: other.headers })).status()).toBe(200);

  expect(await (await request.post(api(`/sessions/${laptop.id}/close`), { headers: phone.headers, data: {} })).json()).toEqual({ closed: 1 });
  expect((await request.get(api(''), { headers: laptop.headers })).status()).toBe(401);

  expect(await (await request.post(api('/sessions/close-others'), { headers: phone.headers, data: {} })).json()).toEqual({ closed: 1 });
  expect((await request.get(api(''), { headers: tablet.headers })).status()).toBe(401);
  expect((await request.get(api(''), { headers: phone.headers })).status()).toBe(200);

  const logout = await request.post(api('/logout'), { headers: phone.headers, data: {} });
  expect(logout.status()).toBe(200);
  expect(logout.headers()['set-cookie']).toMatch(/^(__Host-)?fastpay_session=;/);
  expect((await request.get(api(''), { headers: phone.headers })).status()).toBe(401);
});

test('no session, an expired one, a deleted buyer or a foreign origin get nothing', async ({ request }) => {
  expect((await request.get(api(''))).status()).toBe(401);
  expect((await request.get(api(''), { headers: { Cookie: cookies('nope') } })).status()).toBe(401);

  const ana = await buyers.create('Ana');
  const old = await buyers.session(ana, 'App en Android', true);
  expect((await request.get(api(''), { headers: old.headers })).status()).toBe(401);

  const live = await buyers.session(ana, 'App en Android');
  const foreign = await request.post(api('/sessions/close-others'), {
    headers: { ...live.headers, Origin: 'https://example.com' }, data: {},
  });
  expect(foreign.status()).toBe(403);

  await buyers.db.query(
    `update public.fastpay_customers set status='DELETED', deleted_at=now(), first_name=null, last_name=null, phone_normalized=null where id=$1`,
    [ana],
  );
  expect((await request.get(api(''), { headers: live.headers })).status()).toBe(401);
});

test('the database refuses an unverified buyer, a repeated phone and personal data after deletion', async () => {
  const ana = await buyers.create('Ana');
  const { rows } = await buyers.db.query<{ phone: string }>('select phone_normalized as phone from public.fastpay_customers where id=$1', [ana]);
  const insert = (phone: string, verified: boolean) => buyers.db.query(
    `insert into public.fastpay_customers (first_name, last_name, phone_normalized, phone_verified_at, terms_version, terms_accepted_at)
     values ('Eva', 'E2E', $1, $2, 'e2e', now())`,
    [phone, verified ? new Date() : null],
  );
  await expect(insert('70000001', false)).rejects.toThrow(/fastpay_customers_active_check/);
  await expect(insert(rows[0].phone, true)).rejects.toThrow(/uq_fastpay_customers_phone/);
  await expect(buyers.db.query(`update public.fastpay_customers set status='DELETED', deleted_at=now() where id=$1`, [ana]))
    .rejects.toThrow(/fastpay_customers_deleted_check/);
});
