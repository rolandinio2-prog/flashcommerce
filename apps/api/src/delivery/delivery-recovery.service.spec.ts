import { ConflictException, NotFoundException } from '@nestjs/common';

import type { DatabaseService } from '../core/database/database.service';
import { OPERATIONS_POLICY } from '../core/operations/operations-policy';
import { DeliveryRecoveryService } from './delivery-recovery.service';

const ID = '33333333-3333-4333-8333-333333333333';
const staff = {
  tenantId: '11111111-1111-4111-8111-111111111111',
  branchId: '55555555-5555-4555-8555-555555555555',
  userCode: 'GER-1',
};

function setup(...answers: unknown[][]) {
  const calls: string[] = [];
  const query = jest.fn((sql: string) => {
    calls.push(sql.replace(/\s+/g, ' ').trim());
    const rows = answers.shift() ?? [];
    return Promise.resolve({ rows, rowCount: rows.length });
  });
  const service = new DeliveryRecoveryService({
    withTransaction: (work: (c: unknown) => unknown) => work({ query }),
  } as unknown as DatabaseService);
  const writes = () => calls.filter((c) => /^(update|insert)/.test(c));
  return { service, writes, query };
}
const delivery = (status: string, carrier = 'FASTPAY') => [
  { id: ID, status, carrier },
];

describe('DeliveryRecoveryService', () => {
  it('is only for administration and management', () =>
    expect(OPERATIONS_POLICY['delivery.recover'].roles).toEqual([
      'ADMIN',
      'MANAGER',
    ]));

  it('does not find a delivery of another branch', async () => {
    const { service, writes, query } = setup([]);
    await expect(service.markReturned(staff, ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(query).toHaveBeenCalledWith(expect.any(String), [
      staff.tenantId,
      staff.branchId,
      ID,
    ]);
    expect(writes()).toHaveLength(0);
  });

  it.each([
    ['a fleet carries it', [delivery('ARRIVED', 'FLEET')]],
    ['it did not leave yet', [delivery('ACCEPTED')]],
    ['it was delivered', [delivery('DELIVERED')]],
    [
      'the driver collected the cash',
      [delivery('ARRIVED'), [{ order_id: ID }], [{}]],
    ],
  ])('does not close it as returned when %s', async (_, answers) => {
    const { service, writes } = setup(...answers);
    await expect(service.markReturned(staff, ID)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(writes()).toHaveLength(0);
  });

  it('ends the delivery before cancelling its orders', async () => {
    const { service, writes } = setup(delivery('EN_ROUTE'), [{ order_id: ID }]);
    await expect(service.markReturned(staff, ID)).resolves.toEqual({
      changed: true,
    });
    expect(writes().map((w) => w.split(' ').slice(0, 3).join(' '))).toEqual([
      'update public.deliveries set',
      'update public.delivery_assignments set',
      'update public.orders set',
      'insert into public.delivery_events',
    ]);
  });

  it('repeats without changing anything', async () => {
    const returned = setup(delivery('FAILED'));
    await expect(returned.service.markReturned(staff, ID)).resolves.toEqual({
      changed: false,
    });
    const active = setup(delivery('ARRIVED'), [
      { status: 'ACTIVE', unlock_count: 1 },
    ]);
    await expect(active.service.unlockCode(staff, ID)).resolves.toEqual({
      changed: false,
    });
    expect([...returned.writes(), ...active.writes()]).toHaveLength(0);
  });

  it('stops unlocking after three times', async () => {
    const { service, writes } = setup(delivery('ARRIVED'), [
      { status: 'LOCKED', unlock_count: 3 },
    ]);
    await expect(service.unlockCode(staff, ID)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(writes()).toHaveLength(0);
  });
});
