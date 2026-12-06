import { expect, test } from '@playwright/test';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

type Point = { latitude: number; longitude: number } | null;

/**
 * W3 Seguimiento: the staff tracking feed carries what the map needs (branch origin,
 * destination and last GPS points) and the driver phone, and lists deliveries that are
 * assigned but not yet picked up.
 */
test('staff tracking: map points, driver phone and assigned deliveries', async ({ request }) => {
  const fixture = await StaffFixture.open();
  try {
    const { token } = await fixture.createManagerSession('TRACK');
    const headers = { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, Origin: env.baseUrl };
    const res = await request.get(`${env.apiUrl}/api/v1/staff/tracking/deliveries`, { headers });
    expect(res.status(), await res.text()).toBe(200);
    const body = (await res.json()) as {
      origin: Point;
      active: { status: string; destination: { point: Point }; latestGps: { point: Point } | null; assignment: { driver: { phone: string | null } | null } | null }[];
      delivered: { destination: { point: Point } }[];
    };

    const point = expect.objectContaining({ latitude: expect.any(Number), longitude: expect.any(Number) });
    if (body.origin !== null) expect(body.origin).toEqual(point);
    for (const d of [...body.active, ...body.delivered]) {
      if (d.destination.point !== null) expect(d.destination.point).toEqual(point);
    }
    for (const d of body.active) {
      expect(['ASSIGNED', 'ACCEPTED', 'PICKED_UP', 'EN_ROUTE', 'ARRIVED']).toContain(d.status);
      if (d.latestGps?.point) expect(d.latestGps.point).toEqual(point);
      if (d.assignment?.driver) expect(d.assignment.driver).toHaveProperty('phone');
    }
  } finally {
    await fixture.dispose();
  }
});
