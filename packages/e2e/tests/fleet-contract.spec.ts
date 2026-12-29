import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

type FleetAdmin = {
  profile: { listed: boolean };
  tariff: { code: string; fee: number | string }[];
  requests: { id: string }[];
  clients: { id: string; tariffAccepted: boolean }[];
};

/**
 * FastPay Envíos E4 (design/envios/PLAN.md «E4, contrato tienda y flota»): the test tenant acts as the fleet.
 * It turns on the directory, sees a store's request, accepts it (the store becomes its courier client), and a
 * change to its zones asks the store to accept the new tariff. Cashier and manager cannot manage contracts.
 */
test('fleet contract: listed, request, accept, tariff change and roles', async ({ request }) => {
  const fixture = await StaffFixture.open();
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  let contractId = '';
  let createdProfile = false;
  let tenantId = '';
  let zone: { id: string; fee: string } | null = null;
  try {
    const scope = await db.query<{ tenant_id: string; branch_id: string }>(
      `select t.id::text tenant_id, b.id::text branch_id from public.tenants t
         join public.branches b on b.tenant_id = t.id where upper(t.code) = $1 and upper(b.code) = $2`,
      [env.tenantCode, env.branchCode],
    );
    tenantId = scope.rows[0].tenant_id;
    const branchId = scope.rows[0].branch_id;
    const store = await db.query<{ tenant_id: string; branch_id: string }>(
      `select b.tenant_id::text, b.id::text branch_id from public.branches b
        where b.tenant_id <> $1 and not exists (
          select 1 from public.delivery_fleet_contracts c where c.store_branch_id = b.id and c.status in ('REQUESTED', 'ACTIVE'))
        order by b.created_at limit 1`,
      [tenantId],
    );
    test.skip(!store.rows[0], 'Needs a second store in the test database.');
    const z = await db.query<{ id: string; fee: string }>(
      `select id::text, delivery_fee::text fee from public.delivery_zones
        where tenant_id = $1 and branch_id = $2 and status = 'ACTIVE' order by priority limit 1`,
      [tenantId, branchId],
    );
    test.skip(!z.rows[0], 'Needs an active delivery zone in the test branch.');
    zone = z.rows[0];
    const before = await db.query('select 1 from public.delivery_fleet_profiles where tenant_id = $1', [tenantId]);
    createdProfile = before.rowCount === 0;

    const session = async (role: 'ADMIN' | 'MANAGER' | 'CASHIER') => {
      const { token } = await fixture.createManagerSession(`CONTRACT${role}`, role);
      return { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, Origin: env.baseUrl };
    };
    const base = `${env.apiUrl}/api/v1/staff/fleet-contracts`;
    const admin = await session('ADMIN');

    // Turn on the directory.
    const listed = await request.put(`${base}/fleet/profile`, { headers: admin, data: { listed: true } });
    expect(listed.status(), await listed.text()).toBe(200);
    expect(((await listed.json()) as FleetAdmin).profile.listed).toBe(true);

    // E5: Liquidaciones knows the tenant is a fleet and reports today's carried deliveries.
    const settlements = await request.get(`${env.apiUrl}/api/v1/ops/settlements`, { headers: admin });
    expect(settlements.status(), await settlements.text()).toBe(200);
    const fleetDay = ((await settlements.json()) as { fleet: { isFleet: boolean; stores: unknown[]; fees: number } }).fleet;
    expect(fleetDay.isFleet).toBe(true);
    expect(Array.isArray(fleetDay.stores)).toBe(true);
    expect(typeof fleetDay.fees).toBe("number");

    // A store asks (inserted directly: the store side needs a second tenant session).
    const version = await db.query<{ v: number }>('select tariff_version v from public.delivery_fleet_profiles where tenant_id = $1', [tenantId]);
    const created = await db.query<{ id: string }>(
      `insert into public.delivery_fleet_contracts (store_tenant_id, store_branch_id, fleet_tenant_id, tariff, tariff_version, status)
       values ($1, $2, $3, '[]'::jsonb, $4, 'REQUESTED') returning id::text`,
      [store.rows[0].tenant_id, store.rows[0].branch_id, tenantId, version.rows[0].v],
    );
    contractId = created.rows[0].id;

    let fleet = (await (await request.get(`${base}/fleet`, { headers: admin })).json()) as FleetAdmin;
    expect(fleet.requests.map((r) => r.id)).toContain(contractId);

    // Manager and cashier cannot answer or manage.
    for (const role of ['MANAGER', 'CASHIER'] as const) {
      const denied = await request.post(`${base}/fleet/${contractId}/accept`, { headers: await session(role), data: {} });
      expect(denied.status()).toBe(403);
    }

    // Accept: the contract is active and the store is a courier client of the fleet.
    const accepted = await request.post(`${base}/fleet/${contractId}/accept`, { headers: admin, data: {} });
    expect(accepted.status(), await accepted.text()).toBe(201);
    const row = await db.query<{ status: string; courier_client_id: string | null }>(
      'select status, courier_client_id::text from public.delivery_fleet_contracts where id = $1',
      [contractId],
    );
    expect(row.rows[0].status).toBe('ACTIVE');
    expect(row.rows[0].courier_client_id).not.toBeNull();
    fleet = (await (await request.get(`${base}/fleet`, { headers: admin })).json()) as FleetAdmin;
    expect(fleet.clients.find((c) => c.id === contractId)?.tariffAccepted).toBe(true);

    // A second answer finds nothing pending.
    expect((await request.post(`${base}/fleet/${contractId}/reject`, { headers: admin, data: {} })).status()).toBe(404);

    // Changing a zone fee is a new tariff: the store must accept it again.
    await db.query('update public.delivery_zones set delivery_fee = delivery_fee + 1 where id = $1', [zone.id]);
    fleet = (await (await request.get(`${base}/fleet`, { headers: admin })).json()) as FleetAdmin;
    expect(fleet.clients.find((c) => c.id === contractId)?.tariffAccepted).toBe(false);
  } finally {
    if (zone) await db.query('update public.delivery_zones set delivery_fee = $2::numeric where id = $1', [zone.id, zone.fee]);
    if (contractId) {
      const cc = await db.query<{ id: string | null }>('select courier_client_id::text id from public.delivery_fleet_contracts where id = $1', [contractId]);
      await db.query('delete from public.delivery_fleet_contracts where id = $1', [contractId]);
      if (cc.rows[0]?.id) await db.query('delete from public.courier_clients where id = $1', [cc.rows[0].id]);
    }
    if (createdProfile && tenantId) await db.query('delete from public.delivery_fleet_profiles where tenant_id = $1', [tenantId]);
    await db.end();
    await fixture.dispose();
  }
});
