import {
  CITIES,
  shippingCity,
  shippingDocument,
  shippingPrice,
} from './shipping.service';

describe('V5 national shipping helpers', () => {
  it('accepts Bolivian ID cards with or without department', () => {
    expect(shippingDocument('6543210 lp')).toBe('6543210 LP');
    expect(shippingDocument('6543210LP')).toBe('6543210LP');
    expect(shippingDocument(' 1234567 ')).toBe('1234567');
    expect(shippingDocument('1234567-1B SC')).toBe('1234567-1B SC');
    expect(() => shippingDocument('12')).toThrow();
    expect(() => shippingDocument('ABC123')).toThrow();
    expect(() => shippingDocument(undefined)).toThrow();
  });

  it('only knows the listed cities', () => {
    expect(CITIES.map((c) => c.code)).toContain('LPZ');
    expect(shippingCity('CBB')).toBe('CBB');
    expect(() => shippingCity('XXX')).toThrow();
    expect(() => shippingCity(5)).toThrow();
  });

  it('rounds prices to cents and keeps them in range', () => {
    expect(shippingPrice(25)).toBe(25);
    expect(shippingPrice('19.999')).toBe(20);
    expect(() => shippingPrice(-1)).toThrow();
    expect(() => shippingPrice(1001)).toThrow();
    expect(() => shippingPrice('abc')).toThrow();
  });
});
