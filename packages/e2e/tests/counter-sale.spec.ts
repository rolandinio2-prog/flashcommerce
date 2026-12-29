import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';

/**
 * T7 «Caja, nueva venta»: a garment sold at the counter. The cash has to cover the total, in the window and
 * in the API; collecting it creates one order with its change. A sale left without paying waits in «Por cobrar».
 */
test('a counter sale is collected in cash only when the money covers it', async ({ page, request }) => {
  test.setTimeout(150_000);
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;
  const stamp = Date.now().toString(36);
  const headers = { Origin: env.baseUrl };
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  try {
    const started = await request.post(api('/signup'), {
      data: { plan: 'TIENDA', legalName: 'Lisbeth Rojas', taxId: '1023456789', businessName: `Mostrador E2E ${stamp}`, category: 'ROPA', city: 'Santa Cruz', subdomain: `e2emostrador${stamp}`, firstName: 'Lisbeth', lastName: 'Rojas', email: `e2e.mostrador.${stamp}@example.com`, password: 'clave1234', acceptTerms: true },
    });
    expect(started.status(), await started.text()).toBe(201);
    const token = new URL(((await started.json()) as { devConfirmUrl: string }).devConfirmUrl).searchParams.get('token');
    const c = (await (await request.post(api('/signup/confirm'), { data: { token } })).json()) as { tenantCode: string; branchCode: string; userCode: string };
    await db.query(
      `with t as (select t.id tenant_id, b.id branch_id from public.tenants t join public.branches b on b.tenant_id=t.id where t.code=$1 and b.code=$2),
            cat as (insert into public.product_categories (tenant_id, name, slug) select tenant_id, 'Pantalones E2E', 'pantalones-e2e' from t returning id),
            p as (insert into public.products (tenant_id, category_id, name) select t.tenant_id, cat.id, 'Pantalón E2E' from t, cat returning id)
       insert into public.branch_products (tenant_id, branch_id, product_id, price) select t.tenant_id, t.branch_id, p.id, 40 from t, p`,
      [c.tenantCode, c.branchCode],
    );
    // The size needs its parent already stored.
    await db.query(
      `with t as (select t.id tenant_id, b.id branch_id, p.id parent_id, p.category_id from public.tenants t join public.branches b on b.tenant_id=t.id join public.products p on p.tenant_id=t.id and p.name='Pantalón E2E' where t.code=$1 and b.code=$2),
            s as (insert into public.products (tenant_id, category_id, name, presentation_parent_id, presentation_label) select tenant_id, category_id, 'Pantalón E2E (Talla M)', parent_id, 'Talla M' from t returning id)
       insert into public.branch_products (tenant_id, branch_id, product_id, price) select t.tenant_id, t.branch_id, s.id, 40 from t, s`,
      [c.tenantCode, c.branchCode],
    );

    await page.goto(`/ops?tenantCode=${c.tenantCode}&branchCode=${c.branchCode}`);
    await page.getByLabel('Código de usuario').fill(c.userCode);
    await page.getByLabel('Contraseña').fill('clave1234');
    await page.getByRole('button', { name: 'Ingresar al sistema' }).click();
    await expect(page.getByRole('heading', { name: 'Todavía no hay pedidos' })).toBeVisible();
    await page.getByRole('button', { name: 'Registrar una venta en Caja' }).click();

    const cart = page.getByRole('complementary', { name: 'Venta en mostrador' });
    const dialog = page.getByRole('dialog');
    const addSize = async () => {
      await page.getByRole('button', { name: /^Pantalón E2E/ }).click();
      await dialog.getByRole('button', { name: /^M/ }).click();
      await dialog.getByRole('button', { name: 'Agregar a la venta, Bs 40' }).click();
      await expect(cart.getByText('Talla M')).toBeVisible();
    };
    await addSize();
    await cart.getByRole('button', { name: 'Cobrar en efectivo' }).click();
    const confirm = dialog.getByRole('button', { name: 'Confirmar Bs 40' });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel('Efectivo recibido').fill('30');
    await expect(dialog.getByText('Falta para cubrir el total')).toBeVisible();
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel('Efectivo recibido').press('Enter');
    const count = async () => Number((await db.query<{ n: string }>('select count(*) n from public.orders o join public.tenants t on t.id=o.tenant_id where t.code=$1', [c.tenantCode])).rows[0].n);
    expect(await count()).toBe(0);

    await dialog.getByRole('button', { name: 'Bs 50' }).click();
    await expect(dialog.getByText('Cambio a entregar')).toBeVisible();
    await confirm.click();
    await expect(page.getByRole('heading', { name: 'Pago confirmado' })).toBeVisible();
    await expect(page.getByText(/Entrega Bs 10 de cambio/)).toBeVisible();
    expect(await count()).toBe(1);

    // Ops shows what to prepare with its size apart from the name.
    const list = (await (await page.request.get(api('/ops/orders'), { headers })).json()) as { orders: { paymentStatus: string; total: number; items: { variant: string | null; imageUrl: string | null }[] }[] };
    expect(list.orders[0]).toMatchObject({ paymentStatus: 'PAID', total: 40, items: [{ variant: 'Talla M' }] });

    // A sale that was not collected stays to collect: the API refuses less money than the total.
    await page.getByRole('button', { name: 'Empezar otra venta' }).click();
    await addSize();
    const draft = (await (await page.request.get(api('/ops/pos/current'), { headers })).json()) as { cart: { token: string; revision: string } };
    const sale = await page.request.post(api('/ops/pos/checkout'), { headers, data: { cartToken: draft.cart.token, orderType: 'TAKEAWAY', expectedTotal: 40, expectedRevision: draft.cart.revision, customerName: '', customerPhone: '', customerNotes: '' } });
    expect(sale.ok(), await sale.text()).toBe(true);
    const { id } = (await sale.json()) as { id: string };
    const short = await page.request.post(api(`/ops/payments/orders/${id}/cash`), { headers: { ...headers, 'Idempotency-Key': crypto.randomUUID() }, data: { cashReceivedAmount: '39.99', terminalReference: 'CAJA-01' } });
    expect(short.status(), await short.text()).toBe(400);
    expect((await db.query('select payment_status from public.orders where id=$1', [id])).rows[0].payment_status).not.toBe('PAID');
    await page.goto(`/ops?tenantCode=${c.tenantCode}&branchCode=${c.branchCode}&tab=CASH`);
    await page.getByRole('tab', { name: 'Por cobrar, 1' }).click();
    await page.getByRole('button', { name: /^#\d+/ }).click();
    await expect(page.getByRole('button', { name: 'Cobrar Bs 40 en efectivo' })).toBeVisible();

    // Below 1280 the board is one state at a time.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/ops?tenantCode=${c.tenantCode}&branchCode=${c.branchCode}`);
    await page.getByRole('button', { name: /^Por confirmar pago, 1/ }).click();
    await expect(page.getByText('Falta pagar')).toBeVisible();
  } finally {
    await db.end();
  }
});
