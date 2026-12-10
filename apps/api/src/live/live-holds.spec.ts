import {
  holdMinutes,
  holdName,
  holdPhone,
  holderHash,
} from './live-holds.service';

describe('live holds input', () => {
  it('accepts Bolivian mobiles with or without +591', () => {
    expect(holdPhone('7012 3456')).toBe('70123456');
    expect(holdPhone('+591 60123456')).toBe('60123456');
    expect(() => holdPhone('2245678')).toThrow();
    expect(() => holdPhone('50123456')).toThrow();
  });

  it('trims the name and refuses empty ones', () => {
    expect(holdName('  Carla   Rojas ')).toBe('Carla Rojas');
    expect(() => holdName(' ')).toThrow();
  });

  it('keeps the hold time between 5 and 30 minutes', () => {
    expect(holdMinutes(10)).toBe(10);
    expect(holdMinutes('30')).toBe(30);
    expect(() => holdMinutes(4)).toThrow();
    expect(() => holdMinutes(31)).toThrow();
    expect(() => holdMinutes(7.5)).toThrow();
  });

  it('stores only a hash of the phone id', () => {
    const h = holderHash('abcdefghijklmnop1234');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(holderHash('abcdefghijklmnop1234')).toBe(h);
    expect(() => holderHash('short')).toThrow();
  });
});
