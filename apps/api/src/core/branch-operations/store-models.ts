import { BadRequestException } from '@nestjs/common';

export const STORE_LAYOUTS: readonly string[] = [
  'VITRINA',
  'MOSTRADOR',
  'LIBRETA',
  'TARJETAS',
  'FOGON',
  'COLECCION',
];
export const LAYOUT_ERROR =
  'Elige Vitrina, Mostrador, Libreta, Tarjetas, Fogón o Colección.';

/** The finished models a business is offered, by its category, and the one it already uses. */
export function modelsFor(category: string | null, current?: string | null) {
  const list =
    category === 'COMIDA'
      ? ['FOGON', 'COLECCION', 'VITRINA', 'MOSTRADOR', 'LIBRETA']
      : ['COLECCION', 'VITRINA', 'TARJETAS', 'MOSTRADOR', 'LIBRETA'];
  return current && !list.includes(current) ? [...list, current] : list;
}

/** Fogón is made for dishes; the other models work for any business. */
export function assertModelFits(layout: string, category: string | null) {
  if (layout === 'FOGON' && category !== 'COMIDA')
    throw new BadRequestException(
      'Fogón es un modelo para negocios de comida.',
    );
}

/** The words Colección uses. The server decides them, so the store never branches by category. */
export type CollectionWords = {
  size: 'Talla' | 'Tamaño';
  picksTitle: string;
  picksHelp: string;
  entriesTitle: string;
  catalogTitle: string;
  browse: string;
  more: string;
  /** «+» on every card of the catalog, for what is usually ordered without looking at it twice. */
  quickAdd: boolean;
  /** Which sample photos the owner's preview uses while the business has none. */
  samples: 'ropa' | 'equipos' | 'comida';
};

export function collectionWords(category: string | null): CollectionWords {
  if (category === 'COMIDA')
    return {
      size: 'Tamaño',
      picksTitle: 'Lo que más piden',
      picksHelp: 'Agrégalo aquí mismo.',
      entriesTitle: 'Compra por antojo',
      catalogTitle: 'La carta',
      browse: 'Ver la carta',
      more: 'Ver más platos',
      quickAdd: true,
      samples: 'comida',
    };
  if (category === 'ROPA')
    return {
      size: 'Talla',
      picksTitle: 'Recién llegado',
      picksHelp: 'Elige color y talla aquí mismo.',
      entriesTitle: 'Compra por prenda',
      catalogTitle: 'Todas las prendas',
      browse: 'Ver la colección',
      more: 'Ver más prendas',
      quickAdd: false,
      samples: 'ropa',
    };
  const devices = category === 'ELECTRODOMESTICOS';
  return {
    size: 'Tamaño',
    picksTitle: 'Recién llegado',
    picksHelp: 'Elige aquí mismo.',
    entriesTitle: 'Compra por categoría',
    catalogTitle: devices ? 'Todos los equipos' : 'Todos los productos',
    browse: devices ? 'Ver los equipos' : 'Ver los productos',
    more: devices ? 'Ver más equipos' : 'Ver más productos',
    quickAdd: false,
    samples: 'equipos',
  };
}

type CollectionDesign = {
  picksTitle: string | null;
  picks: string[] | null;
  entriesTitle: string | null;
  entries:
    | { categoryId: string; imageId: string | null; phrase: string | null }[]
    | null;
  pieceTitle: string | null;
  pieceText: string | null;
  pieceImageId: string | null;
};
const image = (id: string | null) =>
  id ? `/api/v1/catalog/images/${id}` : null;

/** What the public store shows with Colección. The highlighted piece needs its photo and its title. */
export function collectionView(
  category: string | null,
  design: CollectionDesign | null,
) {
  const words = collectionWords(category);
  return {
    size: words.size,
    picksHelp: words.picksHelp,
    catalogTitle: words.catalogTitle,
    browse: words.browse,
    more: words.more,
    quickAdd: words.quickAdd,
    picksTitle: design?.picksTitle ?? words.picksTitle,
    picks: design?.picks ?? [],
    entriesTitle: design?.entriesTitle ?? words.entriesTitle,
    entries: (design?.entries ?? []).map((e) => ({
      categoryId: e.categoryId,
      imageUrl: image(e.imageId),
      phrase: e.phrase,
    })),
    piece:
      design?.pieceTitle && design.pieceImageId
        ? {
            title: design.pieceTitle,
            text: design.pieceText,
            imageUrl: image(design.pieceImageId),
          }
        : null,
  };
}
