import { expect, test } from '@playwright/test';

import { env } from '../support/env';
import { origin } from '../support/platform-fixture';
import { STAFF_SESSION_COOKIE } from '../support/staff-fixture';

/**
 * FastPay Envíos E6 (design/envios/PLAN.md): a delivery company signs up from «Crear mi negocio»,
 * gets a fleet plan, sees its own first steps and cannot invite past its plan's driver limit
 * (pending invitations count).
 */
test('fleet signup: plan, base, first steps and the driver limit', async ({ page, request }) => {
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;
  const stamp = Date.now().toString(36);
  const email = `e2e.flota.${stamp}@example.com`;
  const name = `Envios E2E ${stamp}`;

  const plans = (await (await request.get(api('/signup/plans'))).json()) as { plans: { code: string; kind: string; maxDrivers: number | null }[] };
  expect(plans.plans.filter((p) => p.kind === 'FLEET').map((p) => [p.code, p.maxDrivers])).toEqual([['FLOTA_CHICA', 5], ['FLOTA_MEDIANA', 20], ['FLOTA_GRANDE', 60]]);

  // A fleet plan cannot open a store, and a fleet needs its base.
  const wrong = await request.post(api('/signup'), {
    data: { kind: 'STORE', plan: 'FLOTA_CHICA', businessName: 'X', category: 'ROPA', city: 'La Paz', subdomain: `e2ex${stamp}`, firstName: 'L', lastName: 'R', email: `x.${email}`, password: 'clave1234', acceptTerms: true },
  });
  expect(wrong.status()).toBe(400);

  await page.goto('/vender');
  await page.getByRole('radio', { name: 'Una empresa de envíos' }).click();
  await expect(page.getByRole('heading', { name: 'Elige el plan de tu flota' })).toBeVisible();
  await page.getByRole('radio', { name: /^Flota chica/ }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();

  await page.getByLabel('Nombre de la empresa').fill(name);
  await page.getByLabel('Dirección de tu base').fill('Av. Banzer 450, 3er anillo');
  await page.getByRole('button', { name: 'Continuar' }).click();

  await page.getByLabel('Tu nombre').fill('Mario');
  await page.getByLabel('Tu apellido').fill('Quispe');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill('clave1234');
  await page.getByLabel('Acepto los Términos y la Política de privacidad.').check();
  await page.getByRole('button', { name: 'Crear mi empresa' }).click();
  await expect(page.getByRole('heading', { name: 'Revisa tu correo' })).toBeVisible();

  await page.getByRole('link', { name: 'Abrir el enlace de prueba' }).click();
  await expect(page.getByRole('heading', { name: /ya está creada/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Entrar a mi empresa' })).toBeVisible();
  const userCode = (await page.locator('dt:has-text("Usuario") + dd').textContent())!.trim();
  const tenantCode = (await page.locator('dt:has-text("Negocio") + dd').textContent())!.trim();

  // Administración: the fleet's own first steps, no store sections.
  const login = await request.post(api('/staff/auth/login'), {
    headers: origin, data: { tenantCode, branchCode: 'CENTRAL', userCode, password: 'clave1234' },
  });
  expect(login.status(), await login.text()).toBeLessThan(300);
  const token = login.headers()['set-cookie']!.match(new RegExp(`${STAFF_SESSION_COOKIE}=([^;]+)`))![1];
  const admin = { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, ...origin };

  const steps = (await (await request.get(api('/ops/first-steps'), { headers: admin })).json()) as { kind: string; total: number; fleet: { maxDrivers: number; base: boolean } };
  expect(steps).toMatchObject({ kind: 'FLEET', total: 4, fleet: { maxDrivers: 5 } });

  const plan = (await (await request.get(api('/ops/plan'), { headers: admin })).json()) as { planCode: string; plans: { kind: string }[]; drivers: number };
  expect(plan.planCode).toBe('FLOTA_CHICA');
  expect(plan.plans.every((p) => p.kind === 'FLEET')).toBe(true);
  expect(plan.drivers).toBe(0);

  // Five invitations fill Flota chica; the sixth asks to change plan.
  const base = 70000000 + (Date.now() % 9_000_000);
  for (let i = 0; i < 5; i++) {
    const r = await request.post(api('/staff/drivers/invitations'), {
      headers: admin, data: { phone: `${base + i}`, firstName: 'Rep', lastName: `E2E ${i}`, payMode: 'NONE', payValue: 0 },
    });
    expect(r.status(), await r.text()).toBeLessThan(300);
  }
  const sixth = await request.post(api('/staff/drivers/invitations'), {
    headers: admin, data: { phone: `${base + 5}`, firstName: 'Rep', lastName: 'Sexto', payMode: 'NONE', payValue: 0 },
  });
  expect(sixth.status()).toBe(409);
  expect(await sixth.text()).toContain('Llegaste al límite de tu plan Flota chica');
  const list = (await (await request.get(api('/staff/drivers'), { headers: admin })).json()) as { limit: { max: number; used: number } };
  expect(list.limit).toMatchObject({ max: 5, used: 5 });

  // A fleet cannot move to a store plan.
  const toStore = await request.put(api('/ops/plan'), { headers: admin, data: { plan: 'TIENDA' } });
  expect(toStore.status()).toBe(400);
});
