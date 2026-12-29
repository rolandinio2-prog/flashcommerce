import { randomBytes } from 'node:crypto';

import { expect, test, type APIRequestContext } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

/**
 * FastPay Envíos E1 (design/envios/PLAN.md): a store invites a driver by phone, the driver signs in with an SMS
 * code, accepts invitations from two fleets, works with one at a time and leaves one. The API under test needs
 * CUSTOMER_CODE_PROVIDER=simulated: it sends nothing and answers the code.
 */
const url = (path: string) => `${env.apiUrl}/api/v1${path}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

type Fleets = {
  activeDriverId: string | null;
  fleets: { driverId: string; name: string; kind: string }[];
  invitations: { id: string; fleetName: string }[];
};

test.beforeAll(async ({ request }) => {
  const status = await request.get(url('/driver/auth/phone/status'));
  const answer = status.ok() ? ((await status.json()) as { phoneSignIn?: boolean }) : null;
  test.skip(!answer?.phoneSignIn, 'The API runs without CUSTOMER_CODE_PROVIDER');
});

async function signIn(request: APIRequestContext, phone: string) {
  const sent = await request.post(url('/driver/auth/phone/code'), { data: { phone } });
  expect(sent.status(), await sent.text()).toBe(201);
  const { testCode } = (await sent.json()) as { testCode: string };
  const verified = await request.post(url('/driver/auth/phone/verify'), { data: { phone, code: testCode } });
  expect(verified.status(), await verified.text()).toBe(201);
  return ((await verified.json()) as { accessToken: string }).accessToken;
}

test('driver fleets: invite by phone, SMS sign-in, two fleets, one at a time', async ({ request, page, context }) => {
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  const fixture = await StaffFixture.open();
  const phone = `7${String(randomBytes(4).readUInt32BE() % 10_000_000).padStart(7, '0')}`;
  const last = `Flota${Date.now().toString(36)}`;
  try {
    const { token } = await fixture.createManagerSession('FLEET', 'ADMIN');
    const staff = { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, Origin: env.baseUrl };

    // 1. The store invites by phone: no code, no password.
    const invited = await request.post(url('/staff/drivers/invitations'), {
      headers: staff,
      data: { phone, firstName: 'Luis', lastName: last, payMode: 'FIXED_PER_DELIVERY', payValue: 12 },
    });
    expect(invited.status(), await invited.text()).toBe(201);
    const again = await request.post(url('/staff/drivers/invitations'), {
      headers: staff,
      data: { phone, firstName: 'Luis', lastName: last, payMode: 'NONE', payValue: 0 },
    });
    expect(again.status()).toBe(409);
    const bad = await request.post(url('/staff/drivers/invitations'), {
      headers: staff,
      data: { phone: '12345', firstName: 'Luis', lastName: last },
    });
    expect(bad.status()).toBe(400);

    // The store sees the invitation, resends it.
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    await page.goto('/admin?section=team&team=drivers');
    await expect(page.getByRole('button', { name: 'Invitar repartidor', exact: true })).toBeVisible({ timeout: 20_000 });
    const row = page.getByRole('row', { name: new RegExp(`Luis ${last}`) });
    await expect(row.getByText('Invitado')).toBeVisible({ timeout: 15_000 });
    await expect(row.getByText(`+591 ${phone[0]} ${phone.slice(1, 4)} ${phone.slice(4)}`)).toBeVisible();
    await row.getByRole('button', { name: `Reenviar la invitación a Luis ${last}` }).click();
    await expect(page.getByText(`Reenviamos la invitación a Luis ${last}.`)).toBeVisible();

    // A second fleet invites the same phone.
    const other = await db.query<{ tenant_id: string; branch_id: string }>(
      `select t.id::text as tenant_id, b.id::text as branch_id from public.tenants t
         join public.branches b on b.tenant_id = t.id and b.status = 'ACTIVE'
        where t.code = 'ROPA0001' order by b.code limit 1`,
    );
    test.skip(!other.rows[0], 'Staging needs the ROPA0001 store');
    await db.query(
      `insert into public.delivery_driver_invitations (tenant_id, branch_id, phone_normalized, first_name, last_name)
       values ($1::uuid, $2::uuid, $3, 'Luis', $4)`,
      [other.rows[0].tenant_id, other.rows[0].branch_id, phone, last],
    );

    // 2. A buyer's code does not open the driver app.
    const buyer = await request.post(url('/account/code'), { headers: { Origin: env.baseUrl }, data: { phone } });
    if (buyer.ok()) {
      const { testCode } = (await buyer.json()) as { testCode: string };
      const refused = await request.post(url('/driver/auth/phone/verify'), { data: { phone, code: testCode } });
      expect(refused.status()).toBe(400);
      await db.query('update public.fastpay_phone_codes set created_at = created_at - interval \'2 minutes\' where phone_normalized = $1', [phone]);
    }

    // 3. The driver signs in with the phone and sees both invitations.
    const person = await signIn(request, phone);
    let view = (await (await request.get(url('/driver/fleets'), { headers: bearer(person) })).json()) as Fleets;
    expect(view.fleets).toEqual([]);
    expect(view.invitations).toHaveLength(2);
    for (const i of view.invitations) {
      const r = await request.post(url(`/driver/fleets/invitations/${i.id}/accept`), { headers: bearer(person) });
      expect(r.status(), await r.text()).toBe(201);
      view = (await r.json()) as Fleets;
    }
    expect(view.invitations).toEqual([]);
    expect(view.fleets).toHaveLength(2);
    const [a, b] = view.fleets;

    // A fleet cannot set a password for them: it would open the bank account they share with the other fleet.
    const mine = await db.query<{ id: string }>(
      `select d.id::text from public.delivery_drivers d join public.delivery_driver_people p on p.id = d.person_id
        where p.phone_normalized = $1 and d.tenant_id <> $2::uuid`,
      [phone, other.rows[0].tenant_id],
    );
    const reset = await request.post(url(`/staff/drivers/${mine.rows[0].id}/reset-credentials`), { headers: staff, data: {} });
    expect(reset.status(), await reset.text()).toBe(409);

    // 4. One fleet at a time: starting the second ends the first one's session.
    const startA = await request.post(url(`/driver/fleets/${a.driverId}/start`), { headers: bearer(person) });
    expect(startA.status(), await startA.text()).toBe(201);
    const tokenA = ((await startA.json()) as { accessToken: string }).accessToken;
    expect((await request.get(url('/driver/me'), { headers: bearer(tokenA) })).status()).toBe(200);
    const startB = await request.post(url(`/driver/fleets/${b.driverId}/start`), { headers: bearer(person) });
    expect(startB.status(), await startB.text()).toBe(201);
    const tokenB = ((await startB.json()) as { accessToken: string }).accessToken;
    expect((await request.get(url('/driver/me'), { headers: bearer(tokenA) })).status()).toBe(401);
    expect((await request.get(url('/driver/me'), { headers: bearer(tokenB) })).status()).toBe(200);
    view = (await (await request.get(url('/driver/fleets'), { headers: bearer(person) })).json()) as Fleets;
    expect(view.activeDriverId).toBe(b.driverId);

    // The person session is not a fleet session, nor the other way round.
    expect((await request.get(url('/driver/me'), { headers: bearer(person) })).status()).toBe(401);
    expect((await request.get(url('/driver/fleets'), { headers: bearer(tokenB) })).status()).toBe(401);

    // 5. Leaving a fleet; the store's list shows the driver who joined.
    const left = await request.post(url(`/driver/fleets/${b.driverId}/leave`), { headers: bearer(person) });
    expect(left.status(), await left.text()).toBe(201);
    view = (await left.json()) as Fleets;
    expect(view.fleets.map((f) => f.driverId)).toEqual([a.driverId]);
    expect((await request.get(url('/driver/me'), { headers: bearer(tokenB) })).status()).toBe(401);

    // 6. Signing out closes the person's session.
    expect((await request.post(url('/driver/fleets/logout'), { headers: bearer(person) })).status()).toBe(201);
    expect((await request.get(url('/driver/fleets'), { headers: bearer(person) })).status()).toBe(401);
  } finally {
    const people = await db.query<{ id: string }>('select id::text from public.delivery_driver_people where phone_normalized = $1', [phone]);
    const ids = people.rows.map((r) => r.id);
    await db.query('delete from public.delivery_driver_invitations where phone_normalized = $1', [phone]);
    await db.query('update public.delivery_driver_people set active_driver_id = null where id = any($1::uuid[])', [ids]);
    await db.query('delete from public.delivery_drivers where person_id = any($1::uuid[])', [ids]);
    await db.query('delete from public.delivery_driver_people where id = any($1::uuid[])', [ids]);
    for (const table of ['fastpay_customers', 'fastpay_phone_codes', 'fastpay_phone_locks', 'fastpay_signup_tickets'])
      await db.query(`delete from public.${table} where phone_normalized = $1`, [phone]);
    await db.query('delete from public.customer_accounts where phone_normalized = $1 or phone_normalized = $2', [phone, `591${phone}`]);
    await db.end();
    await fixture.dispose();
  }
});
