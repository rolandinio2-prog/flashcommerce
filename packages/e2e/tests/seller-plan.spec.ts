import { expect, test } from '@playwright/test';

import { env } from '../support/env';

/**
 * A4: a new store sees its trial in «Mi plan», changes plan (at once, nothing paid yet) and pays one
 * month with QR; the sandbox payment is simulated and the screen updates by itself.
 */
test('seller plan: trial, plan change and one month paid with QR', async ({ page, request }) => {
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;
  const stamp = Date.now().toString(36);
  const started = await request.post(api('/signup'), {
    data: { plan: 'TIENDA', legalName: 'Lisbeth Rojas', taxId: '1023456789', businessName: `Plan E2E ${stamp}`, category: 'ROPA', city: 'Santa Cruz', subdomain: `e2eplan${stamp}`, firstName: 'Lisbeth', lastName: 'Rojas', email: `e2e.plan.${stamp}@example.com`, password: 'clave1234', acceptTerms: true },
  });
  expect(started.status(), await started.text()).toBe(201);
  const token = new URL(((await started.json()) as { devConfirmUrl: string }).devConfirmUrl).searchParams.get('token');
  const c = (await (await request.post(api('/signup/confirm'), { data: { token } })).json()) as { tenantCode: string; branchCode: string; userCode: string };

  await page.goto(`/ops?tenantCode=${c.tenantCode}&branchCode=${c.branchCode}`);
  await page.getByLabel('Código de usuario').fill(c.userCode);
  await page.getByLabel('Contraseña').fill('clave1234');
  await page.getByRole('button', { name: 'Ingresar al sistema' }).click();
  await expect(page.getByRole('heading', { name: 'Pedidos de hoy' })).toBeVisible();

  // From the trial banner of the first steps.
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Ver mi plan' }).click();
  await expect(page.getByRole('heading', { name: 'Mi plan', exact: true })).toBeVisible();
  await expect(page.getByText('Prueba gratis')).toBeVisible();
  await expect(page.getByText(/^Gratis hasta el .+ Bs 150 al mes\.$/)).toBeVisible();
  await expect(page.getByText(/Todavía no hiciste pagos/)).toBeVisible();

  // During the trial the change applies at once, after a confirmation.
  await page.getByRole('button', { name: 'Cambiar a Completo' }).click();
  await expect(page.getByText('Cambiar a Completo: Bs 350 al mes desde tu próximo pago')).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar cambio' }).click();
  await expect(page.getByText(/^Gratis hasta el .+ Bs 350 al mes\.$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cambiar a Tienda', exact: true })).toBeVisible();

  // Pay one month with QR.
  await page.getByRole('button', { name: 'Pagar mi plan' }).click();
  // The bank's QR needs a phone; a new seller has none yet (with the mock provider it is not asked).
  const phone = page.getByLabel('Tu número de celular');
  await expect(page.getByRole('heading', { name: 'Pagar mi plan' }).or(phone)).toBeVisible({ timeout: 20_000 });
  if (await phone.isVisible()) {
    await phone.fill('70012345');
    await page.getByRole('button', { name: 'Pagar mi plan' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Pagar mi plan' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Bs 350', { exact: true })).toBeVisible();
  await expect(page.getByText('Esperando tu pago')).toBeVisible();
  await expect(page.getByText(/Este QR vale por \d+:\d\d/)).toBeVisible();

  // Opening the QR again returns the same open payment; the sandbox marks it paid.
  const open = await page.request.post(api('/ops/plan/payments'), { headers: { Origin: env.baseUrl }, data: {} });
  expect(open.status(), await open.text()).toBe(201);
  const { id } = (await open.json()) as { id: string };
  const paid = await page.request.post(api(`/ops/plan/payments/${id}/simulate-paid`), { headers: { Origin: env.baseUrl }, data: {} });
  expect(paid.status(), await paid.text()).toBe(201);
  await expect(page.getByRole('heading', { name: 'Recibimos tu pago' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/^Pagaste Bs 350\. Tu plan Completo está activo hasta el /)).toBeVisible();

  // The top arrow and the bottom button share the name; use the bottom button (xQeev).
  await page.getByRole('button', { name: 'Volver a Mi plan' }).last().click();
  await expect(page.getByText('Al día')).toBeVisible();
  await expect(page.getByText(/plan Completo, pagado con QR\.$/)).toBeVisible();
});
