import { expect, test } from '@playwright/test';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

/**
 * W5 Administración › Delivery: an admin creates a radius zone, fixes a wrong time, edits it and
 * deletes it. The zone stays switched off so the other tests' checkout quotes never see it, and the
 * branch's own delivery switch is left as it was.
 */
test('admin delivery: create, validate, edit and delete a zone', async ({ page, context }) => {
  const fixture = await StaffFixture.open();
  try {
    const { token } = await fixture.createManagerSession('ZONES', 'ADMIN');
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/admin?section=delivery');
    await expect(page.getByRole('heading', { name: 'Zonas de envío' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('switch', { name: /Hacer envíos a domicilio/ })).toBeVisible();

    // Zones left by an earlier failed run go first.
    const leftovers = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: /^Más acciones de la zona E2E / }) });
    for (let n = await leftovers.count(); n > 0; n--) {
      await leftovers.first().getByRole('button', { name: /^Más acciones de la zona E2E / }).click();
      await page.getByRole('menuitem', { name: 'Eliminar' }).click();
      await page.getByRole('dialog', { name: /^¿Eliminar la zona E2E / }).getByRole('button', { name: 'Eliminar zona' }).click();
      await expect(leftovers).toHaveCount(n - 1, { timeout: 15_000 });
    }

    const name = `E2E ${Date.now().toString(36)}`;
    await page.getByRole('button', { name: 'Nueva zona' }).click();
    const form = page.getByRole('dialog', { name: 'Nueva zona' });
    await form.getByLabel('Nombre').fill(name);
    await form.getByLabel('Radio (km)').fill('1,5');
    await form.getByLabel('Tarifa (Bs)').fill('7');
    await form.getByLabel('Mínimo (Bs)').fill('30');
    await form.getByLabel('Desde (min)').fill('20');
    await form.getByLabel('Hasta (min)').fill('15');
    await form.getByRole('button', { name: 'Guardar zona' }).click();
    await expect(form.getByRole('alert')).toHaveText('No se guardó la zona: el tiempo «hasta» debe ser mayor que «desde». Corrígelo y vuelve a guardar.');
    await expect(form.getByLabel('Hasta (min)')).toHaveAttribute('aria-invalid', 'true');
    await expect(form.getByText('Debe ser mayor que 20.')).toBeVisible();

    await form.getByLabel('Hasta (min)').fill('40');
    await form.getByRole('button', { name: 'Guardar zona' }).click();
    // The map legend also lists the zone, so the row is the one with its actions.
    const row = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: `Más acciones de la zona ${name}` }) });
    await expect(row).toContainText('Hasta 1.5 km', { timeout: 15_000 });
    await expect(row).toContainText('Bs 7');
    await expect(row).toContainText('20 a 40 min');

    // New zones start active: switch it off right away so checkout quotes elsewhere never use it.
    await row.getByRole('switch', { name: `Zona ${name}: activa` }).click();
    await expect(row.getByRole('switch', { name: `Zona ${name}: apagada` })).toBeVisible({ timeout: 15_000 });

    await row.getByRole('button', { name: `Más acciones de la zona ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Editar' }).click();
    const edit = page.getByRole('dialog', { name: `Editar ${name}` });
    await edit.getByLabel('Tarifa (Bs)').fill('8.50');
    await edit.getByRole('button', { name: 'Guardar zona' }).click();
    await expect(row).toContainText('Bs 8.50', { timeout: 15_000 });

    await row.getByRole('button', { name: `Más acciones de la zona ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Eliminar' }).click();
    const confirm = page.getByRole('dialog', { name: `¿Eliminar la zona ${name}?` });
    await confirm.getByRole('button', { name: 'Volver' }).click();
    await expect(confirm).toBeHidden();
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: `Más acciones de la zona ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Eliminar' }).click();
    await confirm.getByRole('button', { name: 'Eliminar zona' }).click();
    await expect(row).toBeHidden({ timeout: 15_000 });
    expect(errors).toEqual([]);
  } finally {
    await fixture.dispose();
  }
});
