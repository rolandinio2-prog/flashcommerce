import { guideInput, photosInput } from './clothing-catalog.service';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

describe('V2 garment photos', () => {
  it('accepts up to 6 photos with colours of the garment', () => {
    const out = photosInput(
      {
        photos: [
          { imageId: id(1), color: 'Celeste' },
          { imageId: id(2), color: null },
          { imageId: id(3) },
        ],
      },
      ['Celeste', 'Negro'],
    );
    expect(out).toEqual([
      { imageId: id(1), color: 'Celeste' },
      { imageId: id(2), color: null },
      { imageId: id(3), color: null },
    ]);
    expect(photosInput({ photos: [] }, [])).toEqual([]);
  });

  it('refuses more than 6, repeated photos and foreign colours', () => {
    const seven = Array.from({ length: 7 }, (_, i) => ({ imageId: id(i) }));
    expect(() => photosInput({ photos: seven }, [])).toThrow('Hasta 6');
    expect(() =>
      photosInput({ photos: [{ imageId: id(1) }, { imageId: id(1) }] }, []),
    ).toThrow('repetida');
    expect(() =>
      photosInput({ photos: [{ imageId: id(1), color: 'Rojo' }] }, ['Negro']),
    ).toThrow('no es de esta prenda');
    expect(() => photosInput({ photos: [{ imageId: 'x' }] }, [])).toThrow(
      'imageId',
    );
    expect(() => photosInput({ photos: [], extra: 1 }, [])).toThrow();
  });
});

describe('V2 size guide', () => {
  const ok = {
    measures: ['Cintura', 'Cadera', 'Largo'],
    rows: [
      { size: '38', values: [72, '98', 101.25] },
      { size: 'm', values: [null, '', 70] },
    ],
  };

  it('normalises sizes and values', () => {
    expect(guideInput(ok)).toEqual({
      measures: ['Cintura', 'Cadera', 'Largo'],
      rows: [
        { size: '38', values: [72, 98, 101.3] },
        { size: 'M', values: [null, null, 70] },
      ],
    });
  });

  it('refuses broken guides', () => {
    expect(() => guideInput({ ...ok, measures: [] })).toThrow('medidas');
    expect(() =>
      guideInput({ ...ok, measures: ['Cintura', 'cintura', 'Largo'] }),
    ).toThrow('repetida');
    expect(() =>
      guideInput({ ...ok, rows: [{ size: '38', values: [1, 2] }] }),
    ).toThrow('un valor por medida');
    expect(() =>
      guideInput({
        ...ok,
        rows: [
          { size: '38', values: [1, 2, 3] },
          { size: '38', values: [1, 2, 3] },
        ],
      }),
    ).toThrow('repetida');
    expect(() =>
      guideInput({ ...ok, rows: [{ size: '38', values: [1, 2, -3] }] }),
    ).toThrow('centímetros');
  });
});
