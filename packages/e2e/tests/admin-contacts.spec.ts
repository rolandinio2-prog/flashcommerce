import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

/**
 * CRM stage 1 «Contactos» (design/crm/PLAN.md): a manager adds a contact by hand, opens its card,
 * tags it and writes a note. A cashier cannot read the contacts.
 */
test('admin contacts: add by hand, tag, note; cashiers are refused', async ({ page, context, request }) => {
  const fixture = await StaffFixture.open();
  const phone = `7${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  try {
    const { token } = await fixture.createManagerSession('CONTACTS', 'MANAGER');
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/admin?section=contacts');
    const form = page.getByRole('form', { name: 'Agregar contacto' });
    await expect(form).toBeVisible({ timeout: 20_000 });
    // Always with a 7: a digit in the name must not match every phone that has it.
    const last = `Prueba7${Date.now().toString(26).replace(/\d/g, (d) => 'qrstuvwxyz'[Number(d)])}`;
    await form.getByLabel('Nombre').fill('E2E');
    await form.getByLabel('Apellido').fill(last);
    await form.getByLabel('Celular').fill(phone);
    await form.getByLabel('Etiquetas (opcional)').fill('Nuevo, nuevo');
    await form.getByRole('button', { name: 'Agregar contacto' }).click();
    await expect(form.getByText(`E2E ${last} está en tus contactos.`)).toBeVisible({ timeout: 15_000 });

    // The same phone twice is refused.
    await form.getByLabel('Nombre').fill('Otra');
    await form.getByLabel('Apellido').fill('Persona');
    await form.getByLabel('Celular').fill(`+591 ${phone}`);
    await form.getByRole('button', { name: 'Agregar contacto' }).click();
    await expect(form.getByText('Ese celular ya está en tus contactos.')).toBeVisible({ timeout: 15_000 });

    await page.getByRole('searchbox', { name: /Buscar contacto/ }).fill(last);
    const row = page.getByRole('row', { name: new RegExp(`E2E ${last}`) });
    await expect(row.getByText('Sin compras')).toBeVisible({ timeout: 15_000 });
    await expect(row.getByText('Nuevo', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: new RegExp(`E2E ${last}`) }).click();

    const card = page.getByRole('region', { name: `E2E ${last}` });
    await expect(card.getByText(/0 pedidos/)).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText(/Todavía no compró/)).toBeVisible();
    await card.getByRole('button', { name: 'Agregar etiqueta' }).click();
    await card.getByLabel('Nueva etiqueta').fill('Mayorista');
    await card.getByRole('button', { name: 'Agregar', exact: true }).click();
    await expect(card.getByRole('button', { name: 'Quitar etiqueta Mayorista' })).toBeVisible({ timeout: 15_000 });
    await expect(row.getByText('Mayorista', { exact: true })).toBeVisible({ timeout: 15_000 });

    await card.getByLabel('Nota').fill('Pidió precio por mayor.');
    await card.getByRole('button', { name: 'Guardar nota' }).click();
    await expect(card.getByText('Nota guardada.')).toBeVisible({ timeout: 15_000 });
    await card.getByRole('button', { name: 'Cerrar ficha' }).click();
    await expect(form).toBeVisible();

    const cashier = await fixture.createManagerSession('CONTACTS2', 'CASHIER');
    const refused = await request.get(`${env.apiUrl}/api/v1/staff/contacts`, { headers: { Cookie: `${STAFF_SESSION_COOKIE}=${cashier.token}` } });
    expect(refused.status()).toBe(403);
    expect(errors).toEqual([]);
  } finally {
    await fixture.dispose();
    const db = new pg.Client({ connectionString: env.databaseUrl });
    await db.connect();
    await db.query('delete from public.fastpay_store_contacts where phone = $1', [phone]);
    await db.end();
  }
});
