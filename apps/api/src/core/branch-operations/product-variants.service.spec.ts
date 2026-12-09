import { gridInput } from './product-variants.service';

const base = {
  revision: 'a'.repeat(64),
  reason: 'Llegó mercadería',
  colors: [
    { name: 'Celeste', hex: '#9DB9D6' },
    { name: 'Negro', hex: null },
  ],
  sizes: ['38', '42'],
};
const full = (over: Partial<{ stock: number; price: string | null }> = {}) =>
  base.colors.flatMap((c) =>
    base.sizes.map((size) => ({
      color: c.name,
      size,
      stock: 2,
      price: null,
      ...over,
    })),
  );

describe('gridInput (V1 sizes and colours)', () => {
  it('accepts a complete grid and normalises prices', () => {
    const cells = full();
    cells[1] = { ...cells[1], price: '190' };
    const r = gridInput({ ...base, cells });
    expect(r.grid.cells).toHaveLength(4);
    expect(r.grid.cells[1].price).toBe('190.00');
    expect(r.grid.colors[1].hex).toBeNull();
  });

  it('accepts sizes without colours', () => {
    const r = gridInput({
      ...base,
      colors: [],
      cells: base.sizes.map((size) => ({
        color: null,
        size,
        stock: 0,
        price: null,
      })),
    });
    expect(r.grid.cells.map((c) => c.size)).toEqual(['38', '42']);
  });

  it('rejects a missing combination', () => {
    expect(() => gridInput({ ...base, cells: full().slice(1) })).toThrow(
      /Completa el stock/,
    );
  });

  it('rejects repeated sizes, bad stock and bad colours', () => {
    expect(() =>
      gridInput({ ...base, sizes: ['38', '38'], cells: [] }),
    ).toThrow(/repetidas/);
    expect(() => gridInput({ ...base, cells: full({ stock: -1 }) })).toThrow(
      /stock/,
    );
    expect(() =>
      gridInput({ ...base, colors: [{ name: 'Rojo', hex: 'red' }], cells: [] }),
    ).toThrow(/Color/);
  });

  it('rejects unknown fields', () => {
    expect(() => gridInput({ ...base, cells: full(), extra: 1 })).toThrow();
  });
});
