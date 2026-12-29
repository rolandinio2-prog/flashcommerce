import type { DatabaseService } from '../core/database/database.service';
import {
  commissionedOrigins,
  PlatformCommissionsService,
} from './platform-commissions.service';

describe('monthly commission on live holds paid in cash', () => {
  it('counts them from January 2027 and leaves earlier months as they were', () => {
    expect(commissionedOrigins('2026-12-01')).not.toContain('LIVE_HOLD');
    expect(commissionedOrigins('2027-01-01')).toContain('LIVE_HOLD');
    expect(commissionedOrigins('2027-02-01')).toContain('LIVE_HOLD');
  });

  it('never counts counter sales or courier-only shipments', () => {
    for (const period of ['2026-12-01', '2027-01-01'])
      for (const origin of ['OPS_STAFF', 'COURIER_REQUEST'])
        expect(commissionedOrigins(period)).not.toContain(origin);
  });

  it('asks the database for the origins of that month', async () => {
    const query = jest
      .fn()
      .mockResolvedValue({ rows: [{ n: 0, store: '0', live: '0' }] });
    const service = new PlatformCommissionsService({} as DatabaseService);
    await service.sales({ query }, 'tenant', '2027-01-01');
    await service.sales({ query }, 'tenant', '2026-12-01');
    const sent = query.mock.calls.map(
      (call: [string, unknown[]]) => call[1][2] as string[],
    );
    expect(sent[0]).toContain('LIVE_HOLD');
    expect(sent[1]).not.toContain('LIVE_HOLD');
  });
});
