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
