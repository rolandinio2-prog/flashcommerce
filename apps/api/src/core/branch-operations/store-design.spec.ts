import { BadRequestException } from '@nestjs/common';

import { normalizeField } from './store-design.service';
import { assertModelFits, modelsFor } from './store-models';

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

describe('store design, Fogón', () => {
  const dish = '3F0C1B52-6A0E-4B8F-9C55-0E1D2C3B4A59';
  const photo = '7a1d5c80-1f0b-4c7e-8a44-5b6c7d8e9f00';

  it('accepts the model and rejects an unknown one', () => {
    expect(normalizeField('storeLayout', 'FOGON')).toBe('FOGON');
    expect(() => normalizeField('storeLayout', 'NEON')).toThrow(
      BadRequestException,
    );
  });

  it('writes the dishes with one key order, so they compare as text', () => {
    const expected = JSON.stringify([
      { productId: dish.toLowerCase(), fireImageId: photo },
    ]);
    expect(
      normalizeField('houseDishes', [{ fireImageId: photo, productId: dish }]),
    ).toBe(expected);
    expect(normalizeField('houseDishes', [])).toBeNull();
    expect(normalizeField('houseDishes', null)).toBeNull();
  });

  it('refuses more than three dishes, repeated ones and invalid ids', () => {
    const other = (n: number) => ({
      productId: `3f0c1b52-6a0e-4b8f-9c55-0e1d2c3b4a5${n}`,
    });
    for (const bad of [
      [other(1), other(2), other(3), other(4)],
      [{ productId: dish }, { productId: dish.toLowerCase() }],
      [{ productId: 'x' }],
      [{ productId: dish, fireImageId: 'https://otra.web/foto.jpg' }],
      [null],
      'x',
    ])
      expect(() => normalizeField('houseDishes', bad)).toThrow(
        BadRequestException,
      );
  });

  it('offers Fogón only to restaurants and keeps the model already in use', () => {
    expect(modelsFor('COMIDA')).toContain('FOGON');
    expect(modelsFor('ROPA')).not.toContain('FOGON');
    expect(modelsFor('COMIDA', 'TARJETAS')).toContain('TARJETAS');
    expect(() => assertModelFits('FOGON', 'COMIDA')).not.toThrow();
    expect(() => assertModelFits('FOGON', 'ROPA')).toThrow(BadRequestException);
    expect(() => assertModelFits('FOGON', null)).toThrow(BadRequestException);
  });

  it('limits the texts', () => {
    expect(() => normalizeField('coverTitle', 'x'.repeat(61))).toThrow();
    expect(() => normalizeField('storyTitle', 'x'.repeat(81))).toThrow();
    expect(() => normalizeField('storyText', 'x'.repeat(401))).toThrow();
  });
});
