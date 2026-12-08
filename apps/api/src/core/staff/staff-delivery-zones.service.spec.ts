import { validateZone } from './staff-delivery-zones.service';

const ok = {
  name: ' Cerca ',
  radiusKm: 3,
  fee: 10,
  minimumOrder: 50,
  etaMin: 20,
  etaMax: 35,
  active: true,
};

describe('validateZone', () => {
  it('accepts a radius zone and tidies the name', () => {
    expect(validateZone(ok)).toEqual({ ...ok, name: 'Cerca' });
  });
  it('refuses a "hasta" time that is not after "desde"', () => {
    expect(() => validateZone({ ...ok, etaMax: 15 })).toThrow(
      'El tiempo «hasta» debe ser mayor que 20.',
    );
  });
  it('checks radius, money and unknown fields', () => {
    expect(() => validateZone({ ...ok, radiusKm: 40 })).toThrow(
      'El radio va de 0.5 a 30 km.',
    );
    expect(() => validateZone({ ...ok, fee: 10.555 })).toThrow('Tarifa');
    expect(() => validateZone({ ...ok, area: 'x' })).toThrow(
      'Campos no permitidos.',
    );
  });
  it('does not ask a radius for custom zones', () => {
    const { radiusKm: _r, ...rest } = ok;
    expect(validateZone(rest, true).radiusKm).toBeNull();
  });
});
