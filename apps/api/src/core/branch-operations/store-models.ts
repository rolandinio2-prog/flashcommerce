import { BadRequestException } from '@nestjs/common';

export const STORE_LAYOUTS: readonly string[] = [
  'VITRINA',
  'MOSTRADOR',
  'LIBRETA',
  'TARJETAS',
  'FOGON',
];
export const LAYOUT_ERROR =
  'Elige Vitrina, Mostrador, Libreta, Tarjetas o Fogón.';

/** The finished models a business is offered, by its category, and the one it already uses. */
export function modelsFor(category: string | null, current?: string | null) {
  const list =
    category === 'COMIDA'
      ? ['FOGON', 'VITRINA', 'MOSTRADOR', 'LIBRETA']
      : ['VITRINA', 'TARJETAS', 'MOSTRADOR', 'LIBRETA'];
  return current && !list.includes(current) ? [...list, current] : list;
}

/** Fogón is made for dishes; the other models work for any business. */
export function assertModelFits(layout: string, category: string | null) {
  if (layout === 'FOGON' && category !== 'COMIDA')
    throw new BadRequestException(
      'Fogón es un modelo para negocios de comida.',
    );
}
