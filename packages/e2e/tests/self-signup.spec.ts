import { expect, test } from '@playwright/test';

import { env } from '../support/env';

/**
 * A1 «Crear mi tienda» (design/signup/PLAN.md): a seller picks a plan, describes the business,
 * creates the account, confirms the email and enters the new store's panel. Without a mail service
 * the API returns the confirmation link (local and staging e2e only).
 */
test('self signup: plan, business, account, email confirmation and first login', async ({ page, request }) => {
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;
  const stamp = Date.now().toString(36);
  const subdomain = `e2etienda${stamp}`;
  const email = `e2e.${stamp}@example.com`;

  const plans = (await (await request.get(api('/signup/plans'))).json()) as { plans: { code: string; kind?: string }[] };
  expect(plans.plans.filter((p) => p.kind !== 'FLEET').map((p) => p.code)).toEqual(['TIENDA', 'TIENDA_ENVIOS', 'COMPLETO']);
  expect((await (await request.get(api('/signup/subdomain?value=www'))).json()) as { available: boolean }).toMatchObject({ available: false });

  await page.goto('/tiendas');
  await page.getByRole('link', { name: 'Crear mi tienda' }).first().click();
  await expect(page).toHaveURL(/\/vender$/);

  // Step 1: the recommended plan is chosen; pick Completo.
  await expect(page.getByRole('heading', { name: 'Elige tu plan' })).toBeVisible();
  await page.getByRole('radio', { name: /Completo/ }).click();
  await expect(page.getByRole('radio', { name: /Completo/ })).toHaveAttribute('aria-checked', 'true');
  // Arrow keys move through the plans (wrapping) and select them; only the selected one is in the Tab order.
  const radios = page.getByRole('radiogroup', { name: 'Planes' }).getByRole('radio');
  await page.keyboard.press('ArrowRight');
  await expect(radios.first()).toHaveAttribute('aria-checked', 'true');
  await expect(radios.first()).toBeFocused();
  await expect(radios.last()).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('radio', { name: /Completo/ })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Continuar' }).click();

  // Step 2: the address follows the name until the seller edits it, and is checked live.
  await page.getByLabel('Nombre del negocio').fill(`Tienda E2E ${stamp}`);
  await page.getByLabel('Razón social').fill('Lisbeth Rojas');
  await page.getByLabel('NIT', { exact: true }).fill('102-3456789');
  await expect(page.getByLabel('NIT', { exact: true })).toHaveValue('1023456789');
  await page.getByRole('button', { name: 'Ropa y moda' }).click();
  await page.getByLabel('Dirección de tu tienda').fill(subdomain);
  await expect(page.getByText('Disponible')).toBeVisible();
  await page.getByRole('button', { name: 'Continuar' }).click();

  // Step 3: the account; the button waits for valid data and the terms.
  await page.getByLabel('Tu nombre').fill('Lisbeth');
  await page.getByLabel('Tu apellido').fill('Rojas');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill('clave1234');
  await expect(page.getByText(/Plan Completo/)).toBeVisible();
  await page.getByRole('button', { name: 'Crear mi tienda' }).click();
  await expect(page.getByText('Para crear tu tienda, acepta los Términos.')).toBeVisible();
  await page.getByLabel('Acepto los Términos y la Política de privacidad.').check();
  await page.getByRole('button', { name: 'Crear mi tienda' }).click();

  await expect(page.getByRole('heading', { name: 'Revisa tu correo' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  // The address is held while the signup waits for its confirmation.
  expect((await (await request.get(api(`/signup/subdomain?value=${subdomain}`))).json()) as { available: boolean }).toMatchObject({ available: false });

  // The confirmation creates the store and shows how to enter it.
  await page.getByRole('link', { name: 'Abrir el enlace de prueba' }).click();
  await expect(page.getByRole('heading', { name: /ya está creada/ })).toBeVisible();
  const userCode = (await page.locator('dt:has-text("Usuario") + dd').textContent())!.trim();
  expect(userCode).toMatch(/^ADM-/);
  const tenantCode = subdomain.toUpperCase();
  await expect(page.locator('dt:has-text("Negocio") + dd')).toHaveText(tenantCode);

  // The seller's own password opens the panel, without the temporary-password step.
  await page.getByRole('link', { name: 'Entrar a mi tienda' }).click();
  await page.getByLabel('Código de usuario').fill(userCode);
  await page.getByLabel('Contraseña').fill('clave1234');
  await page.getByRole('button', { name: 'Ingresar al sistema' }).click();
  await expect(page.getByRole('heading', { name: 'Pedidos de hoy' })).toBeVisible();
  await expect(page.getByText('Lisbeth Rojas')).toBeVisible();

  // A2: Administración opens with the first steps and the trial; nothing is done yet.
  await page.goto(`/admin`);
  await expect(page.getByRole('heading', { name: 'Hola, Lisbeth' })).toBeVisible();
  // The store's own address when the API runs on the platform domain (staging); its path anywhere else.
  await expect(page.getByRole('link', { name: /Ver mi tienda/ })).toHaveAttribute('href', new RegExp(`^(https://${subdomain}(-staging)?\\.fastpay\\.com\\.bo)?/tienda/${tenantCode}/CENTRAL$`));
  await expect(page.getByText('0 de 4 pasos listos para abrir tu tienda.')).toBeVisible();
  await expect(page.getByText(/Te quedan \d+ días de prueba gratis/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Activar cobros' })).toBeVisible();
  await page.getByRole('button', { name: 'Personalizar' }).click();
  await expect(page).toHaveURL(/section=store/);

  // An unverified store stays out of the marketplace.
  const stores = (await (await request.get(api('/catalog/stores'))).json()) as { stores: { code: string }[] };
  expect(stores.stores.map((x) => x.code)).not.toContain(tenantCode);

  // The same email cannot open a second store.
  const again = await request.post(api('/signup'), {
    data: { plan: 'TIENDA', legalName: 'Lisbeth Rojas', taxId: '1023456789', businessName: 'Otra', category: 'ROPA', city: 'La Paz', subdomain: `${subdomain}b`, firstName: 'L', lastName: 'R', email, password: 'clave1234', acceptTerms: true },
  });
  expect(again.status()).toBe(409);
  // A store always gives its NIT.
  const withoutTaxId = await request.post(api('/signup'), {
    data: { plan: 'TIENDA', businessName: 'Otra', legalName: 'Otra S.R.L.', category: 'ROPA', city: 'La Paz', subdomain: `${subdomain}c`, firstName: 'L', lastName: 'R', email: `x.${email}`, password: 'clave1234', acceptTerms: true },
  });
  expect(withoutTaxId.status()).toBe(400);
});
