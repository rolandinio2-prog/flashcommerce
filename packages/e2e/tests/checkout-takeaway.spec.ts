import { expect, test } from '@playwright/test';

import { env } from '../support/env';
import { STAFF_SESSION_COOKIE, StaffFixture } from '../support/staff-fixture';

/**
 * Customer checkout through the public menu (flash-menu-client):
 * cart -> checkout -> first-time customer registration -> take-away -> QR
 * payment -> simulated QR payment (Admin dev tool) -> order confirmed.
 * Safety net for refactors of the menu/checkout component.
 * Runs at phone width: the phone layout is the same for every store style (W1), while on a
 * computer Mostrador and Libreta show the order beside the menu and have no «Ver mi pedido».
 */
test.use({ viewport: { width: 390, height: 844 } });

test('checkout: take-away order with simulated QR payment', async ({ page, request }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. Cart
  await page.goto(`/menu/${env.tenantCode}/${env.branchCode}`);
  // Design v3: a drink with presentations opens a sheet to choose one.
  const choose = page.getByRole('button', { name: /^Elegir Coca-Cola/ }).first();
  await expect(choose).toBeEnabled({ timeout: 30_000 });
  await choose.click();
  const add = page.getByRole('dialog').getByRole('button', { name: 'Agregar Coca-Cola · Personal al pedido' });
  await expect(add).toBeEnabled({ timeout: 30_000 });
  await add.click();
  await page.getByRole('button', { name: 'Ver mi pedido' }).click();
  const cart = page.getByRole('dialog', { name: 'Tu pedido' });
  await expect(cart.getByRole('heading', { name: 'Coca-Cola · Personal' })).toBeVisible();
  await cart.getByRole('button', { name: 'Agregar una unidad de Coca-Cola · Personal' }).click();
  await expect(cart.getByRole('group', { name: 'Cantidad de Coca-Cola · Personal' }).getByRole('status')).toHaveText('2');
  await cart.getByRole('button', { name: /^Continuar/ }).click();

  // 2. Checkout: take-away + first-time customer (unique test phone)
  const checkout = page.getByRole('dialog', { name: 'Confirma tu pedido' });
  await checkout.getByRole('radio', { name: /Retiro en la tienda/ }).check();
  await expect(checkout).toContainText(/Total\s*Bs 24(?!\d)/);
  // With the FastPay account on (stage 3) a guest gives only name and phone; before, they also created a PIN.
  const account = await request.get(`${env.apiUrl}/api/v1/account/status`);
  const guest = account.ok() && ((await account.json()) as { phoneSignIn: boolean }).phoneSignIn;
  if (!guest) await checkout.getByRole('button', { name: 'Primera vez' }).click();
  const customer = checkout.getByRole('region', { name: /^Tus datos/ });
  const phone = '7' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
  await customer.getByRole('textbox', { name: 'Nombre completo' }).fill('QA Checkout');
  await customer.getByRole('textbox', { name: /Celular/i }).fill(phone);
  if (guest) await expect(customer.getByRole('button', { name: 'Ingresar' })).toBeVisible();
  else {
    await customer.getByRole('textbox', { name: /Código de recuperación/i }).fill('246810');
    await expect(customer.getByRole('status')).toHaveText(/Datos verificados/, { timeout: 20_000 });
  }

  // 3. Confirm -> order + QR
  const confirm = checkout.getByRole('button', { name: /^Pagar con QR/ });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  // Design v3: while the QR is unpaid the order dialog is the "Paga con QR" screen.
  const received = page.getByRole('dialog', { name: /^(Paga con QR|Pedido (recibido|confirmado))$/ });
  await expect(page.getByRole('dialog', { name: 'Paga con QR' })).toBeVisible({ timeout: 30_000 });
  const orderText = await received.getByText(/Pedido #\d+/).first().textContent();
  const orderNumber = Number(/#(\d+)/.exec(orderText ?? '')?.[1]);
  expect(orderNumber).toBeGreaterThan(0);
  // BCP sandbox returns an image (alt "QR de pago BCP"); the MOCK provider (staging) a QR drawn as SVG.
  // Both show the scan instructions only when a QR is available.
  await expect(received.getByText('Esperando tu pago')).toBeVisible();
  await expect(received.locator('img[alt^="QR de pago"], svg[aria-label="QR de pago"]').first()).toBeVisible();
  await expect(received).toContainText('Bs 24');

  // Reloading with the QR unpaid brings it back once; after the buyer closes it, polling (5 s) leaves it closed.
  const paymentRead = () => page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes('/api/v1/payments/orders/') && r.ok(), { timeout: 20_000 });
  const openOrder = page.getByRole('button', { name: new RegExp(`^Ver pedido #${orderNumber}\\b`) });
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'Paga con QR' })).toBeVisible({ timeout: 30_000 });
  await received.getByRole('button', { name: 'Volver al menú' }).first().click();
  await expect(received).toBeHidden();
  await paymentRead();
  await paymentRead();
  await expect(openOrder).toBeVisible();
  await expect(received).toBeHidden();
  await openOrder.click();
  await expect(page.getByRole('dialog', { name: 'Paga con QR' })).toBeVisible();

  const fixture = await StaffFixture.open();
  try {
    expect(await fixture.orderState(orderNumber)).toMatchObject({
      orderType: 'TAKEAWAY', total: '24.00', paymentStatus: expect.stringMatching(/^(CREATED|AWAITING_CONFIRMATION)$/),
    });

    // 4. Simulated QR payment through the existing Admin dev tool (normal payment flow server-side)
    const admin = await fixture.createManagerSession('CHECKOUT-ADMIN', 'ADMIN');
    const cookie = `${STAFF_SESSION_COOKIE}=${admin.token}`;
    const status = await request.get(`${env.baseUrl}/api/v1/staff/admin/dev-payments/status`, { headers: { cookie } });
    test.skip(!status.ok() || (await status.json()).enabled === false, 'QR simulator disabled in this environment');
    const simulated = await request.post(
      `${env.baseUrl}/api/v1/staff/admin/dev-payments/orders/${orderNumber}/simulate-qr-paid`,
      { headers: { cookie, Origin: env.baseUrl }, data: {} },
    );
    expect(simulated.status(), await simulated.text()).toBeLessThan(300);

    // 5. Customer screen leaves "waiting" by itself; order is paid in the database.
    await expect(page.getByRole('dialog', { name: 'Pedido confirmado' })).toBeVisible({ timeout: 30_000 });
    await expect(received.getByText('Esperando confirmación')).toHaveCount(0);
    // Paid, its main button has the colour of the store.
    const colours = await received.getByRole('button', { name: 'Ver estado del pedido' }).evaluate((button) => {
      const probe = document.querySelector('main')!.appendChild(document.createElement('i'));
      probe.style.color = 'var(--primario)';
      const store = getComputedStyle(probe).color;
      probe.remove();
      return { store, button: getComputedStyle(button).backgroundColor };
    });
    expect(colours.button).toBe(colours.store);
    await expect.poll(async () => (await fixture.orderState(orderNumber))?.paymentStatus, { timeout: 20_000 }).toBe('PAID');

    // 6. "Mis pedidos" lists the order for this browser/customer.
    await received.getByRole('button', { name: 'Volver al menú' }).click();
    await expect(received).toBeHidden();
    await page.getByRole('button', { name: /^Mis pedidos/ }).first().click();
    const vault = page.locator('dialog[open]').filter({ hasText: /Mis pedidos/ });
    await expect(vault).toBeVisible({ timeout: 15_000 });
    await expect(vault).toContainText(new RegExp(`Pedido #${orderNumber}(?!\\d)`), { timeout: 20_000 });
    await expect(vault).toContainText('Pagado');

    // 7. Coming back with the order already paid shows the store, not the order.
    await page.reload();
    await expect(openOrder).toBeVisible({ timeout: 30_000 });
    await paymentRead();
    await expect(received).toBeHidden();
  } finally {
    await fixture.dispose();
  }
  expect(errors).toEqual([]);
});
