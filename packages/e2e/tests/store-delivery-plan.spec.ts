import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';

type Plan = { planCode: string; nextPlanCode: string | null };
type Payment = { id: string; status: string; planName: string; kind: string };

/**
 * V6: a new restaurant on the plan Tienda (no FastPay drivers) delivers with its own delivery. An additional
 * order leaves on its own, Seguimiento and the customer see the company, nothing about FastPay drivers or
 * cash is offered, and they appear as soon as the store pays the difference for Tienda + Envíos.
 */
test('plan Tienda: own delivery, no FastPay drivers until the upgrade is paid', async ({ page, request }) => {
  test.setTimeout(240_000);
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;
  const stamp = Date.now().toString(36);
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  try {
    const started = await request.post(api('/signup'), {
      data: { plan: 'TIENDA', legalName: 'Lisbeth Rojas', taxId: '1023456789', businessName: `Comida E2E ${stamp}`, category: 'COMIDA', city: 'Santa Cruz', subdomain: `e2ecomida${stamp}`, firstName: 'Lisbeth', lastName: 'Rojas', email: `e2e.comida.${stamp}@example.com`, password: 'clave1234', acceptTerms: true },
    });
    expect(started.status(), await started.text()).toBe(201);
    const token = new URL(((await started.json()) as { devConfirmUrl: string }).devConfirmUrl).searchParams.get('token');
    const c = (await (await request.post(api('/signup/confirm'), { data: { token } })).json()) as { tenantCode: string; branchCode: string; userCode: string };

    await page.goto(`/ops?tenantCode=${c.tenantCode}&branchCode=${c.branchCode}`);
    await page.getByLabel('Código de usuario').fill(c.userCode);
    await page.getByLabel('Contraseña').fill('clave1234');
    await page.getByRole('button', { name: 'Ingresar al sistema' }).click();
    await expect(page.getByRole('heading', { name: 'Pedidos de hoy' })).toBeVisible();

    const headers = { Origin: env.baseUrl };
    const access = (await (await page.request.get(api('/ops/access'), { headers })).json()) as { products: string[]; services: string[] };
    expect(access.products).not.toContain('DELIVERY');
    expect(access.services).toContain('DELIVERY');

    // Nothing about FastPay drivers or cash: not on screen, not in the API.
    await page.goto('/admin?section=team');
    await expect(page.getByRole('form', { name: 'Nuevo operador' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Repartidores', exact: true })).toBeHidden();
    await page.goto('/admin?section=branch');
    await expect(page.getByRole('heading', { name: 'Servicios de la sucursal' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Guardar servicios' })).toBeVisible();
    await expect(page.getByText('Efectivo al recibir')).toBeHidden();
    const driver = { firstName: 'Juan', lastName: 'Prueba', identityDocument: '1234567', phone: '70011223', email: `e2e.driver.${stamp}@example.com`, vehiclePlate: '1234ABC' };
    const refused = await page.request.post(api('/staff/drivers'), { headers, data: driver });
    expect(refused.status(), await refused.text()).toBe(409);

    // Location, one zone and one product, then delivery on.
    const location = (await (await page.request.get(api('/staff/branch-location'), { headers })).json()) as { revision: string };
    const origin = { latitude: -17.800019, longitude: -63.203054 };
    const saved = await page.request.patch(api('/staff/branch-location'), { headers, data: { address: 'Av. Prueba 100', ...origin, revision: location.revision } });
    expect(saved.status(), await saved.text()).toBe(200);
    const zone = await page.request.post(api('/staff/delivery-zones'), { headers, data: { name: 'Cerca', radiusKm: 5, fee: 10, minimumOrder: 0, etaMin: 20, etaMax: 35, active: true } });
    expect(zone.status(), await zone.text()).toBe(201);
    const on = await page.request.put(api('/staff/delivery-zones/enabled'), { headers, data: { enabled: true } });
    expect(on.status(), await on.text()).toBe(200);
    const cod = await page.request.patch(api('/ops/branch-configuration/payments'), { headers, data: { cashOnDelivery: true, reason: 'Prueba automática' } });
    expect(cod.status(), await cod.text()).toBe(409);
    const product = await db.query<{ id: string }>(
      `with t as (select t.id tenant_id, b.id branch_id from public.tenants t join public.branches b on b.tenant_id=t.id where t.code=$1 and b.code=$2),
            cat as (insert into public.product_categories (tenant_id, name, slug) select tenant_id, 'Bebidas E2E', 'bebidas-e2e' from t returning id),
            p as (insert into public.products (tenant_id, category_id, name) select t.tenant_id, cat.id, 'Jugo E2E' from t, cat returning id),
            bp as (insert into public.branch_products (tenant_id, branch_id, product_id, price) select t.tenant_id, t.branch_id, p.id, 20 from t, p)
       select id::text from p`,
      [c.tenantCode, c.branchCode],
    );

    const order = async (customerNotes: string, additionalToTrackingToken?: string) => {
      const cart = (await (await request.post(api('/carts'), { data: { tenantCode: c.tenantCode, branchCode: c.branchCode } })).json()) as { cartToken?: string; token?: string };
      const cartToken = cart.cartToken ?? cart.token ?? '';
      const added = await request.post(api(`/carts/${cartToken}/items`), { data: { productId: product.rows[0].id, quantity: 1 } });
      expect(added.status(), await added.text()).toBeLessThan(300);
      const data = { cartToken, orderType: 'DELIVERY', customerName: 'Carla E2E', customerPhone: '72121289', customerNotes, deliveryAddress: 'Calle Libertad 310', deliveryLatitude: -17.801, deliveryLongitude: -63.204, ...(additionalToTrackingToken ? { additionalToTrackingToken } : {}) };
      const quote = await request.post(api('/orders/delivery-quote'), { data });
      expect(quote.status(), await quote.text()).toBeLessThan(300);
      const { quoteToken } = (await quote.json()) as { quoteToken: string };
      const created = await request.post(api('/orders'), { data: { ...data, deliveryQuoteToken: quoteToken } });
      expect(created.status(), await created.text()).toBeLessThan(300);
      const { trackingToken } = (await created.json()) as { trackingToken: string };
      const row = await db.query<{ id: string }>(
        `with o as (select id, tenant_id, branch_id, total from public.orders where tracking_token=$1),
              pay as (insert into public.order_payments (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, currency, external_reference, paid_at, verified_at)
                      select tenant_id, branch_id, id, 1, 'QR', 'BCP_QR', 'PAID', total, 'BOB', 'E2E-V6-'||id, now(), now() from o)
         select id::text from o`,
        [trackingToken],
      );
      await db.query("update public.orders set payment_status='PAID', status='CONFIRMED' where id=$1", [row.rows[0].id]);
      return { id: row.rows[0].id, trackingToken };
    };
    const first = await order('Portón verde');
    const second = await order('Portón verde', first.trackingToken);

    // Each order has its own delivery, so each one can be sent.
    const deliveries = await db.query<{ order_id: string; carrier: string }>('select order_id::text, carrier from public.deliveries where order_id = any($1::uuid[])', [[first.id, second.id]]);
    expect(deliveries.rows).toHaveLength(2);
    expect(deliveries.rows.every((d) => d.carrier === 'STORE')).toBe(true);
    for (const o of [first, second]) {
      const sent = await page.request.post(api(`/ops/store-delivery/orders/${o.id}/send`), { headers, data: { carrier: 'YANGO' } });
      expect(sent.status(), await sent.text()).toBe(201);
    }

    // Seguimiento names the company and never a missing driver.
    // S0bhFh: the order panel tells who carries it and since when.
    await page.goto('/ops');
    await page.getByRole('button', { name: /^Ver el pedido #/ }).first().click();
    await expect(page.getByText(/^Envío con tu delivery\. En camino desde las \d{1,2}:\d{2}/)).toBeVisible();
    await expect(page.getByText('Calle Libertad 310', { exact: true })).toBeVisible();
    // «Historial» has the stored steps, in order, and only of this business.
    const history = page.getByRole('region', { name: 'Historial' }).getByRole('listitem');
    await expect(history.first()).toContainText('Pedido recibido desde la tienda en línea');
    await expect(history.filter({ hasText: 'Pagado con QR' })).toHaveCount(1);
    await expect(history.last()).toContainText('En camino con Yango');
    const foreign = await db.query<{ id: string }>('select o.id::text from public.orders o join public.tenants t on t.id=o.tenant_id where t.code=$1 limit 1', [env.tenantCode]);
    for (const id of [randomUUID(), ...foreign.rows.map((r) => r.id)])
      expect((await page.request.get(api(`/ops/orders/${id}/history`), { headers })).status()).toBe(404);
    // The actions stay in sight on a short screen, without scrolling.
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 1024, height: 420 });
    await expect(page.getByRole('dialog', { name: /^Pedido #/ }).getByRole('button', { name: 'Marcar como entregado' })).toBeInViewport({ ratio: 1 });
    // On a very low screen the bar goes at the end of the panel, so it never covers the order.
    await page.setViewportSize({ width: 844, height: 390 });
    const done = page.getByRole('dialog', { name: /^Pedido #/ }).getByRole('button', { name: 'Marcar como entregado' });
    expect(await done.evaluate((b) => getComputedStyle(b.parentElement!.closest('[class*="panelActions"]')!).position)).toBe('static');
    await done.scrollIntoViewIfNeeded();
    await expect(done).toBeInViewport({ ratio: 1 });
    await page.setViewportSize(viewport);
    // kj7kT: the same dialog that sent it changes its data.
    await page.getByRole('button', { name: 'Cambiar datos del envío' }).last().click();
    const dialog = page.getByRole('dialog', { name: 'Cambiar datos del envío' });
    await expect(dialog.getByText(/^Para: /)).toBeVisible();
    await expect(dialog.getByLabel('Link de seguimiento (opcional)')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();

    await page.goto('/tracking');
    const list = page.getByRole('list', { name: 'Envíos en reparto' });
    await expect(list.getByRole('button')).toHaveCount(2);
    await expect(list.getByText('Yango').first()).toBeVisible();
    await expect(page.getByText('Sin repartidor')).toHaveCount(0);

    // The customer has the page open when the store adds the driver and the link.
    const customer = await page.context().newPage();
    await customer.goto(`/track/${first.trackingToken}`);
    await expect(customer.getByRole('heading', { name: 'Tu envío', exact: true })).toBeVisible();
    await expect(customer.getByText('Marco')).toBeHidden();
    const changed = await page.request.patch(api(`/ops/store-delivery/orders/${first.id}`), { headers, data: { carrier: 'YANGO', driver: 'Marco, 76543210', trackingUrl: 'https://yango.com/track/e2e' } });
    expect(changed.status(), await changed.text()).toBe(200);
    await expect(customer.getByText('Marco')).toBeVisible({ timeout: 45_000 });
    await expect(customer.getByRole('link', { name: /Abrir seguimiento de Yango/ })).toBeVisible();
    await customer.close();

    const banner = async () => ((await (await page.request.get(api('/ops/first-steps'), { headers })).json()) as { trial: unknown }).trial;
    expect(await banner()).not.toBeNull();

    // One month paid, then «Activar ahora»: opening the QR changes nothing until it is paid.
    const pay = async (data: object) => {
      const r = await page.request.post(api('/ops/plan/payments'), { headers, data: { phone: '70012345', ...data } });
      expect(r.status(), await r.text()).toBe(201);
      return (await r.json()) as Payment;
    };
    const simulate = async (id: string) => {
      const r = await page.request.post(api(`/ops/plan/payments/${id}/simulate-paid`), { headers, data: {} });
      expect(r.status(), await r.text()).toBe(201);
    };
    const plan = async () => (await (await page.request.get(api('/ops/plan'), { headers })).json()) as Plan;
    await simulate((await pay({})).id);
    expect(await banner()).toBeNull();

    await page.goto('/admin?section=plan');
    await page.getByRole('button', { name: 'Activar Completo ahora' }).click();
    await page.getByRole('button', { name: /^Pagar .* con QR y activar$/ }).click();
    const phone = page.getByLabel('Tu número de celular');
    await expect(page.getByText('Esperando tu pago').or(phone)).toBeVisible();
    if (await phone.isVisible()) {
      await phone.fill('70012345');
      await page.getByRole('button', { name: /^Pagar .* con QR y activar$/ }).click();
      await expect(page.getByText('Esperando tu pago')).toBeVisible();
    }
    expect(await plan()).toMatchObject({ planCode: 'TIENDA', nextPlanCode: null });

    // The open QR is for Completo: asking for another plan makes another QR; the same plan reuses it.
    const envios = await pay({ upgrade: true, plan: 'TIENDA_ENVIOS' });
    expect(envios).toMatchObject({ status: 'CREATED', kind: 'UPGRADE', planName: 'Tienda + Envíos' });
    expect((await pay({ upgrade: true, plan: 'TIENDA_ENVIOS' })).id).toBe(envios.id);
    await simulate(envios.id);
    expect(await plan()).toMatchObject({ planCode: 'TIENDA_ENVIOS', nextPlanCode: null });

    // Now the drivers are there.
    await page.goto('/admin?section=team');
    await page.getByRole('button', { name: 'Repartidores', exact: true }).click();
    await expect(page.getByRole('form', { name: /^(Invitar repartidor|Nuevo repartidor)$/ })).toBeVisible();
    await page.goto('/admin?section=branch');
    await expect(page.getByText('Efectivo al recibir')).toBeVisible();
  } finally {
    await db.end();
  }
});
