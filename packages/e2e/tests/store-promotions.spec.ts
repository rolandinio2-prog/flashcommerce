import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

/**
 * CRM stage 2 «Promociones» (design/crm/PLAN.md), with the simulated WhatsApp provider of staging:
 * the buyer ticks the checkout box -> the contact shows «Con permiso» -> the store sends a promotion
 * -> it is delivered; a number ending in 0000 fails and is not charged; «BAJA» withdraws the permission.
 * The test store has no plan, so the test pays one for its duration and removes it at the end.
 */
test.use({ viewport: { width: 390, height: 844 } });

test('store promotions: checkout permission, send, failure and BAJA', async ({ page, context, request }) => {
  test.setTimeout(180_000);
  const api = (p: string) => `${env.apiUrl}/api/v1${p}`;
  const status = await request.get(api('/promotions/status'));
  test.skip(!status.ok() || (await status.json()).enabled !== true, 'Promotions are off in this environment');

  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  const fixture = await StaffFixture.open();
  const phone = '7' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0') + '1';
  const failing = '6' + String(Math.floor(Math.random() * 1e3)).padStart(3, '0') + '0000';
  const { rows: [tenant] } = await db.query<{ id: string; had: boolean }>(
    `select t.id::text, exists (select 1 from public.tenant_subscriptions s where s.tenant_id = t.id) as had
       from public.tenants t where upper(t.code) = $1`, [env.tenantCode]);
  let paymentId: string | null = null;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    // 1. Checkout with the box ticked.
    await page.goto(`/menu/${env.tenantCode}/${env.branchCode}`);
    const choose = page.getByRole('button', { name: /^Elegir Coca-Cola/ }).first();
    await expect(choose).toBeEnabled({ timeout: 30_000 });
    await choose.click();
    const add = page.getByRole('dialog').getByRole('button', { name: 'Agregar Coca-Cola · Personal al pedido' });
    await expect(add).toBeEnabled({ timeout: 30_000 });
    await add.click();
    await page.getByRole('button', { name: 'Ver mi pedido' }).click();
    await page.getByRole('dialog', { name: 'Tu pedido' }).getByRole('button', { name: 'Continuar pedido' }).click();
    const checkout = page.getByRole('dialog', { name: 'Confirma tu pedido' });
    await checkout.getByRole('radio', { name: /Retiro en tienda/ }).check();
    const account = await request.get(api('/account/status'));
    const guest = account.ok() && ((await account.json()) as { phoneSignIn: boolean }).phoneSignIn;
    if (!guest) await checkout.getByRole('button', { name: 'Primera vez' }).click();
    const customer = checkout.getByRole('region', { name: /^Tus datos/ });
    await customer.getByRole('textbox', { name: 'Nombre completo' }).fill('QA Promociones');
    await customer.getByRole('textbox', { name: /Celular/i }).fill(phone);
    if (!guest) {
      await customer.getByRole('textbox', { name: /Código de recuperación/i }).fill('246810');
      await expect(customer.getByRole('status')).toHaveText(/Datos verificados/, { timeout: 20_000 });
    }
    const box = checkout.getByRole('checkbox', { name: /Quiero recibir promociones de .+ por WhatsApp/ });
    await expect(box).not.toBeChecked();
    await box.check();
    await checkout.getByRole('button', { name: /^Pagar con QR/ }).click();
    await expect(page.getByRole('dialog', { name: 'Paga con QR' })).toBeVisible({ timeout: 30_000 });

    const consent = await db.query(`select source from public.fastpay_promo_consents where tenant_id = $1::uuid and phone = $2 and revoked_at is null`, [tenant.id, phone]);
    expect(consent.rows).toEqual([{ source: 'CHECKOUT' }]);
    await db.query(`insert into public.fastpay_promo_consents (tenant_id, phone, source, consent_text) values ($1::uuid, $2, 'CHECKOUT', 'Prueba automática')`, [tenant.id, failing]);

    // 2. A paid plan for the test, so the store can send.
    if (!tenant.had) await db.query(`insert into public.tenant_subscriptions (tenant_id, plan_code, paid_until) values ($1::uuid, 'TIENDA', current_date + 30)`, [tenant.id]);
    else await db.query(`update public.tenant_subscriptions set plan_code = coalesce(plan_code, 'TIENDA'), paid_until = greatest(paid_until, current_date + 30) where tenant_id = $1::uuid`, [tenant.id]);
    paymentId = (await db.query<{ id: string }>(
      `insert into public.tenant_subscription_payments (tenant_id, amount, months, method, paid_until_before, paid_until_after)
       values ($1::uuid, 0, 0, 'OTHER', current_date, current_date) returning id::text`, [tenant.id])).rows[0].id;

    // 3. Contacts shows the permission; the manager sends a promotion.
    const { token } = await fixture.createManagerSession('PROMOS', 'MANAGER');
    await context.addCookies([{ name: STAFF_SESSION_COOKIE, value: token, url: env.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin?section=contacts');
    await page.getByRole('button', { name: /^Con permiso, \d+/ }).click({ timeout: 20_000 });
    await page.getByRole('searchbox', { name: /Buscar contacto/ }).fill(phone);
    await expect(page.getByRole('row', { name: /QA Promociones/ }).getByText('Con permiso')).toBeVisible({ timeout: 15_000 });

    await page.goto('/admin?section=promotions');
    await expect(page.getByRole('heading', { name: /^Mensajes de / })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Nueva promoción' }).click();
    const offer = `2x1 de prueba ${Date.now().toString(36)}`;
    await page.getByLabel('Texto de la promoción').fill(offer);
    await expect(page.getByText(`tiene una promoción para ti: ${offer}. Míralo aquí:`)).toBeVisible();
    // Only the two test numbers have permission in the test store.
    await page.getByRole('button', { name: 'Enviar 2 mensajes' }).click();

    // 4. Detail: one delivered, one failed and not charged.
    await expect(page.getByRole('heading', { name: offer })).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => {
      await page.getByRole('button', { name: 'Volver a promociones' }).click();
      await page.getByRole('button', { name: new RegExp(offer) }).click();
      // The detail loads after the click: counting before would always read 0.
      await expect(page.getByRole('heading', { name: offer })).toBeVisible({ timeout: 15_000 });
      return page.getByText('El número no tiene WhatsApp. No se descontó del cupo.').count();
    }, { timeout: 90_000, intervals: [3_000] }).toBe(1);
    await expect(page.getByRole('row', { name: /QA Promociones/ }).getByText('Entregado')).toBeVisible();
    await expect(page.getByText('Costo: 1 mensaje de tu cupo, Bs 0.')).toBeVisible();

    // 5. «BAJA» withdraws the permission for this store.
    const baja = await request.post(api('/promotions/simulated/inbound'), { data: { phone, text: ' baja ' } });
    expect(baja.ok(), await baja.text()).toBe(true);
    const revoked = await db.query(`select revoked_source from public.fastpay_promo_consents where tenant_id = $1::uuid and phone = $2`, [tenant.id, phone]);
    expect(revoked.rows).toEqual([{ revoked_source: 'BAJA' }]);
    await page.reload();
    await page.getByRole('button', { name: new RegExp(offer) }).click({ timeout: 20_000 });
    await expect(page.getByRole('row', { name: /QA Promociones/ }).getByText('Se dio de baja')).toBeVisible({ timeout: 15_000 });

    const cashier = await fixture.createManagerSession('PROMOS2', 'CASHIER');
    const refused = await request.get(api('/staff/promotions'), { headers: { Cookie: `${STAFF_SESSION_COOKIE}=${cashier.token}` } });
    expect(refused.status()).toBe(403);
    expect(errors).toEqual([]);
  } finally {
    await fixture.dispose();
    await db.query(`delete from public.fastpay_promo_campaigns c where c.tenant_id = $1::uuid and exists (
      select 1 from public.fastpay_promo_messages m where m.campaign_id = c.id and m.phone in ($2, $3))`, [tenant.id, phone, failing]);
    await db.query(`delete from public.fastpay_promo_consents where tenant_id = $1::uuid and phone in ($2, $3)`, [tenant.id, phone, failing]);
    if (paymentId) await db.query(`delete from public.tenant_subscription_payments where id = $1::uuid`, [paymentId]);
    if (!tenant.had) await db.query(`delete from public.tenant_subscriptions where tenant_id = $1::uuid`, [tenant.id]);
    await db.query(`update public.orders set status = 'CANCELLED' where tenant_id = $1::uuid and customer_phone like '%' || $2 and status not in ('COMPLETED', 'CANCELLED')`, [tenant.id, phone]);
    await db.end();
  }
});
