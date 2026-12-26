import { BadRequestException, ConflictException } from '@nestjs/common';
import { adjustedStock, stockAdjustmentInput } from './product-stock.service';

describe('stock adjustments', () => {
  it('validates the body', () => {
    expect(
      stockAdjustmentInput({
        kind: 'RECEIVED',
        quantity: 20,
        note: ' Proveedor ',
      }),
    ).toEqual({
      kind: 'RECEIVED',
      quantity: 20,
      note: 'Proveedor',
    });
    expect(stockAdjustmentInput({ kind: 'COUNT', quantity: 0 }).quantity).toBe(
      0,
    );
    expect(stockAdjustmentInput({ kind: 'UNTRACK' })).toEqual({
      kind: 'UNTRACK',
      quantity: 0,
      note: null,
    });
    for (const bad of [
      { kind: 'RECEIVED', quantity: 0 },
      { kind: 'LOSS', quantity: 1.5 },
      { kind: 'COUNT', quantity: 100000 },
      { kind: 'SOLD', quantity: 1 },
      { kind: 'RECEIVED', quantity: 1, note: 'x'.repeat(201) },
      { kind: 'RECEIVED', quantity: 1, extra: true },
    ])
      expect(() => stockAdjustmentInput(bad)).toThrow(BadRequestException);
  });

  it('computes the new stock', () => {
    expect(
      adjustedStock(3, { kind: 'RECEIVED', quantity: 20, note: null }),
    ).toBe(23);
    expect(
      adjustedStock(null, { kind: 'RECEIVED', quantity: 5, note: null }),
    ).toBe(5);
    expect(adjustedStock(7, { kind: 'COUNT', quantity: 6, note: null })).toBe(
      6,
    );
    expect(adjustedStock(3, { kind: 'LOSS', quantity: 3, note: null })).toBe(0);
    expect(
      adjustedStock(3, { kind: 'UNTRACK', quantity: 0, note: null }),
    ).toBeNull();
  });

  it('refuses a loss larger than the stock or on an untracked product', () => {
    expect(() =>
      adjustedStock(3, { kind: 'LOSS', quantity: 4, note: null }),
    ).toThrow('No puedes restar más de las 3 unidades que tienes.');
    expect(() =>
      adjustedStock(null, { kind: 'LOSS', quantity: 1, note: null }),
    ).toThrow(ConflictException);
    expect(() =>
      adjustedStock(99_999, { kind: 'RECEIVED', quantity: 1, note: null }),
    ).toThrow(BadRequestException);
  });
});
