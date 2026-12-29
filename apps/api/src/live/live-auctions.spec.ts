import { ConflictException } from '@nestjs/common';

import type { CustomerRecoveryService } from '../commerce/order/customer-recovery.service';
import type { DatabaseService } from '../core/database/database.service';
import { LiveAuctionsService } from './live-auctions.service';

const ID = '33333333-3333-4333-8333-333333333333';
const staff = { tenantId: 't', branchId: 'b', userId: 'u' };

it('does not start an auction of a garment without units', async () => {
  const writes: string[] = [];
  const query = jest.fn((sql: string) => {
    let rows: unknown[] = [];
    if (sql.startsWith('update public.branch_products')) rows = [];
    else if (sql.startsWith('update')) writes.push(sql);
    else if (sql.includes('from public.branch_products')) rows = [{}];
    else if (sql.includes('from public.live_sessions'))
      rows = [{ status: 'LIVE' }];
    else if (sql.startsWith('select session_id'))
      rows = [{ session_id: ID, product_id: ID, status: 'DRAFT' }];
    return Promise.resolve({ rows, rowCount: rows.length });
  });
  const service = new LiveAuctionsService(
    {
      withTransaction: (work: (c: unknown) => unknown) => work({ query }),
    } as unknown as DatabaseService,
    {} as CustomerRecoveryService,
  );
  await expect(service.start(staff, ID)).rejects.toBeInstanceOf(
    ConflictException,
  );
  expect(writes).toHaveLength(0);
});
