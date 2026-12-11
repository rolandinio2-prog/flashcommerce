import { expect, test } from '@playwright/test';

import { env } from '../support/env';
import { origin, platformLogin, withOperator } from '../support/platform-fixture';

/**
 * A4: a store suspended for not paying lets its ADMIN in, only to «Mi plan»; paying with QR reopens it.
 * A suspension decided by an operator still blocks the sign-in.
 */
test('suspended store: the admin only opens «Mi plan» and paying reopens it', async ({ page, request }) => {
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;
  const stamp = Date.now().toString(36);
  const started = await request.post(api('/signup'), {
    data: { plan: 'TIENDA', businessName: `Suspendida E2E ${stamp}`, category: 'ROPA', city: 'Santa Cruz', subdomain: `e2esusp${stamp}`, firstName: 'Rosa', lastName: 'Vaca', email: `e2e.susp.${stamp}@example.com`, password: 'clave1234', acceptTerms: true },
  });
  expect(started.status(), await started.text()).toBe(201);
  const token = new URL(((await started.json()) as { devConfirmUrl: string }).devConfirmUrl).searchParams.get('token');
  const c = (await (await request.post(api('/signup/confirm'), { data: { token } })).json()) as { tenantCode: string; branchCode: string; userCode: string };
  const staffLogin = () => request.post(api('/staff/auth/login'), { headers: origin, data: { tenantCode: c.tenantCode, branchCode: c.branchCode, userCode: c.userCode, password: 'clave1234' } });

  await withOperator(async ({ email, password, db }) => {
    const id = (await db.query<{ id: string }>('select id::text from public.tenants where code=$1', [c.tenantCode])).rows[0].id;
    const headers = await platformLogin(request, email, password);

    // Suspended by an operator: nobody signs in.
    expect((await request.patch(api(`/platform/tenants/${id}/status`), { headers, data: { status: 'SUSPENDED', reason: 'Revisión' } })).status()).toBe(200);
    expect((await staffLogin()).status()).toBe(401);

    // Suspended for not paying (the trial ended long ago): only the ADMIN, only «Mi plan».
    await db.query("update public.tenant_subscriptions set paid_until = current_date - 20 where tenant_id=$1::uuid", [id]);
    await db.query("insert into public.platform_audit_events (actor_user_id, action, tenant_id, details) values (null,'TENANT_AUTO_SUSPENDED',$1::uuid,'{}'::jsonb)", [id]);
    const signedIn = await staffLogin();
    expect(signedIn.status(), await signedIn.text()).toBe(201);
    const cookie = { Cookie: signedIn.headers()['set-cookie']!.split(';')[0] };
    expect((await request.get(api('/ops/plan'), { headers: cookie })).status()).toBe(200);
    expect((await request.get(api('/ops/branch-configuration/store-design'), { headers: cookie })).status()).toBe(403);

    await page.goto(`/ops?tenantCode=${c.tenantCode}&branchCode=${c.branchCode}`);
    await page.getByLabel('Código de usuario').fill(c.userCode);
    await page.getByLabel('Contraseña').fill('clave1234');
    await page.getByRole('button', { name: 'Ingresar al sistema' }).click();
    await expect(page.getByRole('heading', { name: 'Tu tienda está suspendida' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Suspendida', { exact: true })).toBeVisible();
    await expect(page.getByText(/^Tu pago venció el .+ Bs 150\.$/)).toBeVisible();
    await expect(page.getByText('Al pagar, tu tienda vuelve a abrir en el momento.')).toBeVisible();

    await page.getByRole('button', { name: 'Pagar mi plan' }).click();
    const phone = page.getByLabel('Tu número de celular');
    await expect(page.getByRole('heading', { name: 'Pagar mi plan' }).or(phone)).toBeVisible({ timeout: 20_000 });
    if (await phone.isVisible()) {
      await phone.fill('70012345');
      await page.getByRole('button', { name: 'Pagar mi plan' }).click();
    }
    await expect(page.getByText('Esperando tu pago')).toBeVisible({ timeout: 20_000 });
    const open = await page.request.post(api('/ops/plan/payments'), { headers: { Origin: env.baseUrl }, data: {} });
    const { id: paymentId } = (await open.json()) as { id: string };
    expect((await page.request.post(api(`/ops/plan/payments/${paymentId}/simulate-paid`), { headers: { Origin: env.baseUrl }, data: {} })).status()).toBe(201);
    await expect(page.getByRole('heading', { name: 'Recibimos tu pago' })).toBeVisible({ timeout: 15_000 });

    // Paid: the store reopens and the full panel answers again.
    expect((await db.query('select status from public.tenants where id=$1::uuid', [id])).rows[0].status).toBe('ACTIVE');
    await page.getByRole('button', { name: 'Volver a Mi plan' }).click();
    await expect(page.getByRole('heading', { name: 'Pedidos de hoy' })).toBeVisible({ timeout: 20_000 });
  });
});
