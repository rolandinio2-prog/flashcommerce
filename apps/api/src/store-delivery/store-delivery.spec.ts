import { BadRequestException } from '@nestjs/common';

import { upgradeQuote } from '../payments/plan/seller-plan.service';
import { trackingUrl, validateSend } from './store-delivery.service';

describe('V6 store delivery form', () => {
  it('maps the known companies and requires a name for another one', () => {
    expect(validateSend({ carrier: 'YANGO' }).name).toBe('Yango');
    expect(
      validateSend({ carrier: 'OWN', driver: ' Marco,  +591 7 654 3210 ' }),
    ).toEqual({
      name: 'Motos propias',
      driver: 'Marco, +591 7 654 3210',
      trackingUrl: null,
    });
    expect(
      validateSend({ carrier: 'OTHER', otherName: 'Moto Express' }).name,
    ).toBe('Moto Express');
    expect(() => validateSend({ carrier: 'OTHER' })).toThrow(
      BadRequestException,
    );
    expect(() => validateSend({ carrier: 'UBER' })).toThrow(
      BadRequestException,
    );
    expect(() => validateSend({ carrier: 'YANGO', price: 1 })).toThrow(
      BadRequestException,
    );
  });

  it('accepts only https tracking links', () => {
    expect(trackingUrl('https://yango.com/track/abc')).toBe(
      'https://yango.com/track/abc',
    );
    expect(trackingUrl('')).toBeNull();
    expect(() => trackingUrl('http://yango.com/x')).toThrow(
      BadRequestException,
    );
    expect(() => trackingUrl('javascript:alert(1)')).toThrow(
      BadRequestException,
    );
    expect(() => trackingUrl('yango')).toThrow(BadRequestException);
  });
});

describe('V6 plan upgrade quote', () => {
  it('charges the difference for the days left of the month, today included', () => {
    expect(upgradeQuote(150, 250, '2026-12-31', '2026-12-14')).toEqual({
      amount: 58.06,
      daysLeft: 18,
      monthDays: 31,
      difference: 100,
      from: '2026-12-14',
      to: '2026-12-31',
    });
  });

  it('has nothing to charge when moving down or when the month is over', () => {
    expect(upgradeQuote(250, 150, '2026-12-31', '2026-12-14')).toBeNull();
    expect(upgradeQuote(150, 250, '2026-12-10', '2026-12-14')).toBeNull();
  });

  it('charges every day already paid when the store paid months ahead', () => {
    // 17 of 31 days of December, all of January and 14 of 28 days of February.
    expect(upgradeQuote(150, 250, '2027-02-14', '2026-12-15')).toMatchObject({
      amount: 204.84,
      daysLeft: 62,
    });
    // A full year is twelve months of difference, whatever month it starts in.
    expect(upgradeQuote(150, 250, '2028-01-31', '2027-02-01')?.amount).toBe(
      1200,
    );
  });
});
