import { BadRequestException } from '@nestjs/common';
import { scheduleDate } from './live.service';

describe('scheduleDate', () => {
  it('treats empty values as no date', () => {
    expect(scheduleDate(undefined)).toBeNull();
    expect(scheduleDate(null)).toBeNull();
    expect(scheduleDate('')).toBeNull();
  });
  it('normalizes a valid date to ISO', () => {
    expect(scheduleDate('2026-12-24T20:00:00-04:00')).toBe(
      '2026-12-25T00:00:00.000Z',
    );
  });
  it('rejects anything else', () => {
    expect(() => scheduleDate('mañana')).toThrow(BadRequestException);
    expect(() => scheduleDate(5)).toThrow(BadRequestException);
  });
});
