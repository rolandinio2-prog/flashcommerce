import { Logger } from '@nestjs/common';
import type { DatabaseService } from '../core/database/database.service';
import {
  DRIVER_LOCATION_DELETE_BATCH,
  DriverLocationRetentionService,
} from './driver-location-retention.service';

function setup(batches: (number | Error)[], acquired = true) {
  const deletes: unknown[][] = [];
  const query = jest.fn((sql: string, params: unknown[] = []) => {
    if (sql.includes('pg_try_advisory_xact_lock'))
      return Promise.resolve({ rows: [{ acquired }] });
    if (!sql.startsWith('delete')) return Promise.resolve({ rows: [] });
    deletes.push(params);
    const next = batches.shift() ?? 0;
    return next instanceof Error
      ? Promise.reject(next)
      : Promise.resolve({ rows: [], rowCount: next });
  });
  const db = {
    withTransaction: (work: (client: unknown) => unknown) => work({ query }),
  } as unknown as DatabaseService;
  return { service: new DriverLocationRetentionService(db), deletes };
}

describe('DriverLocationRetentionService', () => {
  let error: jest.SpyInstance;
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });
  afterEach(() => jest.restoreAllMocks());

  it('keeps 90 days and continues until a batch is not full', async () => {
    const { service, deletes } = setup([DRIVER_LOCATION_DELETE_BATCH, 12]);
    await service.runOnce();
    expect(deletes).toEqual([
      [90, DRIVER_LOCATION_DELETE_BATCH],
      [90, DRIVER_LOCATION_DELETE_BATCH],
    ]);
  });

  it('does nothing while another instance is deleting', async () => {
    const { service, deletes } = setup([], false);
    await service.runOnce();
    expect(deletes).toHaveLength(0);
  });

  it('reports a failure and tries again on the next run', async () => {
    const { service, deletes } = setup([new Error('timeout'), 3]);
    await service.runOnce();
    expect(error).toHaveBeenCalledWith(
      'DRIVER_LOCATION_RETENTION_FAILED: timeout',
    );
    await service.runOnce();
    expect(deletes).toHaveLength(2);
  });

  it('does not start after shutdown', async () => {
    const { service, deletes } = setup([5]);
    await service.onModuleDestroy();
    await service.runOnce();
    expect(deletes).toHaveLength(0);
  });
});
