import { BadRequestException, ConflictException } from '@nestjs/common';

import type { DatabaseService } from '../core/database/database.service';
import type { PlatformPrincipal } from './platform-auth.service';
import { PlatformBillingService } from './platform-billing.service';
import type { PlatformCommissionsService } from './platform-commissions.service';

const TENANT = '22222222-2222-4222-8222-222222222222';
const REQUEST = '33333333-3333-4333-8333-333333333333';
const actor = { userId: 'u' } as PlatformPrincipal;
const body = {
  months: 1,
  amount: 250,
  method: 'TRANSFER',
  reference: 'TRX-1',
  requestId: REQUEST,
};

/** Keeps the saved payments and the date, like the two tables. */
function setup() {
  const payments: { request: unknown; row: Record<string, unknown> }[] = [];
  let paidUntil = '2099-01-10';
  const query = jest.fn((text: string, params: unknown[] = []) => {
    const sql = text.replace(/\s+/g, ' ').trim();
    let rows: unknown[] = [];
    if (sql.startsWith('select paid_until::text from'))
      rows = [{ paid_until: paidUntil }];
    else if (sql.startsWith('select amount::text, months'))
      rows = payments.filter((p) => p.request === params[1]).map((p) => p.row);
    else if (sql.startsWith('insert into public.tenant_subscription_payments'))
      payments.push({
        request: params[8],
        row: {
          amount: Number(params[1]).toFixed(2),
          months: params[2],
          method: params[3],
          reference: params[4],
        },
      });
    else if (sql.startsWith('update public.tenant_subscriptions set paid'))
      paidUntil = String(params[1]);
    return Promise.resolve({ rows, rowCount: rows.length });
  });
  const service = new PlatformBillingService(
    {
      withTransaction: (work: (c: unknown) => unknown) => work({ query }),
    } as unknown as DatabaseService,
    {} as PlatformCommissionsService,
  );
  jest
    .spyOn(service, 'subscription')
    .mockImplementation(() => Promise.resolve({ paidUntil } as never));
  return { service, payments, date: () => paidUntil };
}

describe('recordPayment', () => {
  it('saves the payment once when the console repeats it', async () => {
    const { service, payments, date } = setup();
    await service.recordPayment(actor, TENANT, body);
    const after = date();
    expect(after).not.toBe('2099-01-10');
    await service.recordPayment(actor, TENANT, body);
    expect(payments).toHaveLength(1);
    expect(date()).toBe(after);
  });

  it.each([
    { amount: 300 },
    { months: 2 },
    { method: 'CASH' },
    { reference: 'TRX-2' },
  ])('refuses the same request with other data: %p', async (change) => {
    const { service, payments } = setup();
    await service.recordPayment(actor, TENANT, body);
    await expect(
      service.recordPayment(actor, TENANT, { ...body, ...change }),
    ).rejects.toThrow(ConflictException);
    expect(payments).toHaveLength(1);
  });

  it('still takes two payments without an identifier, and refuses a wrong one', async () => {
    const { service, payments } = setup();
    const old = { ...body, requestId: undefined };
    await service.recordPayment(actor, TENANT, old);
    await service.recordPayment(actor, TENANT, old);
    expect(payments).toHaveLength(2);
    await expect(
      service.recordPayment(actor, TENANT, { ...body, requestId: 'x' }),
    ).rejects.toThrow(BadRequestException);
  });
});
