import { BadRequestException } from '@nestjs/common';

import { normalizeField } from './store-design.service';

describe('store design promotion (T2)', () => {
  it('trims the promotion text and limits it to 80 letters', () => {
    expect(normalizeField('promoText', '  2x1   en jeans ')).toBe(
      '2x1 en jeans',
    );
    expect(() => normalizeField('promoText', 'x'.repeat(81))).toThrow(
      BadRequestException,
    );
  });

  it('stores the end time in UTC', () => {
    expect(normalizeField('promoEndsAt', '2026-12-13T23:59:00-04:00')).toBe(
      '2026-12-14T03:59:00.000Z',
    );
    expect(normalizeField('promoEndsAt', null)).toBeNull();
    expect(() => normalizeField('promoEndsAt', 'mañana')).toThrow(
      BadRequestException,
    );
  });
});
