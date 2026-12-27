import { expect, test } from '@playwright/test';
import pg from 'pg';

import { env } from '../support/env';

/**
 * An order paid by QR is cancelled in Ops. It waits in «Devoluciones» with no deadline, the customer is
 * told the money goes back, and the return gives everything paid (delivery included) and the whole
 * commission: the order leaves the balance of the business at zero.
 */
test('cancelling an order paid by QR returns everything to the customer', async ({ page, request }) => {
  test.setTimeout(150_000);
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;
  const stamp = Date.now().toString(36);
  const headers = { Origin: env.baseUrl };
  const db = new pg.Client({ connectionString: env.databaseUrl });
  await db.connect();
  const orderIds: string[] = [];
  try {
    const started = await request.post(api('/signup'), {
      data: { plan: 'TIENDA', legalName: 'Lisbeth Rojas', taxId: '1023456789', businessName: `Cancela E2E ${stamp}`, category: 'COMIDA', city: 'Santa Cruz', subdomain: `e2ecancela${stamp}`, firstName: 'Lisbeth', lastName: 'Rojas', email: `e2e.cancela.${stamp}@example.com`, password: 'clave1234', acceptTerms: true },
    });
    expect(started.status(), await started.text()).toBe(201);
    const token = new URL(((await started.json()) as { devConfirmUrl: string }).devConfirmUrl).searchParams.get('token');
    const c = (await (await request.post(api('/signup/confirm'), { data: { token } })).json()) as { tenantCode: string; branchCode: string; userCode: string };
    await page.goto(`/ops?tenantCode=${c.tenantCode}&branchCode=${c.branchCode}`);
    await page.getByLabel('Código de usuario').fill(c.userCode);
    await page.getByLabel('Contraseña').fill('clave1234');
    await page.getByRole('button', { name: 'Ingresar al sistema' }).click();
    await expect(page.getByRole('heading', { name: 'Pedidos de hoy' })).toBeVisible();

    const location = (await (await page.request.get(api('/staff/branch-location'), { headers })).json()) as { revision: string };
    for (const r of [
      await page.request.patch(api('/staff/branch-location'), { headers, data: { address: 'Av. Prueba 100', latitude: -17.800019, longitude: -63.203054, revision: location.revision } }),
      await page.request.post(api('/staff/delivery-zones'), { headers, data: { name: 'Cerca', radiusKm: 5, fee: 10, minimumOrder: 0, etaMin: 20, etaMax: 35, active: true } }),
      await page.request.put(api('/staff/delivery-zones/enabled'), { headers, data: { enabled: true } }),
    ]) expect(r.ok(), await r.text()).toBe(true);
    const product = await db.query<{ id: string }>(
      `with t as (select t.id tenant_id, b.id branch_id from public.tenants t join public.branches b on b.tenant_id=t.id where t.code=$1 and b.code=$2),
            cat as (insert into public.product_categories (tenant_id, name, slug) select tenant_id, 'Bebidas E2E', 'bebidas-e2e' from t returning id),
            p as (insert into public.products (tenant_id, category_id, name) select t.tenant_id, cat.id, 'Jugo E2E' from t, cat returning id),
            bp as (insert into public.branch_products (tenant_id, branch_id, product_id, price) select t.tenant_id, t.branch_id, p.id, 20 from t, p)
       select id::text from p`,
      [c.tenantCode, c.branchCode],
    );

    const order = async (paid: boolean) => {
      const cart = (await (await request.post(api('/carts'), { data: { tenantCode: c.tenantCode, branchCode: c.branchCode } })).json()) as { cartToken?: string; token?: string };
      const cartToken = cart.cartToken ?? cart.token ?? '';
      const added = await request.post(api(`/carts/${cartToken}/items`), { data: { productId: product.rows[0].id, quantity: 2 } });
      expect(added.ok(), await added.text()).toBe(true);
      const data = { cartToken, orderType: 'DELIVERY', customerName: 'Carla E2E', customerPhone: '72121289', deliveryAddress: 'Calle Libertad 310', deliveryLatitude: -17.801, deliveryLongitude: -63.204 };
      const quote = await request.post(api('/orders/delivery-quote'), { data });
      expect(quote.ok(), await quote.text()).toBe(true);
      const { quoteToken } = (await quote.json()) as { quoteToken: string };
      const created = await request.post(api('/orders'), { data: { ...data, deliveryQuoteToken: quoteToken } });
      expect(created.ok(), await created.text()).toBe(true);
      const { trackingToken } = (await created.json()) as { trackingToken: string };
      const { id, order_number } = (await db.query<{ id: string; order_number: string }>('select id::text, order_number::text from public.orders where tracking_token=$1', [trackingToken])).rows[0];
      orderIds.push(id);
      if (paid) {
        await db.query(
          `insert into public.order_payments (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, currency, external_reference, paid_at, verified_at)
           select tenant_id, branch_id, id, 1, 'QR', 'BCP_QR', 'PAID', total, 'BOB', 'E2E-CANCEL-'||id, now(), now() from public.orders where id=$1`,
          [id],
        );
        await db.query("update public.orders set payment_status='PAID', status='CONFIRMED' where id=$1", [id]);
      }
      return { id, trackingToken, number: order_number };
    };
    const paid = await order(true);
    const cooking = await order(true);
    const unpaid = await order(false);

    // R1 «Ventas» in Caja: only what was paid, how, and the return once it is registered.
    const sales = async (query = '') => {
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date());
      const res = await page.request.get(api(`/ops/payments/sales?from=${today}&to=${today}${query}`), { headers });
      expect(res.status(), await res.text()).toBe(200);
      return (await res.json()) as { total: object; byPayment: object[]; byFulfillment: object[]; sales: { id: string }[]; hasMore: boolean };
    };
    const sold = await sales();
    expect(sold).toMatchObject({
      total: { count: 2, amount: 100, refunded: 0, refundedCount: 0 },
      byPayment: [{ code: 'QR', count: 2, amount: 100 }],
      byFulfillment: [{ code: 'DELIVERY', count: 2, amount: 100 }],
      hasMore: false,
    });
    expect(sold.sales.find((o) => o.id === unpaid.id)).toBeUndefined();
    expect(sold.sales.find((o) => o.id === paid.id)).toMatchObject({ amount: 50, deliveryFee: 10, origin: 'ONLINE', cancelled: false, items: [{ name: 'Jugo E2E', quantity: 2 }] });
    expect((await sales('&payment=CASH')).total).toMatchObject({ count: 0, amount: 0 });
    expect((await page.request.get(api('/ops/payments/sales?from=2026-01-02&to=2026-01-01'), { headers })).status()).toBe(400);
    expect((await request.get(api('/ops/payments/sales?from=2026-01-01&to=2026-01-01'))).status()).toBe(401);
    await page.goto('/ops?tab=CASH');
    await page.getByRole('tab', { name: 'Ventas', exact: true }).click();
    await expect(page.getByRole('row', { name: new RegExp(`#${paid.number}.*Tienda en línea.*Delivery.*QR.*Bs 50`) })).toBeVisible();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar para Excel' }).click()]);
    expect(file.suggestedFilename()).toMatch(/^ventas-.*\.xlsx$/);

    // CV1 «Comprobante de venta»: numbered by branch, issued once, and it keeps the data of that moment.
    const receipt = (id: string) => api(`/ops/payments/sales/${id}/receipt`);
    expect((await page.request.get(receipt(unpaid.id), { headers })).status()).toBe(404);
    expect((await request.get(receipt(paid.id))).status()).toBe(401);
    expect(await (await page.request.get(receipt(paid.id), { headers })).json()).toMatchObject({ number: null, ready: true, store: { legalName: 'Lisbeth Rojas', taxId: '1023456789' }, sale: { total: 50, totalInWords: 'Cincuenta 00/100 bolivianos', deliveryFee: 10 } });
    await page.getByRole('button', { name: `Ver el comprobante del pedido #${paid.number}` }).click();
    const sheet = page.getByRole('dialog', { name: /^Comprobante/ });
    await sheet.getByLabel('CI o NIT (opcional)').fill('6234519');
    const [pdf] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: 'Descargar PDF' }).click()]);
    expect(pdf.suggestedFilename()).toBe('comprobante-000001.pdf');
    await expect(page.getByRole('dialog', { name: 'Comprobante N.º 000001' }).getByText('Este documento no es una factura.')).toBeVisible();
    await sheet.getByRole('button', { name: 'Cerrar el comprobante' }).click();
    const settings = { legalName: 'Otra Razón S.R.L.', taxId: '555666777', phone: '', footer: '', paper: 'LETTER' };
    expect((await page.request.put(api('/ops/payments/receipt-settings'), { headers, data: { ...settings, taxId: 'abc' } })).status()).toBe(400);
    expect((await page.request.put(api('/ops/payments/receipt-settings'), { headers, data: settings })).status()).toBe(200);
    // Two tills at once get the same receipt.
    const both = await Promise.all([1, 2].map(() => page.request.post(receipt(cooking.id), { headers, data: { customerName: 'Ana' } })));
    for (const r of both) expect(await r.json()).toMatchObject({ number: '000002', store: { taxId: '555666777' }, customer: { name: 'Ana', document: null } });
    expect(await (await page.request.post(receipt(paid.id), { headers, data: { customerDocument: '999999' } })).json()).toMatchObject({ number: '000001', store: { taxId: '1023456789' }, customer: { document: '6234519' } });

    // CV2: the buyer asks for the receipt from the order page, once and with the same numbering.
    const online = await order(true);
    const mine = (token: string) => api(`/orders/track/${token}/receipt`);
    expect((await request.get(mine(unpaid.trackingToken))).status()).toBe(404);
    expect((await request.get(mine('00000000-0000-4000-8000-000000000000'))).status()).toBe(404);
    expect((await request.post(mine(online.trackingToken), { headers: { Origin: 'https://example.com' }, data: {} })).status()).toBe(403);
    expect((await request.post(mine(online.trackingToken), { data: { customerDocument: '<b>' } })).status()).toBe(400);
    expect(await (await request.get(mine(online.trackingToken))).json()).toMatchObject({ number: null, ready: true });
    await page.goto(`/track/${online.trackingToken}`);
    await page.getByRole('link', { name: /^Comprobante de venta/ }).click();
    await page.getByLabel('Nombre o razón social (opcional)').fill('Ana Gutiérrez');
    await page.getByLabel('CI o NIT (opcional)').fill('6543210');
    await page.getByRole('button', { name: 'Crear comprobante' }).click();
    await expect(page.getByText('N.º 000003')).toBeVisible();
    const [own] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar PDF' }).click()]);
    expect(own.suggestedFilename()).toBe('comprobante-000003.pdf');
    expect(await (await page.request.post(receipt(online.id), { headers, data: { customerName: 'Otra persona' } })).json()).toMatchObject({ number: '000003', customer: { name: 'Ana Gutiérrez', document: '6543210' } });
    await page.goto(`/track/${unpaid.trackingToken}`);
    await expect(page.getByRole('heading', { name: 'Tu pedido', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Comprobante de venta/ })).toHaveCount(0);

    // Only an order paid by QR offers it.
    await page.goto('/ops');
    await page.getByRole('button', { name: `Ver el pedido #${unpaid.number}`, exact: true }).click();
    const unpaidPanel = page.getByRole('dialog', { name: `Pedido #${unpaid.number}` });
    await expect(unpaidPanel).toBeVisible();
    await expect(unpaidPanel.getByRole('button', { name: 'Cancelar pedido' })).toBeHidden();
    await unpaidPanel.getByRole('button', { name: 'Cerrar el pedido' }).click();

    await page.getByRole('button', { name: `Ver el pedido #${paid.number}`, exact: true }).click();
    const panel = page.getByRole('dialog', { name: `Pedido #${paid.number}` });
    await panel.getByRole('button', { name: 'Cancelar pedido' }).click();
    await expect(panel.getByText(/El cliente ya pagó Bs 50 con QR y se le devuelve todo/)).toBeVisible();
    await expect(panel.getByRole('button', { name: 'No cancelar' })).toBeFocused();
    await expect(panel.getByRole('button', { name: 'Iniciar preparación' })).toBeHidden();
    await panel.getByRole('button', { name: 'No cancelar' }).click();
    await expect(panel.getByRole('button', { name: 'Cancelar pedido' })).toBeFocused();
    await panel.getByRole('button', { name: 'Cancelar pedido' }).click();
    await panel.getByRole('button', { name: 'Sí, cancelar' }).click();

    await expect(page.getByText(`Pedido #${paid.number} cancelado. Falta devolver Bs 50`)).toBeFocused();
    // It opens «Devoluciones», and it stays there however old it is.
    const row = page.getByRole('button', { name: new RegExp(`^#${paid.number}.*Falta devolver`) });
    await expect(row).toBeVisible();
    await db.query("update public.order_status_history set changed_at=now()-interval '40 days' where order_id=$1", [paid.id]);
    const listed = (await (await page.request.get(api('/ops/orders/refunds'), { headers })).json()) as { orders: { id: string }[] };
    expect(listed.orders.find((o) => o.id === paid.id)).toMatchObject({ cancelled: true, canRefund: true, deadline: null, paidAmount: 50 });
    expect(listed.orders.find((o) => o.id === unpaid.id)).toBeUndefined();

    // In preparation: the manager or the admin may still cancel; the cashier may not, and nobody once it is ready.
    const status = (s: string, id = cooking.id) => page.request.patch(api(`/ops/orders/${id}/status`), { headers, data: { status: s } });
    const as = (role: string) => db.query('update public.staff_user_branches set role=$2 where tenant_id=(select id from public.tenants where code=$1)', [c.tenantCode, role]);
    const set = (s: string, id = cooking.id) => db.query('update public.orders set status=$2 where id=$1', [id, s]);
    await set('PREPARING');
    await as('CASHIER');
    expect((await page.request.put(api('/ops/payments/receipt-settings'), { headers, data: settings })).status()).toBe(403);
    const refused = await status('CANCELLED');
    expect(refused.status(), await refused.text()).toBe(403);
    await as('ADMIN');
    await set('READY');
    expect((await status('CANCELLED')).status()).toBe(409);
    await set('PREPARING');
    await set('PREPARING', unpaid.id);
    expect((await status('CANCELLED', unpaid.id)).status()).toBe(409);
    await page.goto('/ops');
    await page.getByRole('button', { name: `Ver el pedido #${cooking.number}`, exact: true }).click();
    const cookingPanel = page.getByRole('dialog', { name: `Pedido #${cooking.number}` });
    await cookingPanel.getByRole('button', { name: 'Cancelar pedido' }).click();
    await expect(cookingPanel.getByText(/Ya está en preparación: avisa a cocina/)).toBeVisible();
    await cookingPanel.getByRole('button', { name: 'Sí, cancelar' }).click();
    await expect(page.getByRole('button', { name: new RegExp(`^#${cooking.number}.*Falta devolver`) })).toBeVisible();

    const buyer = await page.context().browser()!.newPage();
    await buyer.goto(`${env.baseUrl}/track/${paid.trackingToken}`);
    await expect(buyer.getByText(/Te devolvemos los Bs 50 que pagaste/)).toBeVisible();

    await row.click();
    await page.getByRole('button', { name: 'Registrar devolución' }).click();
    const form = page.getByRole('dialog', { name: `Devolver pedido #${paid.number}` });
    await expect(form.getByRole('checkbox')).toHaveCount(0);
    await expect(form.getByLabel('Motivo')).toBeHidden();
    await form.getByLabel('Carnet').fill('6234519 SC');
    await form.getByLabel('Número de cuenta').fill('4011223358');
    await form.getByRole('button', { name: 'Registrar devolución' }).click();
    await expect(page.getByText(/^Devolución registrada, Bs 50/)).toBeVisible();

    expect((await sales()).total).toMatchObject({ count: 3, amount: 150, refunded: 50, refundedCount: 1 });

    expect(await (await page.request.get(receipt(paid.id), { headers })).json()).toMatchObject({ number: '000001', refund: { amount: 50, remaining: 0 } });

    const ledger = await db.query<{ kind: string; total: string }>('select kind, sum(amount)::text as total from public.tenant_ledger_entries where order_id=$1 group by kind', [paid.id]);
    const sum = Object.fromEntries(ledger.rows.map((r) => [r.kind, Number(r.total)]));
    expect(sum).toMatchObject({ SALE: 50, REFUND: -50 });
    expect(Object.values(sum).reduce((a, b) => a + b, 0)).toBeCloseTo(0);
    const again = await page.request.post(api(`/ops/orders/${paid.id}/refund`), { headers, data: { account: { bank: 'Banco Unión', accountNumber: '4011223358', holderName: 'Carla E2E', holderDocument: '6234519' } } });
    expect(again.status()).toBe(409);

    await buyer.reload();
    await expect(buyer.getByRole('heading', { name: 'En devolución' })).toBeVisible();
    await expect(buyer.getByText('El pedido se canceló. Se devuelve todo lo que pagaste.')).toBeVisible();
    await buyer.close();
  } finally {
    // The return must not wait for a transfer in the next cut.
    await db.query('delete from public.order_refunds where order_id = any($1::uuid[])', [orderIds]);
    await db.query('delete from public.tenant_ledger_entries where order_id = any($1::uuid[])', [orderIds]);
    await db.end();
  }
});
