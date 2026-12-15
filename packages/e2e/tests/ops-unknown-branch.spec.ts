import { expect, test } from '@playwright/test';

import { env } from '../support/env';

/** A business or branch that does not exist is reported as such, never as «Crear administrador». */
test('ops login with an unknown business or branch says it was not found', async ({ page, request }) => {
  const status = await request.get(`${env.apiUrl}/api/v1/staff/bootstrap-status?tenant=NOEXISTE404&branch=SUC001`);
  expect(status.status()).toBe(404);

  await page.goto(`${env.baseUrl}/ops?tenantCode=NOEXISTE404&branchCode=SUC001`);
  await expect(page.getByText('No encontramos ese negocio o esa sucursal. Revisa los códigos.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Crear administrador' })).toHaveCount(0);
});

/** No business is assumed: /ops asks for the codes and remembers the last business of the device. */
test('ops login without codes asks for the business, then remembers it', async ({ page, request }) => {
  for (const path of ['tables', 'tables?tenant=', `tables?tenant=${env.tenantCode}`])
    expect((await request.get(`${env.apiUrl}/api/v1/${path}`)).status(), path).toBe(400);

  await page.goto('/ops');
  await expect(page.getByLabel('Código del negocio')).toHaveValue('');
  await expect(page.getByLabel('Código de sucursal')).toHaveValue('');

  await page.evaluate(
    (last) => localStorage.setItem('fastpay_ops_last_business', JSON.stringify(last)),
    { tenantCode: env.tenantCode, branchCode: env.branchCode },
  );
  await page.reload();
  await expect(page.getByText(`${env.tenantCode} · ${env.branchCode}`)).toBeVisible();
});
