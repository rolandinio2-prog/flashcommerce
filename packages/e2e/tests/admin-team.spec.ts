import { expect, test } from '@playwright/test';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

/**
 * W4 Equipo: an admin creates an operator, sees the one-time credentials and deactivates it;
 * the old /admin/drivers address now opens Equipo › Repartidores.
 */
test('admin team: create an operator, show credentials, deactivate', async ({ page, context }) => {
  const fixture = await StaffFixture.open();
  try {
    const { token } = await fixture.createManagerSession('TEAM', 'ADMIN');
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/admin?section=team');
    await page.getByRole('button', { name: 'Agregar persona' }).click({ timeout: 20_000 });
    const form = page.getByRole('dialog', { name: 'Agregar persona' });
    await expect(form).toBeVisible();
    const last = `Prueba${Date.now().toString(36)}`;
    await form.getByLabel('Nombre').fill('E2E');
    await form.getByLabel('Apellido').fill(last);
    await form.getByRole('radio', { name: /^Caja/ }).check();
    page.on('dialog', (d) => void d.accept());
    await form.getByRole('button', { name: 'Crear usuario' }).click();

    const card = page.getByRole('region', { name: `Credenciales de E2E ${last}` });
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText('Clave temporal', { exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Listo, ya la entregué' }).click();
    await expect(card).toBeHidden();

    const row = page.getByRole('row', { name: new RegExp(`E2E ${last}`) });
    await expect(row.getByRole('cell', { name: 'Caja', exact: true })).toBeVisible();
    await row.getByRole('button', { name: `Más acciones de E2E ${last}` }).click();
    await page.getByRole('menuitem', { name: 'Desactivar' }).click();
    await expect(row.getByText('Sin acceso')).toBeVisible({ timeout: 15_000 });

    await page.goto('/admin/drivers');
    await expect(page).toHaveURL(/section=team&team=drivers/);
    await expect(page.getByRole('button', { name: /^(Invitar|Agregar) repartidor$/ })).toBeVisible({ timeout: 20_000 });
    expect(errors).toEqual([]);
  } finally {
    await fixture.dispose();
  }
});
