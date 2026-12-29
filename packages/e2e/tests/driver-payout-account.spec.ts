import { createHash, randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { platformApi, platformLogin, withOperator } from '../support/platform-fixture';

// The smallest valid PNG (1×1); the API only checks the image type.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * LQ4a: a driver sends the account where FastPay deposits what they earn, from the driver app.
 * The platform asks for a correction, the driver sends it again and the platform confirms it.
 */
test('driver payout account: send, correction, resend and confirmation', async ({ request }) => {
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  let driverId = '';
  try {
    const t = await db.query<{ id: string }>('select id::text from public.tenants where upper(code)=$1', [env.tenantCode]);
    const tenantId = t.rows[0].id;
    const code = `QAD${randomBytes(3).toString('hex').toUpperCase()}`;
    driverId = (
      await db.query<{ id: string }>(
        `insert into public.delivery_drivers (tenant_id, code, display_name, phone, status, password_change_required)
         values ($1,$2,$3,'70000003','ACTIVE',false) returning id::text`,
        [tenantId, code, `E2E Cuenta ${code}`],
      )
    ).rows[0].id;
    const bearer = randomBytes(32).toString('base64url');
    await db.query(
      `insert into public.delivery_driver_credentials (tenant_id, driver_id, token_hash, expires_at)
       values ($1,$2,$3, now() + interval '1 hour')`,
      [tenantId, driverId, createHash('sha256').update(bearer, 'utf8').digest('hex')],
    );
    const driver = { Authorization: `Bearer ${bearer}` };
    const api = (p: string) => `${env.apiUrl}/api/v1/driver/payout-account${p}`;

    const empty = await request.get(api(''), { headers: driver });
    expect(empty.status()).toBe(200);
    expect((await empty.json()).account).toBeNull();

    const photo = async () => {
      const r = await request.post(api('/documents'), { headers: { ...driver, 'Content-Type': 'image/png' }, data: PNG });
      expect(r.status(), await r.text()).toBe(201);
      return ((await r.json()) as { id: string }).id;
    };
    const front = await photo();
    const back = await photo();
    const form = {
      holderName: 'Rolando Soliz Vargas',
      holderDocument: '6382145',
      documentIssuedIn: 'Santa Cruz',
      bank: 'Banco Nacional de Bolivia',
      accountType: 'SAVINGS',
      accountNumber: '100045210482',
      frontDocumentId: front,
      backDocumentId: back,
    };
    const missing = await request.put(api(''), { headers: driver, data: { ...form, backDocumentId: '' } });
    expect(missing.status()).toBe(400);
    expect((await missing.json()).message).toBe('Toma la foto del reverso de tu carnet.');
    const sent = await request.put(api(''), { headers: driver, data: form });
    expect(sent.status(), await sent.text()).toBe(200);
    expect((await sent.json()).account.status).toBe('PENDING');
    const again = await request.put(api(''), { headers: driver, data: form });
    expect(again.status()).toBe(409);

    await withOperator(async ({ email, password }) => {
      const op = await platformLogin(request, email, password);
      const overview = await (await request.get(platformApi('/platform/payouts'), { headers: op })).json();
      const row = (overview.driverAccountsToReview as { driverId: string; accountNumber: string; submittedAt: string }[]).find((a) => a.driverId === driverId);
      expect(row?.accountNumber).toBe('100045210482');
      const img = await request.get(platformApi(`/platform/drivers/${driverId}/documents/${front}`), { headers: op });
      expect(img.status()).toBe(200);
      expect(img.headers()['content-type']).toBe('image/png');

      const fix = await request.post(platformApi(`/platform/drivers/${driverId}/bank-account/review`), {
        headers: op,
        data: { submittedAt: row?.submittedAt, decision: 'CORRECTION', field: 'BANK_ACCOUNT', reason: 'Al número le falta un dígito.' },
      });
      expect(fix.status(), await fix.text()).toBe(200);
      const seen = (await (await request.get(api(''), { headers: driver })).json()).account;
      expect(seen.status).toBe('CORRECTION');
      expect(seen.correction).toEqual({ field: 'BANK_ACCOUNT', reason: 'Al número le falta un dígito.' });

      const resent = await request.put(api(''), { headers: driver, data: { ...form, accountNumber: '1000452104821' } });
      expect(resent.status(), await resent.text()).toBe(200);
      // What was on screen before the driver sent it again no longer counts.
      const stale = await request.post(platformApi(`/platform/drivers/${driverId}/bank-account/review`), {
        headers: op,
        data: { submittedAt: row?.submittedAt, decision: 'CONFIRM' },
      });
      expect(stale.status()).toBe(409);
      const again = await (await request.get(platformApi('/platform/payouts'), { headers: op })).json();
      const current = (again.driverAccountsToReview as { driverId: string; submittedAt: string }[]).find((a) => a.driverId === driverId);
      const ok = await request.post(platformApi(`/platform/drivers/${driverId}/bank-account/review`), {
        headers: op,
        data: { submittedAt: current?.submittedAt, decision: 'CONFIRM' },
      });
      expect(ok.status()).toBe(200);
      const done = (await (await request.get(api(''), { headers: driver })).json()).account;
      expect(done).toMatchObject({ status: 'CONFIRMED', lastDigits: '4821', correction: null });
    });
  } finally {
    if (driverId) {
      await db.query('delete from public.driver_bank_accounts where driver_id=$1', [driverId]);
      await db.query('delete from public.delivery_driver_credentials where driver_id=$1', [driverId]);
      await db.query('delete from public.delivery_drivers where id=$1', [driverId]); // documents cascade
    }
    await db.end();
  }
});
