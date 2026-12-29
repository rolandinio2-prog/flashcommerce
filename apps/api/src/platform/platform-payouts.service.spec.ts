import { ConflictException } from '@nestjs/common';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { DatabaseService } from '../core/database/database.service';
import type { DriverPayoutAccountService } from '../delivery/driver-payout-account.service';
import { entriesMatch } from '../payments/settlements/settlement-rules';
import type { PlatformPrincipal } from './platform-auth.service';
import { PlatformPayoutsService } from './platform-payouts.service';
import type { PlatformReconciliationService } from './platform-reconciliation.service';

const actor = { userId: 'user-a' } as PlatformPrincipal;

function setup(opts: { taken?: string[]; days?: string[] } = {}) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const query = jest.fn((text: string, params: unknown[] = []) => {
    const sql = text.replace(/\s+/g, ' ').trim();
    calls.push({ sql, params });
    let rows: unknown[] = [];
    if (sql.startsWith('select t.id::text as tenant_id'))
      rows = [
        {
          tenant_id: 'tenant',
          tenant_name: 'Tienda',
          sales: '300.10',
          commission: '0',
          amount: '300.10',
          bank: 'Banco BISA',
          account_number: '123456',
          account_status: 'CONFIRMED',
        },
      ];
    else if (sql.startsWith('insert into public.payout_'))
      rows = [{ id: 'new-id' }];
    else if (sql.startsWith('update public.tenant_ledger_entries'))
      rows = (opts.taken ?? ['200.05', '100.05']).map((amount) => ({ amount }));
    else if (sql.startsWith('select distinct x.day'))
      rows = (opts.days ?? []).map((day) => ({ day }));
    return Promise.resolve({ rows, rowCount: rows.length });
  });
  const assertReconciled = jest.fn((_: unknown, day: string) =>
    day === '2026-01-01'
      ? Promise.reject(new ConflictException('sin extracto'))
      : Promise.resolve(),
  );
  const service = new PlatformPayoutsService(
    {
      query,
      withTransaction: (work: (c: unknown) => unknown) => work({ query }),
    } as unknown as DatabaseService,
    { assertReconciled } as unknown as PlatformReconciliationService,
    {} as DriverPayoutAccountService,
  );
  jest.spyOn(service, 'overview').mockResolvedValue({} as never);
  return { service, calls, assertReconciled };
}

describe('approving a cut', () => {
  it('takes one lock for every date and locks the entries before adding them up', async () => {
    const locks: string[] = [];
    for (const cutDate of ['2026-01-02', '2026-01-03']) {
      const { service, calls } = setup();
      await service.approve(actor, { cutDate });
      const lock = calls[0];
      expect(lock.sql).toContain('pg_advisory_xact_lock');
      locks.push(JSON.stringify(lock));
      const rows = calls.findIndex(
        (c) =>
          c.sql.includes('tenant_ledger_entries') &&
          c.sql.endsWith('for update'),
      );
      const sum = calls.findIndex((c) =>
        c.sql.startsWith('select t.id::text as tenant_id'),
      );
      expect(rows).toBeGreaterThan(0);
      expect(rows).toBeLessThan(sum);
    }
    expect(locks[0]).toBe(locks[1]);
  });

  it.each([[[]], [['200.05']], [['200.05', '100.05', '1.00']]])(
    'refuses when the entries taken (%p) are not the amount to deposit',
    async (taken) => {
      const { service } = setup({ taken });
      await expect(
        service.approve(actor, { cutDate: '2026-01-02' }),
      ).rejects.toBeInstanceOf(ConflictException);
    },
  );

  it('refuses when an earlier day in the cut is not reconciled', async () => {
    const { service, assertReconciled } = setup({ days: ['2026-01-01'] });
    await expect(
      service.approve(actor, { cutDate: '2026-01-02' }),
    ).rejects.toThrow('sin extracto');
    expect(assertReconciled.mock.calls.map((c) => c[1])).toEqual([
      '2026-01-02',
      '2026-01-01',
    ]);
  });
});

describe('entriesMatch', () => {
  it('compares in cents', () => {
    expect(entriesMatch([{ amount: '0.10' }, { amount: '0.20' }], 0.3)).toBe(
      true,
    );
    expect(entriesMatch([{ amount: '0.10' }], 0.11)).toBe(false);
  });
});

/** Each new version of these views must keep the rule: a test store's payments are simulated. */
describe('settlement views leave test stores out', () => {
  const dir = join(__dirname, '../../../../supabase/migrations');
  const files = readdirSync(dir).sort();

  it.each(['driver_earnings_pending', 'fleet_settlement_pending'])(
    'the current definition of %s',
    (view) => {
      const definitions = files.flatMap((f) => {
        const sql = readFileSync(join(dir, f), 'utf8');
        return [
          ...sql.matchAll(
            new RegExp(
              `create (?:or replace )?view public\\.${view}[^;]*;`,
              'g',
            ),
          ),
        ].map((m) => m[0]);
      });
      expect(definitions.at(-1)).toContain('payment_test');
    },
  );
});
