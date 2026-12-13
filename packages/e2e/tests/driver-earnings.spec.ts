import { createHash, randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { platformApi, platformLogin, withOperator } from '../support/platform-fixture';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

const boDate = (days = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date(Date.now() + days * 86_400_000));

/**
 * LQ4b: a driver with a Bs 12 per delivery rule delivers two QR-paid orders and one with Bs 20 cash on
 * delivery that they do not hand in. When the platform opens yesterday's cut, FastPay records Bs 24 of
 * earnings (out of the business balance), takes the Bs 20 cash from them (credited to the business and
 * recorded as remitted) and the driver is due Bs 4.
 */
test('driver earnings: QR deliveries, cash taken at the cut and the deposit', async ({ request }) => {
  const fixture = await StaffFixture.open();
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  const orderIds: string[] = [];
  let driverId = '';
  try {
    const point = await fixture.deliveryZonePoint();
    test.skip(!point, 'branch has no active delivery zone');
    const { token } = await fixture.createManagerSession('EARN');
    const headers = { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, Origin: env.baseUrl };
    const courier = (p: string) => `${env.apiUrl}/api/v1/ops/courier${p}`;

    const code = `E2E${randomBytes(3).toString('hex').toUpperCase()}`;
    const client = (await (await request.post(courier('/clients'), { headers, data: { code, name: `Tienda ${code}` } })).json()) as { id: string };
    await request.put(courier('/rates'), { headers, data: { courierClientId: client.id, pricingMode: 'DISTANCE', baseFee: 0, perKmFee: 0, minFee: 10 } });
    driverId = await fixture.createPayoutDriver();
    const rule = await request.patch(courier(`/drivers/${driverId}/pay-rule`), { headers, data: { payMode: 'FIXED_PER_DELIVERY', payValue: 12 } });
    expect(rule.status(), await rule.text()).toBe(200);

    const order = async (name: string, collectAmount?: number) => {
      const res = await request.post(courier('/requests'), {
        headers,
        data: { courierClientId: client.id, recipientName: `${name} E2E`, recipientPhone: '71111111', addressText: 'Calle E2E 1', latitude: point!.latitude, longitude: point!.longitude, ...(collectAmount ? { collectAmount } : {}) },
      });
      expect(res.status(), await res.text()).toBe(201);
      return ((await res.json()) as { orderNumber: number }).orderNumber;
    };
    const qr = [await order('Ana'), await order('Beto')];
    const cash = await order('Caro', 20);
    for (const n of qr) {
      const o = await db.query<{ id: string; tenant_id: string; branch_id: string }>(
        `select id::text, tenant_id::text, branch_id::text from public.orders where tenant_id=(select tenant_id from public.delivery_drivers where id=$1) and order_number=$2`,
        [driverId, n],
      );
      const { id, tenant_id, branch_id } = o.rows[0];
      orderIds.push(id);
      // Paid with QR (as the BCP callback leaves it).
      await db.query(
        `insert into public.order_payments (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, currency, external_reference, paid_at, verified_at)
         values ($1,$2,$3,1,'QR','BCP_QR','PAID',50,'BOB',$4, now() - interval '1 day', now() - interval '1 day')`,
        [tenant_id, branch_id, id, `E2E-LQ4B-${n}`],
      );
      await fixture.completeDelivery(n, driverId);
    }
    await fixture.completeDelivery(cash, driverId, 20);
    // Everything happened yesterday, so yesterday's cut takes it.
    await db.query(`update public.delivery_assignments set assigned_at = assigned_at - interval '1 day', accepted_at = accepted_at - interval '1 day', completed_at = completed_at - interval '1 day' where driver_id=$1 and status='COMPLETED'`, [driverId]);
    await db.query(`update public.delivery_cash_collections set collected_at = collected_at - interval '1 day' where driver_id=$1`, [driverId]);

    // The driver sees the earnings before the cut, and the cash they owe.
    // The driver app signs in only active drivers (its branch stays DISABLED: no real dispatch).
    await db.query("update public.delivery_drivers set status='ACTIVE', password_change_required=false where id=$1", [driverId]);
    const bearer = randomBytes(32).toString('base64url');
    await db.query(
      `insert into public.delivery_driver_credentials (tenant_id, driver_id, token_hash, expires_at)
       select tenant_id, id, $2, now() + interval '1 hour' from public.delivery_drivers where id=$1`,
      [driverId, createHash('sha256').update(bearer, 'utf8').digest('hex')],
    );
    const before = await (await request.get(`${env.apiUrl}/api/v1/driver/payout-account/earnings`, { headers: { Authorization: `Bearer ${bearer}` } })).json();
    expect(before).toMatchObject({ earned: 24, owedCash: 20, nextDeposit: 4, rule: { mode: 'FIXED_PER_DELIVERY', value: 12 } });

    await withOperator(async ({ email, password }) => {
      const op = await platformLogin(request, email, password);
      const yesterday = boDate(-1);
      const res = await request.get(platformApi(`/platform/payouts?cutDate=${yesterday}`), { headers: op });
      expect(res.status(), await res.text()).toBe(200);
      const row = ((await res.json()).drivers as { driverId: string }[]).find((d) => d.driverId === driverId);
      // No confirmed account yet: the Bs 4 wait in «Sin depositar».
      expect(row).toMatchObject({ earnings: 24, cash: 20, amount: 4, owed: 0, state: 'NO_ACCOUNT' });

      // Idempotent: opening the day again records nothing twice.
      await request.get(platformApi(`/platform/payouts?cutDate=${yesterday}`), { headers: op });
      const entries = await db.query<{ kind: string; amount: string }>(
        'select kind, amount::text from public.driver_ledger_entries where driver_id=$1 order by kind, amount',
        [driverId],
      );
      expect(entries.rows).toEqual([
        { kind: 'CASH', amount: '-20.00' },
        { kind: 'EARNING', amount: '12.00' },
        { kind: 'EARNING', amount: '12.00' },
      ]);
      const business = await db.query<{ kind: string; total: string }>(
        `select t.kind, sum(t.amount)::text as total from public.tenant_ledger_entries t
           join public.driver_ledger_entries e on e.id=t.driver_entry_id where e.driver_id=$1 group by t.kind order by t.kind`,
        [driverId],
      );
      expect(business.rows).toEqual([
        { kind: 'DRIVER_CASH', total: '20.00' },
        { kind: 'DRIVER_PAY', total: '-24.00' },
      ]);
      // The cash counts as handed in: «Efectivo de conductores» no longer asks for it.
      const remitted = await db.query<{ notes: string }>('select notes from public.delivery_cash_settlements where driver_id=$1', [driverId]);
      expect(remitted.rows).toEqual([{ notes: 'Descontado del depósito de FastPay' }]);
      const pending = await request.get(courier('/cash/pending'), { headers });
      if (pending.ok()) expect(JSON.stringify(await pending.json())).not.toContain(driverId);
    });

    const after = await (await request.get(`${env.apiUrl}/api/v1/driver/payout-account/earnings`, { headers: { Authorization: `Bearer ${bearer}` } })).json();
    expect(after).toMatchObject({ earned: 4, owedCash: 0, nextDeposit: 4, cash: [] });
  } finally {
    if (driverId) {
      await db.query('delete from public.driver_ledger_entries where driver_id=$1', [driverId]); // business side cascades
      await db.query('delete from public.delivery_driver_credentials where driver_id=$1', [driverId]);
    }
    if (orderIds.length) {
      await db.query('delete from public.tenant_ledger_entries where order_id = any($1::uuid[])', [orderIds]);
      await db.query("delete from public.order_payments where order_id = any($1::uuid[]) and method='QR'", [orderIds]);
    }
    await db.end();
    await fixture.dispose();
  }
});
