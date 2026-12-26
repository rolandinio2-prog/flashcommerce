import { expect, test } from '@playwright/test';

import { env } from '../support/env';
import { origin, platformLogin, withOperator } from '../support/platform-fixture';

/**
 * LQ3 + A4: a plan paid with QR is expected in the BCP statement of its day. Without the statement it
 * is a difference; once a statement with that income is loaded, it pairs on its own.
 * The payment is moved to an old day so the test never touches a real day's statement.
 */
const DAY = '2020-01-15';

test('plan payment with QR is reconciled against the statement of its day', async ({ request }) => {
  const api = (path: string) => `${env.apiUrl}/api/v1${path}`;
  const stamp = Date.now().toString(36);
  const started = await request.post(api('/signup'), {
    data: { plan: 'TIENDA', legalName: 'Lisbeth Rojas', taxId: '1023456789', businessName: `Concilia E2E ${stamp}`, category: 'ROPA', city: 'Santa Cruz', subdomain: `e2econ${stamp}`, firstName: 'Rosa', lastName: 'Vaca', email: `e2e.con.${stamp}@example.com`, password: 'clave1234', acceptTerms: true },
  });
  expect(started.status(), await started.text()).toBe(201);
  const token = new URL(((await started.json()) as { devConfirmUrl: string }).devConfirmUrl).searchParams.get('token');
  const c = (await (await request.post(api('/signup/confirm'), { data: { token } })).json()) as { tenantCode: string; branchCode: string; userCode: string };
  const login = await request.post(api('/staff/auth/login'), { headers: origin, data: { tenantCode: c.tenantCode, branchCode: c.branchCode, userCode: c.userCode, password: 'clave1234' } });
  expect(login.status(), await login.text()).toBe(201);

  // The store pays one month with QR (simulated in the sandbox).
  const open = await request.post(api('/ops/plan/payments'), { headers: origin, data: { phone: '70012345' } });
  expect(open.status(), await open.text()).toBe(201);
  const { id, amount } = (await open.json()) as { id: string; amount: number };
  expect((await request.post(api(`/ops/plan/payments/${id}/simulate-paid`), { headers: origin, data: {} })).status()).toBe(201);

  await withOperator(async ({ email, password, db }) => {
    // 10:00 in La Paz on an old day.
    await db.query(`update public.tenant_plan_payments set paid_at = $2::timestamptz where id=$1::uuid`, [id, `${DAY}T14:00:00Z`]);
    const ref = (await db.query<{ ref: string }>('select external_reference as ref from public.tenant_plan_payments where id=$1::uuid', [id])).rows[0].ref;
    const headers = await platformLogin(request, email, password);
    const formatName = `E2E plan ${stamp}`;
    try {
      // Without a statement the plan payment is a difference and the cut is blocked.
      let day = (await (await request.get(api(`/platform/reconciliation?date=${DAY}`), { headers })).json()) as {
        blockReason: string | null; payments: { all: { count: number } }; differences: { kind: string; id: string; title: string; state: string }[];
      };
      const diff = day.differences.find((d) => d.id === id);
      expect(diff).toMatchObject({ kind: 'PLAN', state: 'MISSING_IN_STATEMENT' });
      expect(diff!.title).toBe(`Pago del plan de Concilia E2E ${stamp}`);
      expect(day.payments.all.count).toBeGreaterThanOrEqual(1);
      expect(day.blockReason).toBe('NO_STATEMENT');

      // The statement has the income, with the payment reference in the gloss: it pairs on its own.
      const format = await request.post(api('/platform/reconciliation/formats'), {
        headers, data: { name: formatName, firstRow: 2, decimalSeparator: '.', columns: { date: 0, time: 1, gloss: 2, credit: 3, debit: 4 } },
      });
      expect(format.ok(), await format.text()).toBe(true);
      const text = `Fecha;Hora;Glosa;Credito;Debito\n15/01/2020;10:02;PAGO QR ${ref};${amount.toFixed(2)};\n`;
      const loaded = await request.post(api('/platform/reconciliation/statements'), {
        headers, data: { date: DAY, fileName: 'extracto-e2e.csv', text, formatId: ((await format.json()) as { id: string }).id },
      });
      expect(loaded.ok(), await loaded.text()).toBe(true);
      day = (await loaded.json()) as typeof day;
      expect(day.differences.find((d) => d.id === id)).toBeUndefined();
      expect(day.differences.filter((d) => d.kind === 'LINE')).toHaveLength(0);
    } finally {
      await db.query('delete from public.bank_statements where statement_date=$1::date', [DAY]);
      await db.query('delete from public.bank_statement_formats where name=$1', [formatName]);
    }
  });
});
