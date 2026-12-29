import { createHash, randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

/**
 * M2: a driver's phone registers its push token, operations assigns a delivery to that driver, and the
 * API records the "Nuevo envío asignado" notice (FLASH_PUSH_PROVIDER=simulated: nothing leaves the
 * server). Sign-out removes the token. Skipped where push is disabled.
 */
test('push: assigning a delivery notifies the driver phone', async ({ request }) => {
  const fixture = await StaffFixture.open();
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  let driverId = '';
  let deliveryId = '';
  try {
    const point = await fixture.deliveryZonePoint();
    test.skip(!point, 'branch has no active delivery zone');

    const scope = await db.query<{ tenant_id: string; branch_id: string }>(
      `select t.id::text tenant_id, b.id::text branch_id from public.tenants t
         join public.branches b on b.tenant_id = t.id where upper(t.code) = $1 and upper(b.code) = $2`,
      [env.tenantCode, env.branchCode],
    );
    const { tenant_id: tenantId, branch_id: branchId } = scope.rows[0];

    // A temporary ACTIVE driver enabled for the branch, with a bearer credential.
    const code = `QAP${randomBytes(3).toString('hex').toUpperCase()}`;
    driverId = (
      await db.query<{ id: string }>(
        `insert into public.delivery_drivers (tenant_id, code, display_name, phone, status, password_change_required)
         values ($1, $2, $3, '70000002', 'ACTIVE', false) returning id::text`,
        [tenantId, code, `E2E Push ${code}`],
      )
    ).rows[0].id;
    await db.query(
      // DISABLED until its phone is registered, so auto-dispatch cannot pick it before there is a device.
      `insert into public.delivery_driver_branches (tenant_id, branch_id, driver_id, status) values ($1, $2, $3, 'DISABLED')`,
      [tenantId, branchId, driverId],
    );
    const bearer = randomBytes(32).toString('base64url');
    await db.query(
      `insert into public.delivery_driver_credentials (tenant_id, driver_id, token_hash, expires_at)
       values ($1, $2, $3, now() + interval '1 hour')`,
      [tenantId, driverId, createHash('sha256').update(bearer, 'utf8').digest('hex')],
    );
    const driverHeaders = { Authorization: `Bearer ${bearer}` };
    const pushToken = `e2e-${randomBytes(24).toString('hex')}`;

    const bad = await request.post(`${env.apiUrl}/api/v1/driver/push-devices`, {
      headers: driverHeaders,
      data: { token: pushToken, platform: 'WINDOWS' },
    });
    expect(bad.status()).toBe(400);

    const registered = await request.post(`${env.apiUrl}/api/v1/driver/push-devices`, {
      headers: driverHeaders,
      data: { token: pushToken, platform: 'ANDROID' },
    });
    expect(registered.status(), await registered.text()).toBe(201);
    const reg = (await registered.json()) as { registered: boolean; pushEnabled: boolean };
    expect(reg.registered).toBe(true);
    test.skip(!reg.pushEnabled, 'FLASH_PUSH_PROVIDER is not set on this API');
    await db.query(
      `update public.delivery_driver_branches set status = 'ENABLED' where driver_id = $1 and branch_id = $2`,
      [driverId, branchId],
    );

    // A courier request waiting for a driver, assigned from Ops to the temporary driver.
    const { token } = await fixture.createManagerSession('PUSH');
    const staffHeaders = { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, Origin: env.baseUrl };
    const courier = (path: string) => `${env.apiUrl}/api/v1/ops/courier${path}`;
    const clientCode = `E2E${randomBytes(3).toString('hex').toUpperCase()}`;
    const client = (await (
      await request.post(courier('/clients'), {
        headers: staffHeaders,
        data: { code: clientCode, name: `Push ${clientCode}`, phone: '70000000', pickupAddress: 'Calle 1' },
      })
    ).json()) as { id: string };
    await request.put(courier('/rates'), {
      headers: staffHeaders,
      data: { courierClientId: client.id, pricingMode: 'DISTANCE', baseFee: 5, perKmFee: 0, minFee: 9 },
    });
    const created = await request.post(courier('/requests'), {
      headers: staffHeaders,
      data: {
        courierClientId: client.id,
        recipientName: 'Push E2E',
        recipientPhone: '71111111',
        addressText: 'Av. Push 1',
        latitude: point!.latitude,
        longitude: point!.longitude,
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { orderNumber } = (await created.json()) as { orderNumber: number };
    const delivery = await db.query<{ id: string; status: string }>(
      `select d.id::text, d.status from public.deliveries d join public.orders o on o.id = d.order_id
        where o.tenant_id = $1 and o.branch_id = $2 and o.order_number = $3`,
      [tenantId, branchId, orderNumber],
    );
    deliveryId = delivery.rows[0].id;
    // The idle test driver may be picked by the database auto-dispatch (for this request or one left
    // waiting by another test); if it is still free, Ops assigns this request to it.
    const activeOf = async () =>
      (
        await db.query<{ delivery_id: string }>(
          `select delivery_id::text from public.delivery_assignments where driver_id = $1 and status in ('ASSIGNED', 'ACCEPTED')`,
          [driverId],
        )
      ).rows[0]?.delivery_id;
    let assignedDelivery = await activeOf();
    const viaOps = !assignedDelivery;
    if (viaOps) {
      const assigned = await request.patch(`${env.apiUrl}/api/v1/ops/deliveries/${deliveryId}/assignment`, {
        headers: staffHeaders,
        data: { driverId },
      });
      expect(assigned.status(), await assigned.text()).toBe(200);
      assignedDelivery = deliveryId;
    }

    // The outbox sends it a few seconds after the commit, so wait for it.
    const sentFor = async (id: string) =>
      (
        await db.query<{ kind: string; title: string; status: string }>(
          `select m.kind, m.title, m.status from public.push_messages m join public.push_devices d on d.id = m.device_id
            where d.token = $1 and m.data->>'deliveryId' = $2`,
          [pushToken, id],
        )
      ).rows;
    await expect.poll(async () => (await sentFor(assignedDelivery!)).length, { timeout: 15_000 }).toBe(1);
    // Glanceable notice: the title carries the order number.
    const [sent] = await sentFor(assignedDelivery!);
    expect(sent).toMatchObject({ kind: 'DELIVERY_ASSIGNED', status: 'SENT' });
    expect(sent.title).toMatch(/^Nuevo envío asignado, pedido #\d+$/);

    // «Mi cuenta»: the session carries the plate (null when unset) and the branches the driver serves.
    const meResponse = await request.get(`${env.apiUrl}/api/v1/driver/me`, { headers: driverHeaders });
    expect(meResponse.status()).toBe(200);
    const me = (await meResponse.json()) as { tenant: { name: string }; driver: { vehiclePlate: string | null; branches: string[] } };
    const tenantName = await db.query<{ name: string }>(`select name from public.tenants where id = $1`, [tenantId]);
    expect(me.tenant.name).toBe(tenantName.rows[0].name);
    expect(me.driver).toHaveProperty('vehiclePlate');
    expect(Array.isArray(me.driver.branches) && me.driver.branches.length > 0).toBe(true);

    // The delivery list carries when each step happened («Asignado hace N min», «Recogido…», «Llegaste…»).
    const stepTimes = async () => {
      const response = await request.get(`${env.apiUrl}/api/v1/driver/deliveries/active`, { headers: driverHeaders });
      expect(response.status(), await response.text()).toBe(200);
      const { deliveries } = (await response.json()) as {
        deliveries: {
          delivery: { id: string };
          pickupAddress: string | null;
          assignment: { assignedAt: string; pickedUpAt: string | null; arrivedAt: string | null };
        }[];
      };
      const mine = deliveries.find((d) => d.delivery.id === assignedDelivery)!;
      // The driver sees the store's address; in a courier request the pickup is at the client, not at the store.
      const origin = await db.query<{ address: string | null }>(
        `select case when coalesce(d.pickup_address, d.pickup_phone, d.package_description) is null
                     then nullif(btrim(b.delivery_origin_address), '') end as address
           from public.deliveries d join public.branches b on b.id = d.branch_id and b.tenant_id = d.tenant_id
          where d.id = $1`,
        [assignedDelivery],
      );
      expect(mine.pickupAddress).toBe(origin.rows[0].address);
      return mine.assignment;
    };
    const before = await stepTimes();
    expect(Math.abs(Date.now() - Date.parse(before.assignedAt))).toBeLessThan(5 * 60_000);
    expect(before).toMatchObject({ pickedUpAt: null, arrivedAt: null });
    if (viaOps) {
      // A pickup by an earlier driver is ignored; one during this assignment counts.
      const addPickup = (at: string) =>
        db.query(
          `insert into public.delivery_events (tenant_id, branch_id, delivery_id, event_type, from_status, to_status, created_at)
           select d.tenant_id, d.branch_id, d.id, 'E2E_PICKED_UP', 'ACCEPTED', 'PICKED_UP', a.assigned_at + $2::interval
             from public.deliveries d join public.delivery_assignments a on a.delivery_id = d.id and a.driver_id = $3
            where d.id = $1`,
          [deliveryId, at, driverId],
        );
      await addPickup('-1 hour');
      expect((await stepTimes()).pickedUpAt).toBeNull();
      await addPickup('1 second');
      const after = await stepTimes();
      expect(Date.parse(after.pickedUpAt!) - Date.parse(after.assignedAt)).toBe(1000);
      expect(after.arrivedAt).toBeNull();
    }

    // The app's "Avisos" screen lists it once, with its order number, for this driver only.
    const noticesResponse = await request.get(`${env.apiUrl}/api/v1/driver/notices`, { headers: driverHeaders });
    expect(noticesResponse.status()).toBe(200);
    const { notices } = (await noticesResponse.json()) as {
      notices: { kind: string; title: string; deliveryId: string | null; orderNumber: number | null }[];
    };
    const forDelivery = notices.filter((n) => n.deliveryId === assignedDelivery);
    expect(forDelivery).toHaveLength(1);
    expect(forDelivery[0]).toMatchObject({ kind: 'DELIVERY_ASSIGNED', title: sent.title });
    expect(typeof forDelivery[0].orderNumber).toBe('number');
    expect((await request.get(`${env.apiUrl}/api/v1/driver/notices`)).status()).toBe(401);

    if (viaOps) {
      // Repeating the same assignment is a no-op and sends nothing more.
      await request.patch(`${env.apiUrl}/api/v1/ops/deliveries/${deliveryId}/assignment`, {
        headers: staffHeaders,
        data: { driverId },
      });
      await new Promise((r) => setTimeout(r, 5000));
      expect(await sentFor(deliveryId)).toHaveLength(1);
    }

    // Sign-out: the phone stops receiving this driver's notices.
    const removed = await request.delete(`${env.apiUrl}/api/v1/driver/push-devices`, {
      headers: driverHeaders,
      data: { token: pushToken },
    });
    expect(removed.status()).toBe(200);
    const device = await db.query<{ status: string }>(`select status from public.push_devices where token = $1`, [pushToken]);
    expect(device.rows[0].status).toBe('DISABLED');
  } finally {
    if (deliveryId) {
      await db.query(`delete from public.push_messages where data->>'deliveryId' = $1`, [deliveryId]);
      await db.query(`delete from public.push_outbox where delivery_id = $1`, [deliveryId]);
      // Keep the test request out of real dispatch.
      await db.query(`update public.delivery_assignments set status = 'RELEASED', released_at = now(), release_reason = 'e2e push test' where delivery_id = $1 and status in ('ASSIGNED', 'ACCEPTED')`, [deliveryId]);
      await db.query(`update public.deliveries set status = 'CANCELLED' where id = $1`, [deliveryId]);
    }
    if (driverId) {
      // A delivery from another test that auto-dispatch gave to this driver goes back to the queue.
      await db.query(
        `update public.deliveries d set status = 'WAITING_ASSIGNMENT'
          where d.status = 'ASSIGNED' and exists (select 1 from public.delivery_assignments a
                where a.delivery_id = d.id and a.driver_id = $1 and a.status = 'ASSIGNED')`,
        [driverId],
      );
      await db.query(`delete from public.push_messages m using public.push_devices d where d.id = m.device_id and d.driver_id = $1`, [driverId]);
      await db.query(`delete from public.push_outbox where driver_id = $1`, [driverId]);
      await db.query(`delete from public.delivery_assignments where driver_id = $1`, [driverId]);
      await db.query(`delete from public.delivery_driver_credentials where driver_id = $1`, [driverId]);
      await db.query(`delete from public.delivery_driver_branches where driver_id = $1`, [driverId]);
      await db.query(`delete from public.delivery_drivers where id = $1`, [driverId]); // push_devices cascade
    }
    await db.end();
    await fixture.dispose();
  }
});
