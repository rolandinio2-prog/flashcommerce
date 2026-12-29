import type { ConfigService } from '@nestjs/config';

import type { DatabaseService } from '../../core/database/database.service';
import type { StaffSessionPrincipal } from '../../core/staff/staff.types';
import type { Mailer } from '../../signup/mailer';
import type { BcpQrProvider } from '../bcp-qr.provider';
import type { MockQrProvider } from '../mock-qr.provider';
import { SellerPlanService } from './seller-plan.service';

const ID = '11111111-1111-4111-8111-111111111111';
const staff = {
  tenantId: '22222222-2222-4222-8222-222222222222',
} as StaffSessionPrincipal;
const EXPIRED_AT = '2026-12-01T12:00:00.000Z';

function setup(
  bank: string | Error,
  row: { status?: string; expires_at?: string; newer?: boolean } = {},
) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const payment: Record<string, unknown> = {
    id: ID,
    tenant_id: staff.tenantId,
    status: row.status ?? 'CREATED',
    plan_code: 'TIENDA',
    amount: '150.00',
    kind: 'MONTH',
    external_reference: 'PLAN-1',
    expires_at: row.expires_at ?? EXPIRED_AT,
    provider: 'BCP_QR',
    provider_payment_id: '77',
    provider_closed_at: null,
    plan_name: 'Tienda',
  };
  const query = jest.fn((text: string, params: unknown[] = []) => {
    const sql = text.replace(/\s+/g, ' ').trim();
    calls.push({ sql, params });
    let rows: unknown[] = [];
    if (sql.startsWith('update public.tenant_plan_payments')) {
      if (sql.includes("status = 'PAID'")) payment.status = 'PAID';
      else if (payment.status === 'CREATED') payment.status = 'EXPIRED';
    } else if (sql.startsWith('select exists'))
      rows = [{ newer: row.newer ?? false }];
    else if (sql.includes('from public.tenant_plan_payments'))
      rows = [{ ...payment }];
    else if (sql.includes('from public.tenant_subscriptions'))
      rows = [{ paid_until: '2026-12-01', plan_code: 'OTRO' }];
    else if (sql.startsWith('insert into public.tenant_subscription_payments'))
      rows = [{ id: 'sp' }];
    else if (sql.includes('from public.platform_plans'))
      rows = [{ code: 'TIENDA', products: [], monthly_price: '150.00' }];
    return Promise.resolve({ rows, rowCount: rows.length });
  });
  const getPaymentStatus = jest.fn(() =>
    bank instanceof Error
      ? Promise.reject(bank)
      : Promise.resolve({ status: bank, paidAt: null }),
  );
  const service = new SellerPlanService(
    {
      query,
      withTransaction: (work: (c: unknown) => unknown) => work({ query }),
    } as unknown as DatabaseService,
    { get: () => 'BCP_QR' } as unknown as ConfigService,
    {} as MockQrProvider,
    { name: 'BCP_QR', getPaymentStatus } as unknown as BcpQrProvider,
    { send: jest.fn() } as unknown as Mailer,
  );
  const find = (start: string) => calls.filter((c) => c.sql.startsWith(start));
  return { service, find, getPaymentStatus };
}

const recorded = 'insert into public.tenant_subscription_payments';
const planChange = 'update public.tenant_subscriptions set plan_code';

describe('a plan payment whose QR expired', () => {
  it.each(['CREATED', 'EXPIRED', 'CANCELLED'])(
    'is activated when the bank says it was paid (it was %s)',
    async (status) => {
      const { service, find } = setup('PAID', { status });
      expect((await service.payment(staff, ID)).status).toBe('PAID');
      expect(find(recorded)).toHaveLength(1);
      expect(find(planChange)).toHaveLength(1);
      // The bank gives no date: the payment keeps the day of its QR.
      expect(find('update public.tenant_plan_payments')[0].params[1]).toBe(
        EXPIRED_AT,
      );
    },
  );

  it.each([
    [new Error('timeout'), false],
    ['PENDING', false],
    ['EXPIRED', true],
    ['CANCELLED', true],
  ])('with the bank answering %p, settled for good: %p', async (bank, done) => {
    const { service, find } = setup(bank);
    expect((await service.payment(staff, ID)).status).toBe('EXPIRED');
    expect(find('update public.tenant_plan_payments')[0].params).toEqual([
      ID,
      done,
    ]);
    expect(find(recorded)).toHaveLength(0);
  });

  it('keeps the newer plan when it was replaced by a payment already made', async () => {
    const { service, find } = setup('PAID', {
      status: 'CANCELLED',
      newer: true,
    });
    await service.payment(staff, ID);
    expect(find(recorded)).toHaveLength(1);
    expect(find(planChange)).toHaveLength(0);
  });

  it('is not recorded twice', async () => {
    const { service, find, getPaymentStatus } = setup('PAID', {
      status: 'PAID',
    });
    await service.payment(staff, ID);
    expect(getPaymentStatus).not.toHaveBeenCalled();
    expect(find(recorded)).toHaveLength(0);
  });
});
