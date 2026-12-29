import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { DeliveryProblemService } from './delivery-problem.service';

const TENANT = '11111111-1111-4111-8111-111111111111';
const DRIVER = '22222222-2222-4222-8222-222222222222';
const DELIVERY = '33333333-3333-4333-8333-333333333333';
const PROBLEM = '44444444-4444-4444-8444-444444444444';
const BRANCH = '55555555-5555-4555-8555-555555555555';
const staff = {
  tenantId: TENANT,
  branchId: BRANCH,
  userId: DRIVER,
} as StaffSessionPrincipal;

function setup(...answers: unknown[][]) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const query = jest.fn((sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    return Promise.resolve({ rows: answers.shift() ?? [] });
  });
  const db = {
    query,
    withTransaction: (work: (client: unknown) => unknown) => work({ query }),
  } as unknown as DatabaseService;
  return { service: new DeliveryProblemService(db), calls };
}

describe('DeliveryProblemService', () => {
  it.each([undefined, '', 'OTHER', 'address', 1])(
    'rejects the reason %p before touching the database',
    async (reason) => {
      const { service, calls } = setup();
      await expect(
        service.report(TENANT, DRIVER, DELIVERY, reason),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(calls).toHaveLength(0);
    },
  );

  it('rejects a delivery that is not accepted by this driver', async () => {
    const { service, calls } = setup([]);
    await expect(
      service.report(TENANT, DRIVER, DELIVERY, 'ADDRESS'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual([TENANT, DELIVERY, DRIVER]);
    expect(calls[0].sql).toContain('for update of d');
  });

  it.each(['ACCEPTED', 'DELIVERED', 'CANCELLED'])(
    'rejects a delivery in %s: the driver does not carry it',
    async (status) => {
      const { service, calls } = setup([{ branch_id: BRANCH, status }]);
      await expect(
        service.report(TENANT, DRIVER, DELIVERY, 'ADDRESS'),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(calls).toHaveLength(1);
    },
  );

  it.each(['PICKED_UP', 'EN_ROUTE', 'ARRIVED'])(
    'saves the notice in %s, in the branch of the delivery',
    async (status) => {
      const { service, calls } = setup(
        [{ branch_id: BRANCH, status }],
        [{ id: PROBLEM, reason: 'ADDRESS', reported_at: new Date(0) }],
      );
      await expect(
        service.report(TENANT, DRIVER, DELIVERY, 'ADDRESS'),
      ).resolves.toEqual({
        problem: { id: PROBLEM, reason: 'ADDRESS', reportedAt: new Date(0) },
      });
      expect(calls[1].params).toEqual([
        TENANT,
        BRANCH,
        DELIVERY,
        DRIVER,
        'ADDRESS',
      ]);
      expect(calls[1].sql).toContain(
        'on conflict (delivery_id) where resolved_at is null',
      );
    },
  );

  it('lists only the branch of the session', async () => {
    const { service, calls } = setup([]);
    await expect(service.listOpen(staff)).resolves.toEqual({ problems: [] });
    expect(calls[0].params.slice(0, 2)).toEqual([TENANT, BRANCH]);
  });

  it('includes a locked code nobody reported, and offers recovery only to who carries the delivery', async () => {
    const row = {
      id: DELIVERY,
      reason: 'CODE_LOCKED',
      order_number: '7',
      delivery_fee: '5',
      discount_total: '0',
      total: '60',
      code_locked: true,
      shared_with: ['8'],
      cash_to_collect: null,
      items: [],
    };
    const { service, calls } = setup([
      { ...row, delivery_id: DELIVERY },
      { ...row, delivery_id: null, fleet_name: 'Flota' },
    ]);
    const { problems } = await service.listOpen(staff);
    expect(problems[0]).toMatchObject({
      reason: 'CODE_LOCKED',
      deliveryId: DELIVERY,
      codeLocked: true,
      sharedWith: ['8'],
    });
    expect(problems[1].deliveryId).toBeNull();
    expect(calls[0].sql).toContain("pd.carrier <> 'FLEET'");
  });

  it('does not resolve a notice of another branch', async () => {
    const { service, calls } = setup([]);
    await expect(service.resolve(staff, PROBLEM)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(calls[0].params).toEqual([PROBLEM, TENANT, BRANCH, DRIVER]);
  });

  it('resolving twice is not an error', async () => {
    const { service } = setup([{ changed: true }], [{ changed: false }]);
    await expect(service.resolve(staff, PROBLEM)).resolves.toMatchObject({
      changed: true,
    });
    await expect(service.resolve(staff, PROBLEM)).resolves.toMatchObject({
      resolved: true,
      changed: false,
    });
  });
});
