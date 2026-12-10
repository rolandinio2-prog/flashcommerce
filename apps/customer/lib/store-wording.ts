/**
 * Restaurants show a menu; every other business shows its products. Unknown category = restaurant wording,
 * so stores created before business categories keep the words they always had.
 */
export const isRestaurant = (businessCategory: string | null | undefined) =>
  !businessCategory || businessCategory === "COMIDA";

export const browseLabel = (businessCategory: string | null | undefined) =>
  isRestaurant(businessCategory) ? "Ver el menú" : "Ver productos";

/** «menú» for restaurants, «tienda» for the rest: «Volver al menú» / «Volver a la tienda». */
export const backToStoreLabel = (businessCategory: string | null | undefined) =>
  isRestaurant(businessCategory) ? "Volver al menú" : "Volver a la tienda";

/** The public path of a store: /menu/… for restaurants, /tienda/… for any other business. Both routes show the same page. */
export function storePath(businessCategory: string | null | undefined, tenant: string, branch?: string | null) {
  const base = `/${isRestaurant(businessCategory) ? "menu" : "tienda"}/${encodeURIComponent(tenant)}`;
  return branch ? `${base}/${encodeURIComponent(branch)}` : base;
}
