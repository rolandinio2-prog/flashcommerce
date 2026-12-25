import { randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

type Fleet = {
  scope: 'ALL' | 'BRANCH';
  bases: { code: string }[];
  drivers: { id: string; bases: string[]; shift: { state: string }; position: { latitude: number } | null }[];
  waiting: unknown[];
};

/**
 * FastPay Envíos E3 (design/envios/PLAN.md «E3, consola de flota»): the admin sees every base, a manager only
 * their branch, a cashier nothing. A driver on shift shows their last position; off shift there is none.
 */
test('fleet console: scope by role and position only on shift', async ({ request }) => {
  const fixture = await StaffFixture.open();
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  let driverId = '';
  let personId = '';
  try {
    const scope = await db.query<{ tenant_id: string; branch_id: string; branch_code: string }>(
      `select t.id::text tenant_id, b.id::text branch_id, b.code branch_code from public.tenants t
         join public.branches b on b.tenant_id = t.id where upper(t.code) = $1 and upper(b.code) = $2`,
      [env.tenantCode, env.branchCode],
    );
    const { tenant_id: tenantId, branch_id: branchId, branch_code: branchCode } = scope.rows[0];
    const activeBases = await db.query<{ n: number }>(
      `select count(*)::int n from public.branches where tenant_id = $1 and status = 'ACTIVE'`,
      [tenantId],
    );

    const code = `QAF${randomBytes(3).toString('hex').toUpperCase()}`;
    const created = await db.query<{ id: string; person_id: string }>(
      `insert into public.delivery_drivers (tenant_id, code, display_name, phone, status, password_change_required)
       values ($1, $2, $3, '70000004', 'ACTIVE', false) returning id::text, person_id::text`,
      [tenantId, code, `E2E Flota ${code}`],
    );
    driverId = created.rows[0].id;
    personId = created.rows[0].person_id;
    await db.query(
      `insert into public.delivery_driver_branches (tenant_id, branch_id, driver_id, status) values ($1, $2, $3, 'ENABLED')`,
      [tenantId, branchId, driverId],
    );

    const session = async (role: 'ADMIN' | 'MANAGER' | 'CASHIER') => {
      const { token } = await fixture.createManagerSession(`FLEET${role}`, role);
      return { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, Origin: env.baseUrl };
    };
    const fleetUrl = `${env.apiUrl}/api/v1/ops/fleet`;
    const mine = (fleet: Fleet) => fleet.drivers.find((d) => d.id === driverId);

    // Off shift: listed, without a position.
    const admin = await request.get(fleetUrl, { headers: await session('ADMIN') });
    expect(admin.status(), await admin.text()).toBe(200);
    let fleet = (await admin.json()) as Fleet;
    expect(fleet.scope).toBe('ALL');
    expect(fleet.bases.length).toBe(activeBases.rows[0].n);
    expect(mine(fleet)?.shift.state).toBe('OFF');
    expect(mine(fleet)?.position).toBeNull();
    expect(mine(fleet)?.bases).toEqual([branchCode]);

    // On shift (paused, so auto-dispatch cannot hand it a delivery from another test): the last position shows; the manager sees only their branch.
    await db.query(
      `insert into public.delivery_driver_shifts (tenant_id, person_id, driver_id, status, paused_at, last_latitude, last_longitude, last_location_at)
       values ($1, $2, $3, 'PAUSED', now(), -17.7634, -63.1972, now())`,
      [tenantId, personId, driverId],
    );
    const manager = await request.get(fleetUrl, { headers: await session('MANAGER') });
    expect(manager.status(), await manager.text()).toBe(200);
    fleet = (await manager.json()) as Fleet;
    expect(fleet.scope).toBe('BRANCH');
    expect(fleet.bases.map((b) => b.code)).toEqual([branchCode]);
    expect(mine(fleet)?.shift.state).toBe('PAUSED');
    expect(mine(fleet)?.position?.latitude).toBe(-17.7634);

    // A cashier never sees the fleet.
    const cashier = await request.get(fleetUrl, { headers: await session('CASHIER') });
    expect(cashier.status()).toBe(403);
  } finally {
    if (driverId) {
      await db.query('delete from public.delivery_driver_shifts where driver_id = $1', [driverId]);
      await db.query('delete from public.delivery_driver_branches where driver_id = $1', [driverId]);
      await db.query('delete from public.delivery_drivers where id = $1', [driverId]);
    }
    if (personId) await db.query('delete from public.delivery_driver_people where id = $1', [personId]);
    await db.end();
    await fixture.dispose();
  }
});
