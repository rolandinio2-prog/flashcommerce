import { BadRequestException, NotFoundException } from '@nestjs/common';

import { keepOwn, normalizeField } from './store-design.service';
import {
  assertModelFits,
  collectionView,
  collectionWords,
  modelsFor,
  showcaseView,
  showcaseWords,
} from './store-models';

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

describe('store design, Colección', () => {
  const id = (n: number) => `3f0c1b52-6a0e-4b8f-9c55-0e1d2c3b4a5${n}`;
  const refuses = (field: 'picks' | 'entries', values: unknown[]) => {
    for (const bad of values)
      expect(() => normalizeField(field, bad)).toThrow(BadRequestException);
  };

  it('is offered to every category', () => {
    for (const category of ['COMIDA', 'ROPA', 'ELECTRODOMESTICOS', null]) {
      expect(modelsFor(category)).toContain('COLECCION');
      expect(() => assertModelFits('COLECCION', category)).not.toThrow();
    }
  });

  it('keeps up to eight products, without repeating them', () => {
    expect(normalizeField('picks', [id(1).toUpperCase(), id(2)])).toBe(
      JSON.stringify([id(1), id(2)]),
    );
    expect(normalizeField('picks', [])).toBeNull();
    refuses('picks', [
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map(id),
      [id(1), id(1).toUpperCase()],
      ['x'],
      [null],
      id(1),
    ]);
  });

  it('keeps up to three categories, with one key order', () => {
    expect(
      normalizeField('entries', [
        { phrase: '  Para  hoy ', categoryId: id(1) },
      ]),
    ).toBe(
      JSON.stringify([
        { categoryId: id(1), imageId: null, phrase: 'Para hoy' },
      ]),
    );
    refuses('entries', [
      [1, 2, 3, 4].map((n) => ({ categoryId: id(n) })),
      [{ categoryId: id(1) }, { categoryId: id(1) }],
      [{ categoryId: id(1), imageId: 'https://otra.web/foto.jpg' }],
      [{ categoryId: id(1), phrase: 'x'.repeat(81) }],
      [{}],
      [null],
    ]);
  });

  it('drops what was deleted and refuses what was never in the list', () => {
    const keep = (list: string[], own: string[], saved: string[]) =>
      keepOwn(
        list,
        (x) => x,
        own.map((x) => ({ id: x })),
        saved,
        'No está.',
      );
    expect(keep(['a', 'b'], ['b'], ['a'])).toEqual(['b']);
    expect(() => keep(['a', 'b'], ['b'], [])).toThrow(NotFoundException);
  });

  it('decides «Talla» or «Tamaño» on the server', () => {
    expect(collectionWords('ROPA').size).toBe('Talla');
    for (const category of ['COMIDA', 'ELECTRODOMESTICOS', 'OTROS', null])
      expect(collectionWords(category).size).toBe('Tamaño');
  });

  it('hides the highlighted piece without its photo or its title', () => {
    const design = {
      picksTitle: null,
      picks: null,
      entriesTitle: 'Por ambiente',
      entries: null,
      pieceTitle: 'Cosido aquí',
      pieceText: null,
      pieceImageId: id(1) as string | null,
    };
    expect(collectionView('ROPA', design)).toMatchObject({
      picksTitle: 'Recién llegado',
      picks: [],
      entriesTitle: 'Por ambiente',
      piece: { title: 'Cosido aquí' },
    });
    expect(
      collectionView('ROPA', { ...design, pieceImageId: null }).piece,
    ).toBeNull();
    expect(
      collectionView('ROPA', { ...design, pieceTitle: null }).piece,
    ).toBeNull();
    expect(collectionView('ROPA', null).piece).toBeNull();
  });
});

describe('store design, Escaparate', () => {
  const category = '3F0C1B52-6A0E-4B8F-9C55-0E1D2C3B4A51';
  const empty = {
    noticeText: null,
    noticeLink: null,
    noticeCategoryId: null,
    showcaseTitle: null,
    picks: null,
    phrases: null,
    videosTitle: null,
  };

  it('is offered to every category', () => {
    for (const c of ['COMIDA', 'ROPA', 'ELECTRODOMESTICOS', null]) {
      expect(modelsFor(c)).toContain('ESCAPARATE');
      expect(() => assertModelFits('ESCAPARATE', c)).not.toThrow();
    }
    expect(normalizeField('storeLayout', 'ESCAPARATE')).toBe('ESCAPARATE');
  });

  it('keeps up to four phrases and leaves out the empty ones', () => {
    expect(
      normalizeField('phrases', [
        '  Hecho   aquí ',
        ' ',
        'Envío a todo el país',
      ]),
    ).toBe(JSON.stringify(['Hecho aquí', 'Envío a todo el país']));
    expect(normalizeField('phrases', [])).toBeNull();
    expect(normalizeField('phrases', ['', null])).toBeNull();
    for (const bad of [
      ['a', 'b', 'c', 'd', 'e'],
      ['x'.repeat(41)],
      [1],
      'Hecho aquí',
      { 0: 'a' },
    ])
      expect(() => normalizeField('phrases', bad)).toThrow(BadRequestException);
  });

  it('limits the line above the store and checks its category', () => {
    expect(() => normalizeField('noticeText', 'x'.repeat(81))).toThrow();
    expect(() => normalizeField('noticeLink', 'x'.repeat(31))).toThrow();
    expect(() => normalizeField('showcaseTitle', 'x'.repeat(61))).toThrow();
    expect(() => normalizeField('videosTitle', 'x'.repeat(61))).toThrow();
    expect(normalizeField('noticeCategoryId', category)).toBe(
      category.toLowerCase(),
    );
    expect(normalizeField('noticeCategoryId', null)).toBeNull();
    for (const bad of ['x', 'https://otra.web', 7, {}])
      expect(() => normalizeField('noticeCategoryId', bad)).toThrow(
        BadRequestException,
      );
  });

  it('shows the line only with its text, and its category only with a link', () => {
    expect(showcaseView('ROPA', null).notice).toBeNull();
    expect(
      showcaseView('ROPA', { ...empty, noticeLink: 'Ver' }).notice,
    ).toBeNull();
    const notice = { noticeText: 'Llegó lo nuevo', noticeCategoryId: category };
    expect(showcaseView('ROPA', { ...empty, ...notice }).notice).toEqual({
      text: 'Llegó lo nuevo',
      link: null,
      categoryId: null,
    });
    expect(
      showcaseView('ROPA', { ...empty, ...notice, noticeLink: 'Ver' }).notice,
    ).toEqual({ text: 'Llegó lo nuevo', link: 'Ver', categoryId: category });
  });

  it('uses the words of the category until the business writes its own', () => {
    expect(showcaseView('OTROS', empty)).toMatchObject({
      title: 'Nuestra vitrina',
      picksTab: 'Nuevo',
      picks: [],
      phrases: [],
    });
    expect(showcaseWords('COMIDA').title).toBe('Nuestra carta');
    expect(
      showcaseView('COMIDA', { ...empty, showcaseTitle: 'Del horno' }).title,
    ).toBe('Del horno');
  });
});
