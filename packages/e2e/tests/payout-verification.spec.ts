import { expect, test } from '@playwright/test';
import { deflateSync } from 'node:zlib';

import { env } from '../support/env';
import { platformLogin, withOperator } from '../support/platform-fixture';

function png(rgb: [number, number, number]): Buffer {
  const crc = (buf: Buffer) => {
    let c = ~0;
    for (const b of buf) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.from(type);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(8, 0);
  ihdr.writeUInt32BE(8, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(8).fill(rgb).flat())]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(Array(8).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * A3: a self-signup store sends who collects and where; the platform asks for a correction, the seller
 * sends it again and the platform approves it. Only then the store counts as verified.
 */
test('payout verification: send, correction, resend and approval', async ({ page, browser, request }) => {
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;
  const stamp = Date.now().toString(36);
  const subdomain = `e2ecobros${stamp}`;
  const name = `Cobros E2E ${stamp}`;
  const started = await request.post(api('/signup'), {
    data: { plan: 'TIENDA', legalName: 'Lisbeth Rojas', taxId: '1023456789', businessName: name, category: 'ROPA', city: 'Santa Cruz', subdomain, firstName: 'Lisbeth', lastName: 'Rojas', email: `e2e.cobros.${stamp}@example.com`, password: 'clave1234', acceptTerms: true },
  });
  expect(started.status(), await started.text()).toBe(201);
  const token = new URL(((await started.json()) as { devConfirmUrl: string }).devConfirmUrl).searchParams.get('token');
  const confirmed = (await (await request.post(api('/signup/confirm'), { data: { token } })).json()) as { tenantCode: string; branchCode: string; userCode: string };

  // The seller signs in and opens «Activa tus cobros» from the first steps.
  await page.goto(`/ops?tenantCode=${confirmed.tenantCode}&branchCode=${confirmed.branchCode}`);
  await page.getByLabel('Código de usuario').fill(confirmed.userCode);
  await page.getByLabel('Contraseña').fill('clave1234');
  await page.getByRole('button', { name: 'Ingresar al sistema' }).click();
  await expect(page.getByRole('heading', { name: 'Pedidos de hoy' })).toBeVisible();
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Activar cobros' }).click();
  await expect(page.getByRole('heading', { name: 'Activa tus cobros' })).toBeVisible();
  await expect(page.getByLabel('Nombre completo, como en tu CI')).toHaveValue('Lisbeth Rojas');

  // Missing photos are explained; then the full form is sent.
  await page.getByLabel('Número de CI').fill('7845123');
  await page.getByLabel('Expedido en').selectOption('Santa Cruz');
  await page.getByLabel('Banco').selectOption('Banco de Crédito de Bolivia');
  await page.getByLabel('Número de cuenta').fill('701-5048213-3-62');
  await page.getByRole('button', { name: 'Enviar para revisión' }).click();
  await expect(page.getByText('Sube la foto del anverso de tu CI.')).toBeVisible();
  await page.getByLabel('Foto del anverso').setInputFiles({ name: 'anverso.png', mimeType: 'image/png', buffer: png([30, 90, 200]) });
  await expect(page.getByText('Foto del anverso lista')).toBeVisible();
  await page.getByLabel('Foto del reverso').setInputFiles({ name: 'reverso.png', mimeType: 'image/png', buffer: png([200, 90, 30]) });
  await expect(page.getByText('Foto del reverso lista')).toBeVisible();
  await page.getByRole('button', { name: 'Enviar para revisión' }).click();
  await expect(page.getByRole('heading', { name: 'Estamos revisando tus datos' })).toBeVisible();

  await withOperator(async ({ email, password }) => {
    // The operator asks for a correction from «Por verificar».
    const ctx = await browser.newContext();
    const console = await ctx.newPage();
    await console.goto('/platform?ver=verificar');
    await console.getByLabel('Correo').fill(email);
    await console.getByLabel('Contraseña').fill(password);
    await console.getByRole('button', { name: 'Entrar' }).click();
    await expect(console.getByRole('heading', { name: 'Por verificar', level: 1 })).toBeVisible({ timeout: 20_000 });
    // The top bar shows how many stores are waiting.
    await expect(console.getByRole('navigation', { name: 'Consola' }).getByRole('button', { name: /Por verificar\s*,\s*\d+ tiendas?/ })).toBeVisible();
    await console.getByRole('button', { name: new RegExp(name) }).click();
    await expect(console.getByRole('heading', { name, level: 2 })).toBeVisible();
    await expect(console.getByText('El titular de la cuenta coincide con el del CI.')).toBeVisible();
    await console.getByRole('button', { name: 'Pedir corrección' }).click();
    await console.getByRole('radio', { name: 'Cuenta bancaria' }).click();
    await console.getByLabel('Motivo, lo verá el vendedor').fill('La cuenta está a nombre de otra persona. Usa una cuenta a nombre de Lisbeth Rojas.');
    await console.getByRole('button', { name: 'Enviar corrección' }).click();
    await expect(console.getByText(`Pedimos a ${name} que corrija un dato.`)).toBeVisible();
    await ctx.close();

    // The seller sees what to fix and sends it again.
    await page.reload();
    await expect(page.getByText('Revisamos tus datos y falta corregir uno')).toBeVisible();
    await expect(page.getByText('Foto del anverso lista')).toBeVisible();
    await page.getByLabel('Número de cuenta').fill('701-5048213-3-99');
    await page.getByRole('button', { name: 'Volver a enviar' }).click();
    await expect(page.getByRole('heading', { name: 'Estamos revisando tus datos' })).toBeVisible();

    // Approved through the API; the store is verified and the seller sees its payouts active.
    const headers = await platformLogin(request, email, password);
    const queue = (await (await request.get(api('/platform/verifications'), { headers })).json()) as { items: { tenantId: string; name: string }[] };
    const item = queue.items.find((x) => x.name === name)!;
    expect(item).toBeTruthy();
    const detail = (await (await request.get(api(`/platform/verifications/${item.tenantId}`), { headers })).json()) as { account: { accountNumber: string; updatedAt: string }; frontDocumentId: string };
    expect(detail.account.accountNumber).toBe('701-5048213-3-99');
    expect((await request.get(api(`/platform/verifications/${item.tenantId}/documents/${detail.frontDocumentId}`), { headers })).headers()['content-type']).toContain('image/');
    const approve = (data: object) => request.post(api(`/platform/verifications/${item.tenantId}/approve`), { headers, data });
    // Only the account the operator saw can be approved, and once.
    expect((await approve({})).status()).toBe(409);
    expect((await approve({ accountUpdatedAt: '2020-01-01 00:00:00+00' })).status()).toBe(409);
    expect((await approve({ accountUpdatedAt: detail.account.updatedAt })).status()).toBe(200);
    expect((await approve({ accountUpdatedAt: detail.account.updatedAt })).status()).toBe(409);
  });
  // ID photos are never public.
  expect((await request.get(api('/ops/payout-verification'))).status()).toBe(401);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tus cobros están activos' })).toBeVisible();
});
