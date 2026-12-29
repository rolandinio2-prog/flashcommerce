import type { ConfigService } from '@nestjs/config';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DriverAuthService } from '../../delivery/driver-auth.service';
import { PlatformAuthService } from '../../platform/platform-auth.service';
import { hashPassword } from '../../platform/platform-credentials';
import type { DatabaseService } from '../database/database.service';
import { StaffDriverService } from '../staff/staff-driver.service';
import { StaffService } from '../staff/staff.service';
import type { StaffSessionPrincipal } from '../staff/staff.types';
import { MAX_PASSWORD_ATTEMPTS } from './password-attempts';

const PASSWORD = 'correcta1234';
const encoded = hashPassword(PASSWORD);

function setup(opts: { attempts?: number; account?: object } = {}) {
  const calls: { sql: string; params: unknown[]; inTransaction: boolean }[] =
    [];
  const run =
    (inTransaction: boolean) =>
    (text: string, params: unknown[] = []) => {
      const sql = text.replace(/\s+/g, ' ').trim();
      calls.push({ sql, params, inTransaction });
      let rows: unknown[] = [];
      if (sql.startsWith('insert into public.password_login_attempts'))
        rows = [{ attempts: opts.attempts ?? 1, seconds: 841 }];
      else if (sql.startsWith('select') && opts.account) rows = [opts.account];
      else if (sql.startsWith('insert')) rows = [{ id: 'session' }];
      return Promise.resolve({ rows, rowCount: rows.length });
    };
  const db = {
    query: run(false),
    withTransaction: (work: (c: unknown) => unknown) =>
      work({ query: run(true) }),
  } as unknown as DatabaseService;
  const config = {} as ConfigService;
  const signIn = {
    staff: (password: string, branchCode = 'B1') =>
      new StaffService(db, config).login({
        tenantCode: 'TIENDA',
        branchCode,
        userCode: 'CAJ-740076',
        password,
      }),
    driver: (password: string) =>
      new DriverAuthService(db).login({
        tenantCode: 'TIENDA',
        driverCode: 'DRV-1',
        password,
      }),
    platform: (password: string) =>
      new PlatformAuthService(db, config).login({
        email: 'operador@example.com',
        password,
      }),
  };
  const counted = () =>
    calls.filter((c) =>
      c.sql.startsWith('insert into public.password_login_attempts'),
    );
  const cleared = () =>
    calls.some((c) =>
      c.sql.startsWith('delete from public.password_login_attempts'),
    );
  return { db, calls, signIn, counted, cleared };
}

const account = {
  id: 'user',
  password_hash: encoded,
  user_status: 'ACTIVE',
  branch_user_status: 'ACTIVE',
  status: 'ACTIVE',
};

describe.each(['staff', 'driver', 'platform'] as const)(
  'password sign-in of %s',
  (kind) => {
    it('refuses a locked account even with the right password, without reading it', async () => {
      const t = setup({ attempts: MAX_PASSWORD_ATTEMPTS + 1, account });
      await expect(t.signIn[kind](PASSWORD)).rejects.toMatchObject({
        status: 429,
        response: { code: 'PASSWORD_LOCKED', retryAfterSeconds: 841 },
      });
      expect(t.calls).toHaveLength(1);
    });

    it('keeps the count of a wrong password, outside the transaction that rolls back', async () => {
      const t = setup({ account });
      await expect(t.signIn[kind]('incorrecta1')).rejects.toMatchObject({
        status: 401,
      });
      expect(t.counted()).toHaveLength(1);
      expect(t.counted()[0].inTransaction).toBe(false);
      expect(t.cleared()).toBe(false);
    });

    it('counts an account that does not exist the same way', async () => {
      const t = setup();
      await expect(t.signIn[kind](PASSWORD)).rejects.toMatchObject({
        status: 401,
      });
      expect(t.counted()).toHaveLength(1);
    });

    it('starts again after the right password and stores no account in clear', async () => {
      const t = setup({ account, attempts: MAX_PASSWORD_ATTEMPTS });
      await t.signIn[kind](PASSWORD);
      expect(t.cleared()).toBe(true);
      expect(t.counted()[0].params[0]).toMatch(/^[0-9a-f]{64}$/);
    });
  },
);

it('counts a staff user once for all the branches: the password is the same', async () => {
  const t = setup();
  await expect(t.signIn.staff(PASSWORD, 'B1')).rejects.toBeDefined();
  await expect(t.signIn.staff(PASSWORD, 'B2')).rejects.toBeDefined();
  const [a, b] = t.counted();
  expect(a.params[0]).toBe(b.params[0]);
});

describe('a driver who proved their phone', () => {
  const store = { tenantId: 't', branchId: 'b' } as StaffSessionPrincipal;

  it('gets no password from a fleet, and their sessions stay', async () => {
    const t = setup({
      account: { id: 'd', code: 'DRV-1', signs_in_by_phone: true },
    });
    await expect(
      new StaffDriverService(t.db).resetDriverCredentials(store, 'd'),
    ).rejects.toMatchObject({ status: 409 });
    expect(t.calls.some((c) => c.sql.startsWith('update'))).toBe(false);
  });

  it('is not found by the password sign-in', async () => {
    const t = setup();
    await expect(t.signIn.driver(PASSWORD)).rejects.toMatchObject({
      status: 401,
    });
    expect(t.calls[1].sql).toContain('person.phone_normalized is null');
  });
});

it('every public table is created with RLS or gets it in a later migration', () => {
  const dir = join(__dirname, '../../../../../supabase/migrations');
  const sql = readdirSync(dir)
    .sort()
    .map((f) => readFileSync(join(dir, f), 'utf8'))
    .join('\n')
    .replace(/--.*$/gm, '')
    .toLowerCase();
  const created = [
    ...sql.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)/g),
  ].map((m) => m[1]);
  const secured = new Set(
    [
      ...sql.matchAll(
        /alter table (?:only )?(?:public\.)?(\w+)\s+enable row level security/g,
      ),
    ].map((m) => m[1]),
  );
  expect(created.length).toBeGreaterThan(50);
  expect(created.filter((name) => !secured.has(name))).toEqual([]);
});
