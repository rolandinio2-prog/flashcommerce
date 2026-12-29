import { createHash, randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

type Problem = {
  id: string; reason: string; deliveryId: string | null; codeLocked: boolean; order: { id: string; orderNumber: string };
  customer: { name: string; address: string }; driver: { name: string; phone: string | null; company: string | null };
};

/**
 * T7b «Problema»: the driver reports a problem with an order already picked up, Ops sees it with the
 * order (which is no longer on the board) and marks it as resolved. The order never changes.
 * Then the delivery code gets locked: management unlocks it, and closes the delivery as returned.
 */
test('driver problem: reported after the pickup, seen in Ops and resolved', async ({ page, request }) => {
  test.setTimeout(90_000);
  const fixture = await StaffFixture.open();
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;
  const driverIds: string[] = [];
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

    // Two temporary drivers: the one who carries the order and another one of the same branch.
    const newDriver = async (name: string) => {
      const code = `QAR${randomBytes(3).toString('hex').toUpperCase()}`;
      const { id } = (
        await db.query<{ id: string }>(
          `insert into public.delivery_drivers (tenant_id, code, display_name, phone, status, password_change_required)
           values ($1, $2, $3, '70000003', 'ACTIVE', false) returning id::text`,
          [tenantId, code, name],
        )
      ).rows[0];
      driverIds.push(id);
      await db.query(
        `insert into public.delivery_driver_branches (tenant_id, branch_id, driver_id, status) values ($1, $2, $3, 'DISABLED')`,
        [tenantId, branchId, id],
      );
      const bearer = randomBytes(32).toString('base64url');
      await db.query(
        `insert into public.delivery_driver_credentials (tenant_id, driver_id, token_hash, expires_at)
         values ($1, $2, $3, now() + interval '1 hour')`,
        [tenantId, id, createHash('sha256').update(bearer, 'utf8').digest('hex')],
      );
      return { id, headers: { Authorization: `Bearer ${bearer}` } };
    };
    const driver = await newDriver('Problema E2E');
    const other = await newDriver('Otro E2E');

    const session = await fixture.createManagerSession('PROBLEM');
    const staffHeaders = { Cookie: `${STAFF_SESSION_COOKIE}=${session.token}`, Origin: env.baseUrl };
    const courier = (path: string) => api(`/ops/courier${path}`);
    const clientCode = `E2E${randomBytes(3).toString('hex').toUpperCase()}`;
    const client = (await (
      await request.post(courier('/clients'), {
        headers: staffHeaders,
        data: { code: clientCode, name: `Problema ${clientCode}`, phone: '70000000', pickupAddress: 'Calle 1' },
      })
    ).json()) as { id: string };
    await request.put(courier('/rates'), {
      headers: staffHeaders,
      data: { courierClientId: client.id, pricingMode: 'DISTANCE', baseFee: 5, perKmFee: 0, minFee: 9 },
    });
    const created = await request.post(courier('/requests'), {
      headers: staffHeaders,
      data: {
        courierClientId: client.id, recipientName: 'Ana E2E', recipientPhone: '71111111', addressText: 'Av. Problema 1',
        latitude: point!.latitude, longitude: point!.longitude,
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { orderNumber } = (await created.json()) as { orderNumber: number };
    deliveryId = (
      await db.query<{ id: string }>(
        `select d.id::text from public.deliveries d join public.orders o on o.id = d.order_id
          where o.tenant_id = $1 and o.branch_id = $2 and o.order_number = $3`,
        [tenantId, branchId, orderNumber],
      )
    ).rows[0].id;

    // The driver accepted it, however far auto-dispatch had gone with it.
    await db.query(
      `update public.delivery_assignments set status = 'RELEASED', released_at = now(), release_reason = 'e2e problem test'
        where delivery_id = $1 and status in ('ASSIGNED', 'ACCEPTED')`,
      [deliveryId],
    );
    await db.query(
      `insert into public.delivery_assignments (tenant_id, branch_id, delivery_id, driver_id, assignment_number, status, assigned_at, accepted_at)
       select $1, $2, $3, $4, coalesce(max(assignment_number), 0) + 1, 'ACCEPTED', now(), now()
         from public.delivery_assignments where delivery_id = $3`,
      [tenantId, branchId, deliveryId, driver.id],
    );
    const setStatus = (status: string) => db.query(`update public.deliveries set status = $2 where id = $1`, [deliveryId, status]);
    await setStatus('ACCEPTED');
    await db.query(`update public.delivery_driver_branches set status = 'ENABLED' where driver_id = any($1::uuid[])`, [driverIds]);

    const report = (headers: Record<string, string>, reason: unknown) =>
      request.post(api(`/driver/deliveries/${deliveryId}/problem`), { headers, data: { reason } });
    const inOps = async () => {
      const response = await request.get(api('/ops/delivery-problems'), { headers: staffHeaders });
      expect(response.status(), await response.text()).toBe(200);
      return ((await response.json()) as { problems: Problem[] }).problems.filter((p) => Number(p.order.orderNumber) === Number(orderNumber));
    };
    const inApp = async () => {
      const response = await request.get(api('/driver/deliveries/active'), { headers: driver.headers });
      expect(response.status(), await response.text()).toBe(200);
      const { deliveries } = (await response.json()) as { deliveries: { delivery: { id: string }; problem: { reason: string } | null }[] };
      return deliveries.find((d) => d.delivery.id === deliveryId)!.problem;
    };

    // Before the pickup, without a session, with another driver or with an unknown reason: nothing is saved.
    expect((await report(driver.headers, 'ADDRESS')).status()).toBe(409);
    await setStatus('EN_ROUTE');
    expect((await report({}, 'ADDRESS')).status()).toBe(401);
    expect((await report(other.headers, 'ADDRESS')).status()).toBe(404);
    expect((await report(driver.headers, 'OTHER')).status()).toBe(400);
    expect((await request.get(api('/ops/delivery-problems'))).status()).toBe(401);
    expect(await inOps()).toHaveLength(0);
    expect(await inApp()).toBeNull();

    // Reported, and reported again with another reason: still one notice.
    expect((await report(driver.headers, 'NO_ANSWER')).status()).toBe(201);
    expect((await report(driver.headers, 'ADDRESS')).status()).toBe(201);
    const [problem, ...more] = await inOps();
    expect(more).toHaveLength(0);
    expect(problem).toMatchObject({
      reason: 'ADDRESS',
      customer: { name: 'Ana E2E', address: 'Av. Problema 1' },
      driver: { name: 'Problema E2E', phone: '70000003', company: null },
    });
    expect(await inApp()).toMatchObject({ reason: 'ADDRESS' });
    const history = (await (await request.get(api(`/ops/orders/${problem.order.id}/history`), { headers: staffHeaders })).json()) as {
      events: { type: string; driver: string | null }[];
    };
    expect(history.events).toContainEqual(expect.objectContaining({ type: 'PROBLEM_ADDRESS', driver: 'Problema E2E' }));

    // Ops shows it above the board. Another store may have left an older one, so the text is not assumed to be ours.
    await page.context().addCookies([{ name: STAFF_SESSION_COOKIE, value: session.token, url: env.baseUrl }]);
    await page.goto(`${env.baseUrl}/ops`);
    if ((await request.get(api('/ops/delivery-problems'), { headers: staffHeaders }).then((r) => r.json()) as { problems: Problem[] }).problems[0].id === problem.id) {
      await page.getByRole('button', { name: `Ver el problema del pedido #${orderNumber}` }).click();
      const panel = page.getByRole('dialog', { name: `Problema del pedido #${orderNumber}` });
      await expect(panel.getByText('Problema no encuentra la dirección')).toBeVisible();
      await expect(panel.getByRole('link', { name: 'Llamar a Ana' })).toHaveAttribute('href', 'tel:71111111');
      await panel.getByRole('button', { name: 'Ya lo resolví' }).click();
      await expect(page.getByText(`Marcaste como resuelto el problema del pedido #${orderNumber}.`)).toBeVisible();
    }

    // Resolved (twice is fine): it leaves Ops and the app, and the order is where it was.
    const resolve = (id: string, headers = staffHeaders) => request.post(api(`/ops/delivery-problems/${id}/resolve`), { headers, data: {} });
    expect((await resolve('00000000-0000-4000-8000-000000000000')).status()).toBe(404);
    expect((await resolve(problem.id)).status()).toBe(201);
    expect((await resolve(problem.id)).status()).toBe(201);
    expect(await inOps()).toHaveLength(0);
    expect(await inApp()).toBeNull();
    const state = await db.query<{ status: string }>(`select status from public.deliveries where id = $1`, [deliveryId]);
    expect(state.rows[0].status).toBe('EN_ROUTE');

    // A new one closes by itself when the delivery ends.
    expect((await report(driver.headers, 'INCIDENT')).status()).toBe(201);
    expect(await inOps()).toHaveLength(1);

    // A locked code shows too. The cashier cannot recover the delivery; management can.
    await setStatus('ARRIVED');
    await db.query(
      `insert into public.delivery_pod_challenges (tenant_id, branch_id, delivery_id) values ($1, $2, $3) on conflict do nothing`,
      [tenantId, branchId, deliveryId],
    );
    for (let failed = 1; failed <= 5; failed += 1)
      await db.query(
        `update public.delivery_pod_challenges
            set failed_attempts = $2::int, status = case when $2::int = 5 then 'LOCKED' else 'ACTIVE' end,
                locked_at = case when $2::int = 5 then now() end
          where delivery_id = $1`,
        [deliveryId, failed],
      );
    const cashier = await fixture.createManagerSession('PROBCASH', 'CASHIER');
    const recover = (action: string, token = session.token) =>
      request.post(api(`/ops/deliveries/${deliveryId}/${action}`), {
        headers: { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, Origin: env.baseUrl }, data: {},
      });
    expect((await inOps())[0]).toMatchObject({ reason: 'INCIDENT', deliveryId, codeLocked: true });
    await resolve((await inOps())[0].id);
    expect((await inOps())[0]).toMatchObject({ reason: 'CODE_LOCKED', deliveryId, codeLocked: true });
    expect((await recover('unlock-code', cashier.token)).status()).toBe(403);
    expect((await recover('returned', cashier.token)).status()).toBe(403);
    expect(await (await recover('unlock-code')).json()).toEqual({ changed: true });
    expect(await inOps()).toHaveLength(0);

    // Returned to the store: the open notice closes by itself and the order is cancelled.
    expect((await report(driver.headers, 'REFUSED')).status()).toBe(201);
    expect(await (await recover('returned')).json()).toEqual({ changed: true });
    expect(await (await recover('returned')).json()).toEqual({ changed: false });
    const ended = await db.query<{ status: string }>(`select status from public.orders where id = $1`, [problem.order.id]);
    expect(ended.rows[0].status).toBe('CANCELLED');
    const open = await db.query(`select 1 from public.delivery_problems where delivery_id = $1 and resolved_at is null`, [deliveryId]);
    expect(open.rows).toHaveLength(0);
  } finally {
    if (deliveryId) {
      await db.query(`delete from public.push_outbox where delivery_id = $1`, [deliveryId]);
      await db.query(
        `update public.delivery_assignments set status = 'RELEASED', released_at = now(), release_reason = 'e2e problem test'
          where delivery_id = $1 and status in ('ASSIGNED', 'ACCEPTED')`,
        [deliveryId],
      );
      await db.query(`update public.deliveries set status = 'CANCELLED' where id = $1 and status not in ('CANCELLED', 'FAILED')`, [deliveryId]);
    }
    if (driverIds.length) {
      // A delivery of another test that auto-dispatch gave to these drivers goes back to the queue.
      await db.query(
        `update public.deliveries d set status = 'WAITING_ASSIGNMENT'
          where d.status = 'ASSIGNED' and exists (select 1 from public.delivery_assignments a
                where a.delivery_id = d.id and a.driver_id = any($1::uuid[]) and a.status = 'ASSIGNED')`,
        [driverIds],
      );
      for (const table of ['push_outbox', 'delivery_assignments', 'delivery_driver_credentials', 'delivery_driver_branches'])
        await db.query(`delete from public.${table} where driver_id = any($1::uuid[])`, [driverIds]);
      await db.query(`delete from public.delivery_drivers where id = any($1::uuid[])`, [driverIds]);
    }
    await db.end();
    await fixture.dispose();
  }
});
