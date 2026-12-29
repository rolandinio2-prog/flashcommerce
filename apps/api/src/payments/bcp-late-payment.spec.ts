import type { ConfigService } from '@nestjs/config';

import type { DatabaseService } from '../core/database/database.service';
import type { BcpQrProvider } from './bcp-qr.provider';
import { BcpQrCallbackService } from './bcp-qr-callback.service';
import { unappliedReason } from './payment-shared';

const env: Record<string, string> = {
  BCP_QR_USERNAME: 'u',
  BCP_QR_PUBLIC_TOKEN: 't',
  BCP_QR_SERVICE_CODE: 's',
  BCP_QR_BUSINESS_CODE: 'b',
};

interface Options {
  status?: string;
  orderPaymentStatus?: string;
  orderTotal?: string;
  siblings?: { id: string; method: string; with_fleet: boolean }[];
  event?: { event_type: string };
}

function setup(opts: Options = {}) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const payment = {
    id: 'first',
    tenant_id: 'tenant',
    branch_id: 'branch',
    order_id: 'order',
    method: 'QR',
    provider: 'BCP_QR',
    status: opts.status ?? 'EXPIRED',
    amount: '60.00',
    currency: 'BOB',
    external_reference: 'FC-1-1',
    provider_payment_id: '7',
    provider_transaction_id: null,
    paid_at: null,
    verified_at: null,
    order_status: 'PENDING',
    order_payment_status: opts.orderPaymentStatus ?? 'AWAITING_CONFIRMATION',
    order_total: opts.orderTotal ?? '60.00',
    order_currency: 'BOB',
    reservation_id: null,
    reservation_status: null,
  };
  const query = jest.fn((text: string, params: unknown[] = []) => {
    const sql = text.replace(/\s+/g, ' ').trim();
    calls.push({ sql, params });
    let rows: unknown[] = [];
    if (sql.startsWith('update public.order_payments')) rows = [payment];
    else if (sql.startsWith('update public.orders'))
      rows = [{ status: 'CONFIRMED', payment_status: 'PAID' }];
    else if (sql.includes('from public.payment_events'))
      rows = opts.event
        ? [
            {
              source: 'PROVIDER_WEBHOOK',
              processing_status: 'RECEIVED',
              ...opts.event,
            },
          ]
        : [];
    else if (sql.includes('as with_fleet')) rows = opts.siblings ?? [];
    else if (sql.includes('as order_total')) rows = [payment];
    return Promise.resolve({ rows, rowCount: rows.length });
  });
  const service = new BcpQrCallbackService(
    {
      withTransaction: (work: (c: unknown) => unknown) => work({ query }),
    } as unknown as DatabaseService,
    { get: (k: string) => env[k] } as unknown as ConfigService,
    {} as BcpQrProvider,
  );
  const notify = () =>
    service.handleBcpQrCallback(
      `Basic ${Buffer.from('u:t').toString('base64')}`,
      {
        Id: 7,
        ServiceCode: 's',
        BusinessCode: 'b',
        IdCorrelation: 'FC-1-1',
        Amount: '60.00',
        Currency: 'BOB',
        ResponseCode: '000',
        Status: 'P',
        OperationNumber: 'OP-1',
      },
    );
  const updated = (table: string) =>
    calls.filter((c) => c.sql.startsWith(`update public.${table}`));
  const events = () =>
    calls.filter((c) => c.sql.startsWith('insert into public.payment_events'));
  return { calls, notify, updated, events };
}

describe('a QR paid after another one was made', () => {
  it('counts for the order and closes the newer QR first', async () => {
    const t = setup({
      siblings: [{ id: 'second', method: 'QR', with_fleet: false }],
    });
    await expect(t.notify()).resolves.toMatchObject({ State: '000' });
    const [closed, paid] = t.updated('order_payments');
    expect(closed.params).toEqual(['second', 'EXPIRED']);
    expect(paid.sql).toContain("status = 'PAID'");
    expect(paid.params[0]).toBe('first');
    expect(t.updated('orders')).toHaveLength(1);
  });

  it('locks the order before its payments', async () => {
    const t = setup();
    await t.notify();
    expect(t.calls[0].sql).toMatch(/from public\.orders o .* for update of o$/);
  });

  it('cancels the cash the driver was going to collect', async () => {
    const t = setup({
      siblings: [{ id: 'cash', method: 'CASH', with_fleet: false }],
    });
    await t.notify();
    expect(t.updated('order_payments')[0].params).toEqual([
      'cash',
      'CANCELLED',
    ]);
  });

  it.each([
    ['the order is already paid', { orderPaymentStatus: 'PAID' }],
    ['the total changed', { orderTotal: '85.00' }],
    [
      'a fleet is collecting it in cash',
      { siblings: [{ id: 'cash', method: 'CASH', with_fleet: true }] },
    ],
  ])('writes the money down, without paying, when %s', async (_, opts) => {
    const t = setup(opts);
    await expect(t.notify()).resolves.toMatchObject({ State: '000' });
    expect(t.updated('orders')).toHaveLength(0);
    expect(
      t.updated('order_payments').some((u) => u.sql.includes("'PAID'")),
    ).toBe(false);
    expect(t.events()).toHaveLength(1);
    expect(t.events()[0].params).toContain('PAYMENT_UNAPPLIED');
  });

  it('does not write it twice when the bank repeats the notice', async () => {
    const t = setup({
      orderPaymentStatus: 'PAID',
      event: { event_type: 'PAYMENT_UNAPPLIED' },
    });
    await expect(t.notify()).resolves.toMatchObject({ State: '000' });
    expect(t.events()).toHaveLength(0);
    expect(t.updated('order_payments')).toHaveLength(0);
  });
});

it('a cancelled order still takes its payment, so it can be returned', () =>
  expect(
    unappliedReason({
      paymentStatus: 'EXPIRED',
      orderStatus: 'CANCELLED',
      orderPaymentStatus: 'EXPIRED',
      sameTotal: true,
      cashWithFleet: false,
    }),
  ).toBeNull());
