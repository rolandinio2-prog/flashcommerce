import { ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';

import type { DatabaseService } from '../core/database/database.service';
import type { BcpQrProvider } from './bcp-qr.provider';
import { BcpQrCallbackService } from './bcp-qr-callback.service';
import { confirmedPaidAt, isUnseenExpiredQr } from './payment-shared';

const now = new Date('2026-12-29T15:00:00Z');
const principal = { tenantId: 'tenant', branchId: 'branch' };

describe('confirmedPaidAt', () => {
  it('uses the bank time when there is one', () => {
    expect(
      confirmedPaidAt('2026-12-29T14:00:00Z', null, now).toISOString(),
    ).toBe('2026-12-29T14:00:00.000Z');
  });

  it('uses the expiry of a QR that already expired, never a later day', () => {
    expect(
      confirmedPaidAt(null, '2026-12-27T20:00:00Z', now).toISOString(),
    ).toBe('2026-12-27T20:00:00.000Z');
  });

  it.each([null, 'not a date', '2026-12-29T15:10:00Z'])(
    'uses now with expiry %p',
    (expiresAt) => expect(confirmedPaidAt(null, expiresAt, now)).toBe(now),
  );
});

describe('isUnseenExpiredQr', () => {
  const unseen = {
    status: 'REVIEW_REQUIRED' as const,
    provider_payment_id: null,
    expires_at: '2026-12-29T14:59:00Z',
  };

  it('frees an attempt whose QR never reached the customer', () =>
    expect(isUnseenExpiredQr(unseen, now)).toBe(true));

  it.each([
    { provider_payment_id: '123' },
    { expires_at: '2026-12-29T15:01:00Z' },
    { expires_at: null },
    { status: 'AWAITING_CONFIRMATION' as const },
  ])('keeps %p', (change) =>
    expect(isUnseenExpiredQr({ ...unseen, ...change }, now)).toBe(false),
  );
});

describe('reconcileReviewRequiredByOrderNumber', () => {
  function setup(
    opts: {
      orderStatus?: string;
      owner?: boolean;
      providerPaymentId?: string | null;
      expiresAt?: Date;
    } = {},
  ) {
    const calls: { sql: string; params: unknown[] }[] = [];
    const order = {
      id: 'order',
      order_number: '10',
      status: opts.orderStatus ?? 'PENDING',
      payment_status: 'REVIEW_REQUIRED',
      reservation_id: null,
      reservation_status: null,
    };
    const payment = {
      id: 'payment',
      tenant_id: 'tenant',
      branch_id: 'branch',
      order_id: 'order',
      provider: 'BCP_QR',
      status: 'REVIEW_REQUIRED',
      provider_payment_id:
        opts.providerPaymentId === undefined ? '77' : opts.providerPaymentId,
      provider_transaction_id: null,
      expires_at: opts.expiresAt ?? new Date('2026-12-01T12:00:00Z'),
    };
    const query = jest.fn((text: string, params: unknown[] = []) => {
      const sql = text.replace(/\s+/g, ' ').trim();
      calls.push({ sql, params });
      let rows: unknown[] = [];
      if (sql.startsWith('update public.order_payments'))
        rows = [{ status: 'PAID' }];
      else if (sql.startsWith('update public.orders'))
        rows = [{ status: 'CONFIRMED', payment_status: 'PAID' }];
      else if (sql.includes('id <> $2::uuid'))
        rows = opts.owner ? [{ id: 'other' }] : [];
      else if (sql.includes('from public.order_payments')) rows = [payment];
      else if (sql.includes('from public.orders')) rows = [order];
      return Promise.resolve({ rows, rowCount: rows.length });
    });
    const getPaymentStatus = jest.fn(() =>
      Promise.resolve({
        providerPaymentId: '77',
        providerTransactionId: 'OP-1',
        status: 'PAID',
        paidAt: null,
      }),
    );
    const service = new BcpQrCallbackService(
      {
        withTransaction: (work: (c: unknown) => unknown) => work({ query }),
      } as unknown as DatabaseService,
      {} as ConfigService,
      { getPaymentStatus } as unknown as BcpQrProvider,
    );
    const updates = () => calls.filter((c) => c.sql.startsWith('update'));
    return { service, updates, getPaymentStatus };
  }

  it('marks PAID what the bank confirms, although the bank gives no date', async () => {
    const { service, updates } = setup();
    await expect(
      service.reconcileReviewRequiredByOrderNumber('10', principal),
    ).resolves.toMatchObject({ action: 'RECONCILED', paymentStatus: 'PAID' });
    expect(updates()[0].params).toEqual([
      'payment',
      'OP-1',
      '2026-12-01T12:00:00.000Z',
    ]);
  });

  it('takes the money of a cancelled order, so it can be returned', async () => {
    const { service, updates } = setup({ orderStatus: 'CANCELLED' });
    await expect(
      service.reconcileReviewRequiredByOrderNumber('10', principal),
    ).resolves.toMatchObject({ paymentStatus: 'PAID' });
    expect(updates()[0].sql).toContain("status = 'PAID'");
    // Only a pending order is confirmed: a cancelled one stays cancelled.
    expect(updates()[1].sql).toContain(
      "when status = 'PENDING' and $2::boolean then 'CONFIRMED' else status",
    );
  });

  it('changes nothing when the bank transaction paid another order', async () => {
    const { service, updates } = setup({ owner: true });
    await expect(
      service.reconcileReviewRequiredByOrderNumber('10', principal),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(updates()).toHaveLength(0);
  });

  it('waits for a QR without a bank id that can still be created', async () => {
    const { service, updates, getPaymentStatus } = setup({
      providerPaymentId: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(
      service.reconcileReviewRequiredByOrderNumber('10', principal),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(updates()).toHaveLength(0);
    expect(getPaymentStatus).not.toHaveBeenCalled();
  });
});
