import { ConflictException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';

import type { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { PlatformPayoutsService } from '../platform/platform-payouts.service';
import type { BcpQrProvider } from './bcp-qr.provider';
import { CashPaymentService } from './cash-payment.service';
import { PaymentsService } from './payments.service';
import { SellerPlanService } from './plan/seller-plan.service';

const ID = '11111111-1111-4111-8111-111111111111';
const TENANT = '22222222-2222-4222-8222-222222222222';
const KEY = '33333333-3333-4333-8333-333333333333';

type Rows = (sql: string, params: unknown[]) => unknown[] | undefined;

/** A database that knows whether a transaction is open, so a test can see where the bank is asked. */
function database(rows: Rows) {
  const calls: { sql: string; params: unknown[] }[] = [];
  let open = 0;
  const query = jest.fn((text: string, params: unknown[] = []) => {
    const sql = text.replace(/\s+/g, ' ').trim();
    calls.push({ sql, params });
    const found = rows(sql, params) ?? [];
    return Promise.resolve({ rows: found, rowCount: found.length });
  });
  const db = {
    query,
    withTransaction: async (work: (c: unknown) => Promise<unknown>) => {
      open++;
      try {
        return await work({ query });
      } finally {
        open--;
      }
    },
  } as unknown as DatabaseService;
  return {
    db,
    calls,
    inTransaction: () => open > 0,
    ran: (part: string) => calls.filter((c) => c.sql.includes(part)),
  };
}

const order = {
  id: ID,
  order_number: '7',
  tenant_id: TENANT,
  branch_id: 'b',
  branch_name: 'Centro',
  status: 'PENDING',
  payment_status: 'AWAITING_CONFIRMATION',
  order_type: 'TAKEAWAY',
  total: '60.00',
  currency: 'BOB',
  customer_phone: '70000001',
};

describe('cash payment over an open BCP QR', () => {
  function setup(bank: 'CANCELLED' | Error, qr: object = {}) {
    const d = database((sql) => {
      if (sql.startsWith('select o.id::text')) return [order];
      if (sql.includes('as sufficient')) return [{ sufficient: true }];
      if (sql.includes('as bank_busy'))
        return [
          {
            id: 'qr',
            method: 'QR',
            provider: 'BCP_QR',
            provider_payment_id: '9',
            status: 'AWAITING_CONFIRMATION',
            bank_busy: false,
            ...qr,
          },
        ];
      if (sql.includes('as attempt_number')) return [{ attempt_number: 2 }];
      if (sql.startsWith('insert into public.order_payments'))
        return [{ id: 'cash', method: 'CASH', status: 'PAID', amount: '60' }];
      if (sql.startsWith('update public.orders'))
        return [{ status: 'CONFIRMED', payment_status: 'PAID' }];
      return [];
    });
    const seen: boolean[] = [];
    const cancelQrPayment = jest.fn(() => {
      seen.push(d.inTransaction());
      return bank instanceof Error
        ? Promise.reject(bank)
        : Promise.resolve({ status: bank, providerPaymentId: '9' });
    });
    const service = new CashPaymentService(
      d.db,
      {} as never,
      { name: 'BCP_QR', cancelQrPayment } as unknown as BcpQrProvider,
    );
    const pay = () =>
      service.confirmCashPayment(ID, {
        tenantCode: 'T1',
        branchCode: 'B1',
        cashReceivedAmount: 100,
        operatorUserId: ID,
        operatorCode: 'OP1',
        operatorDisplayName: 'Ana',
        terminalReference: 'CAJA-1',
        idempotencyKey: KEY,
      });
    return { ...d, seen, cancelQrPayment, pay };
  }

  it('asks the bank outside any transaction, then records the cash', async () => {
    const t = setup('CANCELLED');
    await expect(t.pay()).resolves.toMatchObject({ changed: true });
    expect(t.seen).toEqual([false]);
    expect(t.ran("set status = 'CANCELLED'")).toHaveLength(1);
    expect(t.ran('insert into public.order_payments')).toHaveLength(1);
  });

  it('leaves the payment in review and takes no cash when the bank does not confirm', async () => {
    const t = setup(new Error('timeout'));
    await expect(t.pay()).rejects.toThrow(/confirmando con el banco/);
    expect(
      t.ran("update public.order_payments set status = 'REVIEW_REQUIRED'"),
    ).toHaveLength(1);
    expect(t.ran('insert into public.order_payments')).toHaveLength(0);
  });

  it('does not ask twice while another cashier is cancelling it', async () => {
    const t = setup('CANCELLED', { bank_busy: true });
    await expect(t.pay()).rejects.toThrow(ConflictException);
    expect(t.cancelQrPayment).not.toHaveBeenCalled();
  });
});

describe('two requests for the same QR', () => {
  it('waits for the first one instead of asking the bank again', async () => {
    jest.useFakeTimers();
    let ready = false;
    const d = database((sql) => {
      if (sql.includes('for update of o')) return [order];
      if (sql.includes("'VERIFIED' as ok")) return [{ ok: true }];
      if (sql.startsWith('select status from public.order_payments')) {
        ready = true;
        return [{ status: 'AWAITING_CONFIRMATION' }];
      }
      if (sql.includes('as bank_busy'))
        return [
          {
            id: 'qr',
            method: 'QR',
            provider: 'BCP_QR',
            status: ready ? 'AWAITING_CONFIRMATION' : 'CREATED',
            provider_payment_id: ready ? '9' : null,
            expires_at: new Date(Date.now() + 600_000),
            amount: '60.00',
            bank_busy: !ready,
          },
        ];
      return [];
    });
    const createQrPayment = jest.fn();
    const bank = { name: 'BCP_QR', createQrPayment };
    const service = new PaymentsService(
      d.db,
      { get: () => 'BCP_QR' } as unknown as ConfigService,
      {} as never,
      bank as unknown as BcpQrProvider,
      {} as never,
      {} as never,
      {} as never,
    );
    const asked = service.createQrPayment(ID);
    await jest.advanceTimersByTimeAsync(1_000);
    await expect(asked).resolves.toMatchObject({
      payment: { status: 'AWAITING_CONFIRMATION' },
    });
    jest.useRealTimers();
    expect(createQrPayment).not.toHaveBeenCalled();
    expect(d.ran("set status = 'FAILED'")).toHaveLength(0);
    expect(d.ran('update public.orders')).toHaveLength(0);
  });
});

describe('simulated plan payment', () => {
  const service = (test: boolean, all = '') => {
    const d = database((sql) =>
      sql.startsWith('select payment_test') ? [{ payment_test: test }] : [],
    );
    const env: Record<string, string> = {
      BCP_QR_ENVIRONMENT: 'sandbox',
      PAYMENT_DEV_TOOLS_ENABLED: 'true',
      PAYMENT_DEV_TOOLS_ALL_TENANTS: all,
    };
    const s = new SellerPlanService(
      d.db,
      { get: (k: string) => env[k] } as unknown as ConfigService,
      {} as never,
      {} as never,
      {} as never,
    );
    const load = jest
      .spyOn(
        s as unknown as { loadPayment: () => Promise<unknown> },
        'loadPayment',
      )
      .mockRejectedValue(new Error('reached'));
    return { s, load };
  };
  const staff = { tenantId: TENANT } as StaffSessionPrincipal;

  it('is not there for a real store', async () => {
    const { s, load } = service(false);
    await expect(s.simulatePaid(staff, ID)).rejects.toThrow(NotFoundException);
    expect(load).not.toHaveBeenCalled();
  });

  it('is there for a test store and where every store is a test', async () => {
    await expect(service(true).s.simulatePaid(staff, ID)).rejects.toThrow(
      'reached',
    );
    await expect(
      service(false, 'true').s.simulatePaid(staff, ID),
    ).rejects.toThrow('reached');
  });
});

describe('review of a deposit account', () => {
  const VERSION = '2026-12-29 14:00:00.123456+00';
  const setup = () => {
    const d = database((sql, params) =>
      sql.startsWith('update public.tenant_bank_accounts') &&
      params[4] === VERSION
        ? [{}]
        : [],
    );
    const s = new PlatformPayoutsService(d.db, {} as never, {} as never);
    const review = (updatedAt?: unknown) =>
      s.reviewAccount({ userId: 'u' } as never, TENANT, {
        decision: 'CONFIRM',
        updatedAt,
      });
    return { ...d, review };
  };

  it('confirms only the version the operator saw', async () => {
    const t = setup();
    await expect(t.review(VERSION)).resolves.toEqual({ ok: true });
    await expect(t.review('2026-12-29 13:00:00+00')).rejects.toThrow(
      /cambió desde que la abriste/,
    );
  });

  it.each([undefined, '', 'x', 5])(
    'refuses a review without it: %p',
    async (v) => {
      const t = setup();
      await expect(t.review(v)).rejects.toThrow(ConflictException);
      expect(t.calls).toHaveLength(0);
    },
  );
});

describe('saving the QR the bank created', () => {
  it('locks the order before the payment, as the callback and the cash do', async () => {
    const now = new Date(Date.now() + 600_000);
    const d = database((sql) => {
      if (sql.includes('for update of o')) return [order];
      if (sql.includes("'VERIFIED' as ok")) return [{ ok: true }];
      if (sql.includes('as bank_busy'))
        return [
          {
            id: 'qr',
            method: 'QR',
            provider: 'BCP_QR',
            status: 'CREATED',
            provider_payment_id: null,
            expires_at: now,
            amount: '60.00',
            bank_busy: false,
          },
        ];
      if (sql.includes('provider_payment_id = $2'))
        return [{ id: 'qr', status: 'AWAITING_CONFIRMATION' }];
      return [];
    });
    const bank = {
      name: 'BCP_QR',
      createQrPayment: () =>
        Promise.resolve({ providerPaymentId: '9', expiresAt: now }),
    };
    const service = new PaymentsService(
      d.db,
      { get: () => 'BCP_QR' } as unknown as ConfigService,
      {} as never,
      bank as unknown as BcpQrProvider,
      {} as never,
      {} as never,
      {} as never,
    );
    await service.createQrPayment(ID);
    const at = (part: string) => d.calls.findIndex((c) => c.sql.includes(part));
    const locked = at('select 1 from public.orders where id = $1::uuid for up');
    expect(locked).toBeGreaterThan(-1);
    expect(locked).toBeLessThan(at('provider_payment_id = $2'));
  });
});
