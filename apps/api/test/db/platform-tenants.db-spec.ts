import type { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';

import { CatalogService } from '../../src/commerce/catalog/catalog.service';
import type { DatabaseService } from '../../src/core/database/database.service';
import { StaffService } from '../../src/core/staff/staff.service';
import { addDays, todayIn } from '../../src/platform/billing-rules';
import type { PlatformPrincipal } from '../../src/platform/platform-auth.service';
import { CustomDomainsService } from '../../src/platform/custom-domains.service';
import { PlatformBillingService } from '../../src/platform/platform-billing.service';
import { PlatformCommissionsService } from '../../src/platform/platform-commissions.service';
import { PlatformTenantsService } from '../../src/platform/platform-tenants.service';
import {
  isStoreOrigin,
  STORE_ADDRESS_COLUMNS,
  storeOrigin,
  type StoreAddress,
} from '../../src/platform/store-domains';
import { testDatabase } from './store';

let db: DatabaseService;
let staff: StaffService;
let tenants: PlatformTenantsService;
let billing: PlatformBillingService;
let actor: PlatformPrincipal;
let codes: string[];

beforeAll(() => {
  db = testDatabase();
  staff = new StaffService(db, {
    get: () => undefined,
  } as unknown as ConfigService);
  tenants = new PlatformTenantsService(db, staff);
  billing = new PlatformBillingService(db, new PlatformCommissionsService(db));
});
beforeEach(async () => {
  codes = [];
  const r = await db.query<{ id: string }>(
    `insert into public.platform_users (email, display_name, password_hash)
     values ($1, 'Operador', 'x') returning id::text`,
    [`${randomUUID()}@example.test`],
  );
  actor = { userId: r.rows[0].id } as PlatformPrincipal;
});
afterEach(async () => {
  for (const sql of [
    'delete from public.platform_audit_events where tenant_id in (select id from public.tenants where code = any($1::text[]))',
    'delete from public.tenants where code = any($1::text[])',
  ])
    await db.query(sql, [codes]);
  await db.query('delete from public.platform_users where id = $1::uuid', [
    actor.userId,
  ]);
});
afterAll(() => db.onModuleDestroy());

const newCode = () => {
  const code = `T${randomUUID().slice(0, 8).toUpperCase()}`;
  codes.push(code);
  return code;
};
const make = (code = newCode(), more: object = {}) =>
  tenants.create(actor, {
    code,
    name: `Negocio ${code}`,
    products: ['COMMERCE'],
    subdomain: code.toLowerCase(),
    admin: { firstName: 'Ana', lastName: 'Paz' },
    ...more,
  });
type Made = Awaited<ReturnType<typeof make>>;

const signIn = (t: Made) =>
  staff.login({
    tenantCode: t.code,
    branchCode: 'CENTRAL',
    userCode: t.initialAdmin!.userCode,
    password: t.initialAdmin!.temporaryPassword,
  });
const status = async (t: Made) => (await tenants.get(t.id)).status;
const actions = async (t: Made) =>
  (await tenants.get(t.id)).audit.map((e) => e.action);

/** One of the two gets it; the other is told so, never a server error. */
const expectOneWins = (results: PromiseSettledResult<unknown>[]) => {
  expect(results.map((r) => r.status).sort()).toEqual([
    'fulfilled',
    'rejected',
  ]);
  expect(results.find((r) => r.status === 'rejected')).toMatchObject({
    reason: { status: 409 },
  });
};

describe('creating a business', () => {
  it('leaves it ready: branch, products and an administrator who can sign in', async () => {
    const t = await make();
    expect(t).toMatchObject({
      status: 'ACTIVE',
      products: { COMMERCE: true, DELIVERY: false, LIVE: false },
      branches: [{ code: 'CENTRAL', timezone: 'America/La_Paz' }],
      adminError: null,
    });
    const { principal } = await signIn(t);
    expect(principal).toMatchObject({
      tenantId: t.id,
      role: 'ADMIN',
      passwordChangeRequired: true,
    });
    // The temporary password is shown once and never written down.
    const written = await db.query<{ row: string }>(
      `select to_jsonb(e)::text as row from public.platform_audit_events e where tenant_id = $1::uuid
       union all select to_jsonb(u)::text from public.staff_users u where tenant_id = $1::uuid`,
      [t.id],
    );
    for (const { row } of written.rows)
      expect(row).not.toContain(t.initialAdmin!.temporaryPassword);
  });

  it('is done once when the button is pressed twice', async () => {
    const code = newCode();
    expectOneWins(await Promise.allSettled([make(code), make(code)]));
    await expect(make(code.toLowerCase())).rejects.toMatchObject({
      status: 409,
    });
  });

  it('writes nothing when a field is wrong', async () => {
    const code = newCode();
    for (const more of [
      { products: [] },
      { products: ['OTRO'] },
      { admin: { firstName: 'Ana' } },
      { branchCode: 'a b' },
      { timezone: 'La Paz' },
    ])
      await expect(make(code, more)).rejects.toMatchObject({ status: 400 });
    const r = await db.query('select 1 from public.tenants where code = $1', [
      code,
    ]);
    expect(r.rowCount).toBe(0);
  });

  it('keeps the business when only the administrator fails, and adds one later', async () => {
    const t = await make(undefined, {
      admin: { firstName: 'Ana', lastName: 'Paz', email: 'no es correo' },
    });
    expect(t.initialAdmin).toBeNull();
    expect(t.adminError).toBeTruthy();
    const person = { firstName: 'Ana', lastName: 'Paz' };
    expectOneWins(
      await Promise.allSettled([
        tenants.createInitialAdmin(actor, t.id, person),
        tenants.createInitialAdmin(actor, t.id, person),
      ]),
    );
    const users = await db.query(
      'select 1 from public.staff_users where tenant_id = $1::uuid',
      [t.id],
    );
    expect(users.rowCount).toBe(1);
  });
});

describe('suspending a business', () => {
  const suspend = (t: Made, reason?: string) =>
    tenants.setStatus(actor, t.id, { status: 'SUSPENDED', reason });
  const subscribe = async (t: Made, days: number) => {
    await billing.assign(actor, t.id, { paidUntil: addDays(todayIn(), days) });
    await db.query(
      `update public.tenant_subscriptions set plan_code = 'TIENDA' where tenant_id = $1::uuid`,
      [t.id],
    );
  };
  const pay = (t: Made) =>
    billing.recordPayment(actor, t.id, {
      months: 12,
      amount: 100,
      method: 'CASH',
    });

  it('needs a reason, ends the open sessions and refuses the sign-in until it is active again', async () => {
    const t = await make();
    const neighbour = await make();
    const [session, other] = [await signIn(t), await signIn(neighbour)];
    await expect(suspend(t)).rejects.toMatchObject({ status: 400 });
    await suspend(t, 'Fraude');
    expect(await staff.resolveSession(session.token)).toBeNull();
    await expect(signIn(t)).rejects.toMatchObject({ status: 401 });
    expect(await staff.resolveSession(other.token)).not.toBeNull();
    await tenants.setStatus(actor, t.id, { status: 'ACTIVE' });
    expect(await staff.resolveSession(session.token)).toBeNull();
    await expect(signIn(t)).resolves.toMatchObject({
      principal: { billingOnly: false },
    });
  });

  it('for lack of payment lets the administrator in only to pay, and the payment lifts it', async () => {
    const t = await make();
    await subscribe(t, -60);
    await billing.suspendOverdue();
    expect(await status(t)).toBe('SUSPENDED');
    await expect(signIn(t)).resolves.toMatchObject({
      principal: { billingOnly: true },
    });
    await pay(t);
    expect(await status(t)).toBe('ACTIVE');
  });

  it('by an operator is not lifted by a payment', async () => {
    const t = await make();
    await subscribe(t, 10);
    await suspend(t, 'Fraude');
    await pay(t);
    expect(await status(t)).toBe('SUSPENDED');
  });

  it('by an operator counts even if it was already closed for lack of payment', async () => {
    const t = await make();
    await subscribe(t, -60);
    await billing.suspendOverdue();
    const session = await signIn(t);
    await suspend(t, 'Fraude');
    await suspend(t, 'Fraude');
    expect(
      (await actions(t)).filter((a) => a === 'TENANT_STATUS_CHANGED'),
    ).toHaveLength(1);
    expect(await staff.resolveSession(session.token)).toBeNull();
    await expect(signIn(t)).rejects.toMatchObject({ status: 401 });
    await pay(t);
    expect(await status(t)).toBe('SUSPENDED');
  });
});

describe('the settings of a business', () => {
  it('gives a subdomain to one business', async () => {
    const [a, b] = [await make(), await make()];
    const name = `t-${randomUUID().slice(0, 8)}`;
    const take = (t: Made, subdomain: string) =>
      tenants.setSubdomain(actor, t.id, { subdomain });
    expectOneWins(
      await Promise.allSettled([take(a, name), take(b, name.toUpperCase())]),
    );
    await expect(take(a, 'www')).rejects.toMatchObject({ status: 400 });
  });

  it('keeps the address a store leaves for that store, which it still finds', async () => {
    const [a, b] = [await make(), await make()];
    const [first, second] = [a, b].map(() => `t-${randomUUID().slice(0, 8)}`);
    const take = (t: Made, subdomain: string) =>
      tenants.setSubdomain(actor, t.id, { subdomain });
    await take(a, first);
    await take(a, second);
    await expect(take(b, first)).rejects.toMatchObject({ status: 409 });
    await expect(make(newCode(), { subdomain: first })).rejects.toMatchObject({
      status: 409,
    });
    const catalog = new CatalogService(db);
    await expect(catalog.getStorefront(first)).resolves.toMatchObject({
      tenantCode: a.code,
      subdomain: second,
    });
    await expect(take(a, first)).resolves.toMatchObject({
      storeSubdomain: first,
    });
    await expect(catalog.getStorefront(second)).resolves.toMatchObject({
      subdomain: first,
    });
  });

  it('never gives away an address while its store is leaving it', async () => {
    const [a, b] = [await make(), await make()];
    const left = a.storeSubdomain!;
    await Promise.allSettled([
      tenants.setSubdomain(actor, a.id, {
        subdomain: `t-${randomUUID().slice(0, 8)}`,
      }),
      db.query(
        'update public.tenants set store_subdomain=$2 where id=$1::uuid',
        [b.id, left],
      ),
    ]);
    expect((await tenants.get(b.id)).storeSubdomain).toBe(b.storeSubdomain);
  });

  it('sends customers to the subdomain while its own domain does not answer', async () => {
    const t = await make();
    const host = `tienda.${t.code.toLowerCase()}.com`;
    const own = await db.query<{ id: string }>(
      `insert into public.tenant_custom_domains (tenant_id, hostname, provider, status, activated_at)
       values ($1::uuid, $2, 'CLOUDFLARE', 'ACTIVE', now()) returning id::text`,
      [t.id, host],
    );
    const domains = new CustomDomainsService(db);
    const answer = (more: object = {}) => ({
      providerId: 'h1',
      status: 'ACTIVE' as const,
      pointsHere: true,
      sslStatus: 'active',
      records: [],
      error: null,
      ...more,
    });
    const check = (ok: boolean, provider: object | Error = {}) =>
      domains.checkActive(
        own.rows[0].id,
        (hostname, code) =>
          Promise.resolve(ok && hostname === host && code === t.code),
        () =>
          provider instanceof Error
            ? Promise.reject(provider)
            : Promise.resolve(answer(provider)),
      );
    const trusted = () => isStoreOrigin(`https://${host}`);
    const origin = async () => {
      const r = await db.query<StoreAddress>(
        `select ${STORE_ADDRESS_COLUMNS} from public.tenants t where t.id=$1::uuid`,
        [t.id],
      );
      return storeOrigin('https://app.fastpay.com.bo', r.rows[0]);
    };
    const fallback = `https://${t.storeSubdomain}.fastpay.com.bo`;
    // What the web asks to move the links from before: the same address.
    const address = () => new CatalogService(db).getStoreAddress(t.code);
    await expect(address()).resolves.toEqual({
      subdomain: t.storeSubdomain,
      customHost: host,
    });
    await expect(
      new CatalogService(db).getStoreAddress('NADIE'),
    ).rejects.toMatchObject({ status: 404 });

    // Two failures and one answer: nothing moves, and the count starts again.
    for (const ok of [false, false, true, false, false]) await check(ok);
    await domains.refreshHosts();
    expect([await origin(), trusted()]).toEqual([`https://${host}`, true]);
    await check(false);
    // Its links leave it. The API still trusts it: the provider says that it points here, so the failure can be ours.
    expect([await origin(), trusted()]).toEqual([fallback, true]);
    expect((await address()).customHost).toBeNull();
    // Not even when nobody answers.
    await check(false, new Error('fetch failed'));
    await domains.refreshHosts();
    expect(trusted()).toBe(true);
    const since = (await domains.list(t.id)).domains[0].unreachableSince;
    expect(since).not.toBeNull();
    await check(false);
    expect((await domains.list(t.id)).domains[0]).toMatchObject({
      status: 'ACTIVE',
      unreachableSince: since,
    });
    // The store still opens there, so one good answer brings the links back.
    await expect(domains.storefrontByHost(host)).resolves.toMatchObject({
      tenantCode: t.code,
    });
    // A server that imitates the store does not get its customers, nor while the provider cannot be asked.
    await check(true, {
      pointsHere: false,
      providerId: 'h2',
      error: 'It does not point here',
    });
    expect(trusted()).toBe(false);
    expect((await domains.list(t.id)).domains[0].error).toBe(
      'It does not point here',
    );
    await check(true, new Error('Cloudflare 500'));
    expect([await origin(), trusted()]).toEqual([fallback, false]);
    expect((await domains.list(t.id)).domains[0].error).toBe('Cloudflare 500');
    await check(true);
    expect([await origin(), trusted()]).toEqual([`https://${host}`, true]);
    // A working domain keeps its links while the provider does not answer.
    for (let i = 0; i < 4; i++) await check(true, new Error('Cloudflare 500'));
    expect(await origin()).toBe(`https://${host}`);
    // And loses them at once, with the trust, when the provider says that it points elsewhere.
    await check(true, { pointsHere: false });
    expect([await origin(), trusted()]).toEqual([fallback, false]);
    // Pointing here again gives the trust back; the links wait until the store opens.
    await check(false);
    expect([await origin(), trusted()]).toEqual([fallback, true]);
    const kept = await db.query(
      'select provider_id from public.tenant_custom_domains where id=$1::uuid',
      [own.rows[0].id],
    );
    expect(kept.rows).toEqual([{ provider_id: 'h1' }]);
  });

  it('leaves nothing at the provider of a domain removed during a check', async () => {
    const t = await make();
    const host = `gone.${t.code}.com`.toLowerCase();
    const insert = () =>
      db.query<{ id: string }>(
        `insert into public.tenant_custom_domains (tenant_id, hostname, provider, provider_id, status)
         values ($1::uuid, $2, 'CLOUDFLARE', 'h1', 'ACTIVE') returning id::text`,
        [t.id, host],
      );
    const env = { ...process.env };
    Object.assign(process.env, {
      CF_SAAS_ZONE_ID: 'a'.repeat(32),
      CF_SAAS_API_TOKEN: 'test',
    });
    const deleted: string[] = [];
    const fetched = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation((url, init) => {
        deleted.push(`${init!.method} ${(url as string).split('/').pop()}`);
        return Promise.resolve(Response.json({ success: true, result: {} }));
      });
    try {
      const domains = new CustomDomainsService(db);
      // The check registers it again as h2 while the operator removes it (and, the second time, adds it back).
      const race = async (after: () => Promise<unknown>) => {
        const id = (await insert()).rows[0].id;
        await domains.checkActive(
          id,
          () => Promise.resolve(false),
          async () => {
            await domains.remove(actor, t.id, id);
            await after();
            return {
              providerId: 'h2',
              status: 'PENDING',
              pointsHere: false,
              sslStatus: null,
              records: [],
              error: null,
            };
          },
        );
      };
      await race(() => Promise.resolve());
      expect(deleted).toEqual(['DELETE h1', 'DELETE h2']);
      deleted.length = 0;
      await race(insert);
      expect(deleted).toEqual(['DELETE h1']);
    } finally {
      fetched.mockRestore();
      process.env = env;
    }
  });

  it('does not let an older read of the trusted domains undo a newer one', async () => {
    const answers: ((hosts: string[]) => void)[] = [];
    const domains = new CustomDomainsService({
      query: () =>
        new Promise((done) =>
          answers.push((hosts) =>
            done({ rows: hosts.map((hostname) => ({ hostname })) }),
          ),
        ),
    } as unknown as DatabaseService);
    const older = domains.refreshHosts();
    const newer = domains.refreshHosts();
    answers[1]([]);
    await newer;
    answers[0](['lost.example.com']);
    await older;
    expect(isStoreOrigin('https://lost.example.com')).toBe(false);
  });

  it('does not start a round of checks while another one is running', async () => {
    const domains = new CustomDomainsService(db);
    let finish = () => {};
    const active = jest.spyOn(domains, 'checkActive').mockImplementation(
      () =>
        new Promise<void>((done) => {
          finish = done;
        }),
    );
    const first = domains['checkAll']();
    await domains['checkAll']();
    expect(active).toHaveBeenCalledTimes(1);
    finish();
    await first;
    const next = domains['checkAll']();
    expect(active).toHaveBeenCalledTimes(2);
    finish();
    await next;
  });

  it('leaves a pending domain that cannot be checked last in line, with the reason', async () => {
    const t = await make();
    await db.query(
      `insert into public.tenant_custom_domains (tenant_id, hostname, provider, provider_id, created_at)
       values ($1::uuid, $2, 'CLOUDFLARE', 'new', now()), ($1::uuid, $3, 'CLOUDFLARE', 'old', now() - interval '15 days')`,
      [
        t.id,
        `new.${t.code}.com`.toLowerCase(),
        `old.${t.code}.com`.toLowerCase(),
      ],
    );
    const env = { ...process.env };
    Object.assign(process.env, {
      FLASH_DOMAIN_PROVIDER: 'cloudflare',
      FLASH_STORE_CNAME_TARGET: 'tiendas.fastpay.com.bo',
      CF_SAAS_ZONE_ID: 'a'.repeat(32),
      CF_SAAS_API_TOKEN: 'test',
    });
    const fetched = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() =>
        Promise.resolve(
          Response.json(
            { success: false, errors: [{ message: 'Busy' }] },
            { status: 500 },
          ),
        ),
      );
    try {
      const domains = new CustomDomainsService(db);
      await domains['checkPending']();
      const [recent, old] = (await domains.list(t.id)).domains.sort((x, y) =>
        x.hostname.localeCompare(y.hostname),
      );
      expect(recent.error).toBe('Busy');
      expect(recent.lastCheckedAt).not.toBeNull();
      expect(old.lastCheckedAt).toBeNull();
    } finally {
      fetched.mockRestore();
      process.env = env;
    }
  });

  it('is never a store without an address', async () => {
    for (const subdomain of [undefined, null, ''])
      await expect(make(newCode(), { subdomain })).rejects.toMatchObject({
        status: 400,
      });
    const t = await make();
    await expect(
      tenants.setSubdomain(actor, t.id, { subdomain: null }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      db.query(
        'update public.tenants set store_subdomain=null where id=$1::uuid',
        [t.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    // A delivery company has no store; it needs the address before it starts to sell.
    const fleet = await make(newCode(), {
      products: ['DELIVERY'],
      subdomain: undefined,
    });
    expect(fleet.storeSubdomain).toBeNull();
    const sell = () =>
      tenants.setProducts(actor, fleet.id, {
        products: ['COMMERCE', 'DELIVERY'],
      });
    await expect(sell()).rejects.toMatchObject({ status: 400 });
    await tenants.setSubdomain(actor, fleet.id, {
      subdomain: fleet.code.toLowerCase(),
    });
    await expect(sell()).resolves.toMatchObject({
      storeSubdomain: fleet.code.toLowerCase(),
    });
  });

  it('offers tables only to a restaurant, and takes them away with the category', async () => {
    const t = await make();
    const offer = (services: string[]) =>
      tenants.setServices(actor, t.id, { services });
    const as = (category: string) =>
      tenants.setCategory(actor, t.id, { category });
    await as('ROPA');
    await expect(offer(['TAKEAWAY', 'DINE_IN'])).rejects.toMatchObject({
      status: 400,
    });
    await as('COMIDA');
    await expect(offer(['TAKEAWAY', 'DINE_IN'])).resolves.toMatchObject({
      services: ['TAKEAWAY', 'DINE_IN'],
    });
    await expect(as('ROPA')).resolves.toMatchObject({ services: ['TAKEAWAY'] });
    await expect(as('OTRO')).rejects.toMatchObject({ status: 400 });
  });

  it('changes only that business and writes who did it, once', async () => {
    const [t, neighbour] = [await make(), await make()];
    await tenants.setProducts(actor, t.id, { products: ['DELIVERY', 'LIVE'] });
    await tenants.setCategory(actor, t.id, { category: 'ROPA' });
    await tenants.setCategory(actor, t.id, { category: 'ROPA' });
    const saved = await tenants.get(t.id);
    expect(saved.products).toEqual({
      COMMERCE: false,
      DELIVERY: true,
      LIVE: true,
    });
    expect(saved.audit.map((e) => [e.action, e.actor]).sort()).toEqual([
      ['BUSINESS_CATEGORY_CHANGED', 'Operador'],
      ['INITIAL_ADMIN_CREATED', 'Operador'],
      ['TENANT_CREATED', 'Operador'],
      ['TENANT_PRODUCTS_CHANGED', 'Operador'],
    ]);
    expect(await tenants.get(neighbour.id)).toMatchObject({
      products: { COMMERCE: true, DELIVERY: false, LIVE: false },
      businessCategory: 'OTROS',
    });
    await expect(
      tenants.setProducts(actor, randomUUID(), { products: ['LIVE'] }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
