import { createHash, randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

type Shift = { status: 'OFF' | 'ACTIVE' | 'PAUSED'; startedAt: string | null; closedForNoSignalAt: string | null };

/**
 * FastPay Envíos E2 (design/envios/PLAN.md «E2, turnos»): the driver starts, pauses, resumes and ends a shift;
 * only an ACTIVE shift makes them available to auto-dispatch; Ops sees the state; without a location for
 * 15 minutes the shift closes by itself and the last position is cleared.
 */
test('driver shifts: start, pause, Ops state and closing for lack of signal', async ({ request }) => {
  test.setTimeout(180_000);
  const fixture = await StaffFixture.open();
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  let driverId = '';
  let personId = '';
  try {
    const scope = await db.query<{ tenant_id: string; branch_id: string }>(
      `select t.id::text tenant_id, b.id::text branch_id from public.tenants t
         join public.branches b on b.tenant_id = t.id where upper(t.code) = $1 and upper(b.code) = $2`,
      [env.tenantCode, env.branchCode],
    );
    const { tenant_id: tenantId, branch_id: branchId } = scope.rows[0];

    const code = `QAS${randomBytes(3).toString('hex').toUpperCase()}`;
    const created = await db.query<{ id: string; person_id: string }>(
      `insert into public.delivery_drivers (tenant_id, code, display_name, phone, status, password_change_required)
       values ($1, $2, $3, '70000003', 'ACTIVE', false) returning id::text, person_id::text`,
      [tenantId, code, `E2E Turno ${code}`],
    );
    driverId = created.rows[0].id;
    personId = created.rows[0].person_id;
    // DISABLED while available, so auto-dispatch cannot give it a delivery left waiting by another test.
    await db.query(
      `insert into public.delivery_driver_branches (tenant_id, branch_id, driver_id, status) values ($1, $2, $3, 'DISABLED')`,
      [tenantId, branchId, driverId],
    );
    const bearer = randomBytes(32).toString('base64url');
    await db.query(
      `insert into public.delivery_driver_credentials (tenant_id, driver_id, token_hash, expires_at)
       values ($1, $2, $3, now() + interval '1 hour')`,
      [tenantId, driverId, createHash('sha256').update(bearer, 'utf8').digest('hex')],
    );
    const headers = { Authorization: `Bearer ${bearer}` };
    const api = (path: string) => `${env.apiUrl}/api/v1/driver${path}`;
    const available = async () =>
      (await db.query<{ ok: boolean }>('select public.delivery_driver_available_v1($1::uuid) as ok', [driverId])).rows[0].ok;
    const point = { latitude: -17.7634, longitude: -63.1972, accuracyMeters: 12 };

    let shift = (await (await request.get(api('/shift'), { headers })).json()) as Shift;
    expect(shift.status).toBe('OFF');
    expect(await available()).toBe(false);

    // «Empezar turno» needs the location.
    const noLocation = await request.post(api('/shift/start'), { headers, data: {} });
    expect(noLocation.status()).toBe(400);
    const started = await request.post(api('/shift/start'), { headers, data: { location: point } });
    expect(started.status(), await started.text()).toBe(201);
    shift = (await started.json()) as Shift;
    expect(shift.status).toBe('ACTIVE');
    expect(shift.startedAt).toBeTruthy();
    expect(await available()).toBe(true);

    // «Pausar»: no new deliveries.
    shift = (await (await request.post(api('/shift/pause'), { headers })).json()) as Shift;
    expect(shift.status).toBe('PAUSED');
    expect(await available()).toBe(false);

    // Ops › Envíos sees the paused driver.
    await db.query(`update public.delivery_driver_branches set status = 'ENABLED' where driver_id = $1`, [driverId]);
    const { token } = await fixture.createManagerSession('SHIFT');
    const staff = { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, Origin: env.baseUrl };
    const ops = await request.get(`${env.apiUrl}/api/v1/ops/delivery-drivers`, { headers: staff });
    expect(ops.status(), await ops.text()).toBe(200);
    const row = ((await ops.json()) as { drivers: { id: string; shift: { state: string } }[] }).drivers.find((d) => d.id === driverId);
    expect(row?.shift.state).toBe('PAUSED');
    await db.query(`update public.delivery_driver_branches set status = 'DISABLED' where driver_id = $1`, [driverId]);

    // «Seguir recibiendo envíos» and a position while waiting: only the last one is kept.
    shift = (await (await request.post(api('/shift/resume'), { headers })).json()) as Shift;
    expect(shift.status).toBe('ACTIVE');
    const ping = await request.post(api('/shift/location'), { headers, data: { ...point, latitude: -17.77 } });
    expect(ping.status(), await ping.text()).toBe(201);
    const kept = await db.query<{ n: number; lat: number }>(
      `select count(*)::int n, max(last_latitude) lat from public.delivery_driver_shifts where driver_id = $1`,
      [driverId],
    );
    expect(kept.rows[0]).toEqual({ n: 1, lat: -17.77 });

    // No location for 15 minutes: the watch (every minute) closes the shift and clears the position.
    await db.query(
      `update public.delivery_driver_shifts set last_seen_at = now() - interval '20 minutes' where driver_id = $1 and status <> 'ENDED'`,
      [driverId],
    );
    await expect
      .poll(async () => ((await (await request.get(api('/shift'), { headers })).json()) as Shift).status, { timeout: 90_000, intervals: [5_000] })
      .toBe('OFF');
    shift = (await (await request.get(api('/shift'), { headers })).json()) as Shift;
    expect(shift.closedForNoSignalAt).toBeTruthy();
    const closed = await db.query<{ end_reason: string; last_latitude: number | null }>(
      `select end_reason, last_latitude from public.delivery_driver_shifts where driver_id = $1 order by started_at desc limit 1`,
      [driverId],
    );
    expect(closed.rows[0]).toEqual({ end_reason: 'NO_SIGNAL', last_latitude: null });

    // A new shift and «Terminar turno».
    shift = (await (await request.post(api('/shift/start'), { headers, data: { location: point } })).json()) as Shift;
    expect(shift.status).toBe('ACTIVE');
    shift = (await (await request.post(api('/shift/end'), { headers })).json()) as Shift;
    expect(shift.status).toBe('OFF');
    expect(await available()).toBe(false);
  } finally {
    if (driverId) {
      await db.query('delete from public.delivery_driver_shifts where driver_id = $1', [driverId]);
      await db.query('delete from public.delivery_driver_credentials where driver_id = $1', [driverId]);
      await db.query('delete from public.delivery_driver_branches where driver_id = $1', [driverId]);
      await db.query('delete from public.delivery_drivers where id = $1', [driverId]);
    }
    if (personId) await db.query('delete from public.delivery_driver_people where id = $1', [personId]);
    await db.end();
    await fixture.dispose();
  }
});
