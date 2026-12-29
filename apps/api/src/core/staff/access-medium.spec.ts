import type { ExecutionContext } from '@nestjs/common';
import { randomBytes, scryptSync } from 'node:crypto';

import type { DatabaseService } from '../database/database.service';
import { DriverAuthService } from '../../delivery/driver-auth.service';
import type { AuthenticatedDriverContext } from '../../delivery/driver-access.guard';
import { LiveYoutubeService, signState } from '../../live/live-youtube.service';
import type { LiveFollowsService } from '../../live/live-follows.service';
import { StaffService } from './staff.service';
import { StaffSessionGuard } from './staff-session.guard';
import type { StaffSessionPrincipal } from './staff.types';

const hash = (password: string) => {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64url')}$${scryptSync(password, salt, 64).toString('base64url')}`;
};
const OLD = 'Anterior-123';
const NEXT = 'Nueva-clave-456';

/** Answers the queries of a password change and keeps what was written. */
function fakeDb(required: boolean, attempts = 1) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const query = (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (sql.includes('insert into public.password_login_attempts'))
      return Promise.resolve({ rows: [{ attempts, seconds: 60 }] });
    if (sql.includes('select password_hash'))
      return Promise.resolve({
        rows: [
          { password_hash: hash(OLD), password_change_required: required },
        ],
      });
    if (sql.includes('update public.staff_users u'))
      return Promise.resolve({
        rows: [{ id: 'x', user_code: 'U', first_name: 'A', last_name: 'B' }],
      });
    return Promise.resolve({ rows: [] });
  };
  const db = {
    query,
    withTransaction: (work: (client: { query: typeof query }) => unknown) =>
      Promise.resolve(work({ query })),
  } as unknown as DatabaseService;
  const wrote = (table: string) =>
    calls.filter((c) => c.sql.includes(`update public.${table}`));
  return { db, calls, wrote };
}
const staffService = (db: DatabaseService) =>
  new (StaffService as unknown as new (...args: unknown[]) => StaffService)(
    db,
    db,
    db,
  );
const principal = (passwordChangeRequired: boolean) =>
  ({
    tenantId: 't',
    branchId: 'b1',
    userId: 'u',
    sessionId: 's',
    tenantCode: 'T1',
    userCode: 'ADM-ABC123',
    passwordChangeRequired,
  }) as StaffSessionPrincipal;

describe('password change', () => {
  const driver = (passwordChangeRequired: boolean) =>
    ({
      tenantId: 't',
      driverId: 'd',
      tenantCode: 'T1',
      driverCode: 'DRV1',
      passwordChangeRequired,
    }) as AuthenticatedDriverContext;
  const change = {
    staff_users: (db: DatabaseService, required: boolean, body: object) =>
      staffService(db).changePassword(principal(required), body),
    delivery_drivers: (db: DatabaseService, required: boolean, body: object) =>
      new DriverAuthService(db).changePassword(driver(required), body),
  };

  for (const table of ['staff_users', 'delivery_drivers'] as const) {
    it(`${table}: refuses a missing or wrong current password`, async () => {
      for (const currentPassword of [undefined, 'Otra-clave-1']) {
        const f = fakeDb(false);
        await expect(
          change[table](f.db, false, { currentPassword, newPassword: NEXT }),
        ).rejects.toThrow('La contraseña actual no es correcta.');
        expect(f.wrote(table)).toHaveLength(0);
      }
    });

    it(`${table}: accepts the right one, and none for a temporary password`, async () => {
      const own = fakeDb(false);
      await change[table](own.db, false, {
        currentPassword: OLD,
        newPassword: NEXT,
      });
      expect(own.wrote(table)).toHaveLength(1);
      const temporary = fakeDb(true);
      await change[table](temporary.db, true, { newPassword: NEXT });
      expect(temporary.wrote(table)).toHaveLength(1);
    });

    it(`${table}: stops after too many tries`, async () => {
      const f = fakeDb(false, 11);
      await expect(
        change[table](f.db, false, { currentPassword: OLD, newPassword: NEXT }),
      ).rejects.toThrow('Demasiados intentos');
      expect(f.wrote(table)).toHaveLength(0);
    });
  }
});

describe('sessions closed with the password or the status', () => {
  it('reaches every branch, not only the one of the administrator', async () => {
    const reset = fakeDb(false);
    await staffService(reset.db).resetCredentials(principal(false), 'other');
    const off = fakeDb(false);
    await staffService(off.db).setUserStatus(
      principal(false),
      'other',
      'INACTIVE',
    );
    for (const f of [reset, off]) {
      const [closed] = f.wrote('staff_sessions');
      expect(closed.sql).not.toContain('branch_id');
      expect(closed.params).toEqual(['t', 'other', null]);
    }
  });

  it('keeps the session that changes its own password', async () => {
    const f = fakeDb(false);
    await staffService(f.db).changePassword(principal(false), {
      currentPassword: OLD,
      newPassword: NEXT,
    });
    expect(f.wrote('staff_sessions')[0].params).toEqual(['t', 'u', 's']);
  });
});

describe('staff writes', () => {
  const guard = new StaffSessionGuard({
    readSessionToken: () => 'token',
    resolveSession: () => Promise.resolve(principal(false)),
  } as unknown as StaffService);
  const run = (method: string, headers: Record<string, string>) =>
    guard.canActivate({
      switchToHttp: () => ({ getRequest: () => ({ method, headers }) }),
    } as unknown as ExecutionContext);
  const json = { 'content-type': 'application/json' };
  const origin = 'http://localhost:3000';

  it('accepts our page, a Bearer client and any read', async () => {
    await expect(run('POST', { ...json, origin })).resolves.toBe(true);
    await expect(
      run('POST', { ...json, authorization: 'Bearer x' }),
    ).resolves.toBe(true);
    await expect(run('GET', {})).resolves.toBe(true);
  });

  it('refuses another origin, no origin, a form and a cross-site request', async () => {
    for (const headers of [
      { ...json, origin: 'https://evil.example' },
      json,
      { origin, 'content-type': 'application/x-www-form-urlencoded' },
      { origin },
      { ...json, origin, 'sec-fetch-site': 'cross-site' },
    ] as Record<string, string>[])
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
        await expect(run(method, headers)).rejects.toThrow(
          'Origen de solicitud no permitido.',
        );
  });
});

describe('YouTube connection', () => {
  const env = process.env;
  const key = randomBytes(32);
  beforeAll(() => {
    process.env = {
      ...env,
      YOUTUBE_CLIENT_ID: 'id',
      YOUTUBE_CLIENT_SECRET: 'secret',
      YOUTUBE_REDIRECT_URI: 'https://example.test/cb',
      YOUTUBE_TOKEN_KEY: key.toString('base64'),
    };
  });
  afterAll(() => (process.env = env));

  it('never uses the code in a browser without the session that asked', async () => {
    const f = fakeDb(false);
    const youtube = new LiveYoutubeService(
      f.db,
      {} as unknown as LiveFollowsService,
    );
    const exchange = jest.fn().mockResolvedValue({ ok: false });
    youtube.api = { exchange } as unknown as LiveYoutubeService['api'];
    const attacker = principal(false);
    const q = { code: 'c', state: signState(key, attacker) };
    for (const browser of [null, { ...attacker, sessionId: 'victim' }])
      expect(await youtube.callback(q, browser)).toContain('youtube=session');
    expect(exchange).not.toHaveBeenCalled();
    expect(await youtube.callback(q, attacker)).toContain('youtube=error');
    expect(exchange).toHaveBeenCalledTimes(1);
  });
});
