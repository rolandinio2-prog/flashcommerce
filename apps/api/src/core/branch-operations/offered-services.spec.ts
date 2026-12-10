import { BadRequestException } from '@nestjs/common';
import {
  defaultOffered,
  effectiveOffered,
  parseOffered,
  serviceFitsBusiness,
} from './service-policy';

describe('offered services (P5)', () => {
  it('restaurants offer everything by default, shops never tables or reservations', () => {
    expect(defaultOffered('COMIDA')).toEqual([
      'TAKEAWAY',
      'DELIVERY',
      'SHIPPING',
      'DINE_IN',
      'RESERVATIONS',
    ]);
    expect(defaultOffered('ROPA')).toEqual([
      'TAKEAWAY',
      'DELIVERY',
      'SHIPPING',
    ]);
  });

  it('keeps the stored choice but drops restaurant services for a shop', () => {
    expect(effectiveOffered('COMIDA', ['TAKEAWAY'])).toEqual(['TAKEAWAY']);
    expect(effectiveOffered('ROPA', ['TAKEAWAY', 'DINE_IN'])).toEqual([
      'TAKEAWAY',
    ]);
    expect(effectiveOffered('ROPA', null)).toEqual(defaultOffered('ROPA'));
  });

  it('validates the console input', () => {
    expect(parseOffered(['DELIVERY', 'TAKEAWAY'], 'ROPA')).toEqual([
      'TAKEAWAY',
      'DELIVERY',
    ]);
    expect(() => parseOffered(['RESERVATIONS'], 'ROPA')).toThrow(
      BadRequestException,
    );
    expect(() => parseOffered(['MAGIC'], 'COMIDA')).toThrow(
      BadRequestException,
    );
    expect(() => parseOffered('TAKEAWAY', 'COMIDA')).toThrow(
      BadRequestException,
    );
  });

  it('maps branch services to offered services', () => {
    expect(serviceFitsBusiness('ORDERING', 'ROPA', [])).toBe(true);
    expect(serviceFitsBusiness('PICKUP', 'ROPA', ['TAKEAWAY'])).toBe(true);
    expect(serviceFitsBusiness('DELIVERY', 'ROPA', ['TAKEAWAY'])).toBe(false);
    expect(serviceFitsBusiness('DINE_IN', 'ROPA', null)).toBe(false);
    expect(serviceFitsBusiness('DINE_IN', 'COMIDA', null)).toBe(true);
    expect(serviceFitsBusiness('RESERVATIONS', 'COMIDA', ['DINE_IN'])).toBe(
      false,
    );
  });
});
