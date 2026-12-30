import type { BusinessCategory } from '../../../lib/flash-api';
import type { IconName } from './fp-icons';

/* M1/M2 rubros (design/marketplace/PLAN.md). Plain module: used by server pages too. */

/** `cardLabel` marks where a long name may break in the narrow card of the home (soft hyphen). */
export const RUBROS: Record<BusinessCategory, { label: string; cardLabel?: string; detail: string; icon: IconName; slug: string }> = {
  ROPA: { label: 'Ropa y moda', detail: 'Mujer, hombre, niños, calzado', icon: 'shirt', slug: 'ropa' },
  COMIDA: { label: 'Comida', detail: 'Pollo, pizza, postres, bebidas', icon: 'dine', slug: 'comida' },
  TECNOLOGIA: { label: 'Tecnología', detail: 'Celulares, laptops, accesorios', icon: 'phone', slug: 'tecnologia' },
  ELECTRODOMESTICOS: { label: 'Electrodomésticos', cardLabel: 'Electro\u00ADdomés\u00ADticos', detail: 'Refrigeradores, lavadoras, licuadoras', icon: 'washer', slug: 'electrodomesticos' },
  BELLEZA: { label: 'Belleza', detail: 'Maquillaje, cuidado de piel', icon: 'sparkles', slug: 'belleza' },
  HOGAR: { label: 'Hogar', detail: 'Muebles, cocina, decoración', icon: 'sofa', slug: 'hogar' },
  MERCADO: { label: 'Mercado', detail: 'Abarrotes, frutas, bebidas', icon: 'basket', slug: 'mercado' },
  FARMACIA: { label: 'Farmacia', detail: 'Medicamentos y cuidado personal', icon: 'pill', slug: 'farmacia' },
  OTROS: { label: 'Servicios', detail: 'Delivery, reparaciones, eventos', icon: 'grid', slug: 'servicios' },
};

export function rubroFromSlug(slug: string | null | undefined): BusinessCategory | null {
  const hit = (Object.keys(RUBROS) as BusinessCategory[]).find((c) => RUBROS[c].slug === slug);
  return hit ?? null;
}

