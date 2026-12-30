import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { expect, type APIRequestContext } from '@playwright/test';
import type pg from 'pg';

import { origin, platformApi as api } from './platform-fixture';
import { STAFF_SESSION_COOKIE } from './staff-fixture';

/** A business with COMMERCE + LIVE, a signed-in ADMIN (password already changed) and one product. */
export async function liveBusiness(request: APIRequestContext, platform: Record<string, string>) {
  const code = `E2EL${randomBytes(3).toString('hex').toUpperCase()}`;
  const created = await request.post(api('/platform/tenants'), {
    headers: platform,
    data: { code, subdomain: code.toLowerCase(), name: `Vivo ${code}`, products: ['COMMERCE', 'LIVE'], admin: { firstName: 'Vera', lastName: 'Vivo' } },
  });
  expect(created.status(), await created.text()).toBe(201);
  const t = (await created.json()) as { id: string; initialAdmin: { userCode: string; temporaryPassword: string } };
  const login = await request.post(api('/staff/auth/login'), {
    headers: origin, data: { tenantCode: code, branchCode: 'CENTRAL', userCode: t.initialAdmin.userCode, password: t.initialAdmin.temporaryPassword },
  });
  const token = login.headers()['set-cookie']!.match(new RegExp(`${STAFF_SESSION_COOKIE}=([^;]+)`))![1];
  const admin = { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, ...origin };
  await request.post(api('/staff/auth/change-password'), { headers: admin, data: { newPassword: `Nueva-${randomBytes(8).toString('hex')}` } });
  const cat = (await (await request.post(api('/ops/branch-configuration/categories'), { headers: admin, data: { name: 'Vestidos' } })).json()) as { id: string };
  const prod = await request.post(api('/ops/branch-configuration/products'), {
    headers: admin,
    data: { requestId: randomUUID(), name: 'Vestido rojo', description: '', categoryId: cat.id, price: '90.00', available: true, presentations: [], reason: 'Alta para el vivo' },
  });
  expect(prod.status(), await prod.text()).toBe(201);
  return { code, tenantId: t.id, admin, token, productId: ((await prod.json()) as { id: string }).id };
}

/** A verified store customer (same format as the recovery session the API issues). */
export async function customerCookie(db: pg.Client, tenantId: string, name: string) {
  const phone = `7${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const a = await db.query<{ id: string }>(
    "insert into public.customer_accounts (tenant_id, phone_normalized, pin_hash, full_name) values ($1::uuid,$2,'scrypt$x$y',$3) returning id::text",
    [tenantId, phone, name],
  );
  const raw = randomBytes(32).toString('base64url');
  await db.query(
    "insert into public.customer_sessions (tenant_id, customer_account_id, token_hash, expires_at) values ($1::uuid,$2::uuid,$3, now() + interval '1 hour')",
    [tenantId, a.rows[0].id, createHash('sha256').update(raw, 'utf8').digest('hex')],
  );
  return { cookie: `flash_customer_session=${raw}`, accountId: a.rows[0].id };
}
