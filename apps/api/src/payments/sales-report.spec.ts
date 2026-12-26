import { BadRequestException } from '@nestjs/common';
import { SALES_EXPORT_LIMIT, salesReportQuery } from './sales-report.service';

describe('sales report query', () => {
  const day = { from: '2026-12-01', to: '2026-12-26' };

  it('reads the period, the filters and the page', () => {
    expect(salesReportQuery(day)).toEqual({
      ...day,
      payment: null,
      fulfillment: null,
      origin: null,
      offset: 0,
      limit: 50,
    });
    expect(
      salesReportQuery({
        ...day,
        payment: 'DRIVER_CASH',
        fulfillment: 'DELIVERY',
        origin: 'LIVE',
        offset: '50',
      }),
    ).toMatchObject({
      payment: 'DRIVER_CASH',
      fulfillment: 'DELIVERY',
      origin: 'LIVE',
      offset: 50,
    });
  });

  it('exports everything from the start', () => {
    expect(salesReportQuery({ ...day, all: '1', offset: '50' })).toMatchObject({
      offset: 0,
      limit: SALES_EXPORT_LIMIT,
    });
  });

  it('refuses bad dates, long periods and unknown filters', () => {
    for (const bad of [
      {},
      { from: '2026-12-02', to: '2026-12-01' },
      { from: '2025-12-01', to: '2026-12-26' },
      { from: '2026-02-30', to: '2026-03-01' },
      { ...day, payment: 'CARD' },
      { ...day, origin: ['CAJA', 'LIVE'] },
      { ...day, fulfillment: "LOCAL' or 1=1" },
      { ...day, offset: '-1' },
    ])
      expect(() => salesReportQuery(bad)).toThrow(BadRequestException);
  });
});
