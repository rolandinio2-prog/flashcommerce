import { isRestaurant } from "../../../lib/store-wording";
import type { CartItem } from "./cart-model";
import type { Catalog } from "./flash-menu-client";

/** T5 «¿Algo más?»: up to 4 available products that are not in the order; sides and drinks in a restaurant. */
export function cartSuggestions(catalog: Catalog, items: readonly CartItem[]) {
  const all = catalog.categories.flatMap((category) => category.products);
  const parents = new Map(all.map((p) => [p.id, p.presentationParentId ?? null]));
  const inOrder = new Set(items.flatMap(({ product }) => { const id = product.baseProductId ?? product.id; return [id, parents.get(id) ?? id]; }));
  const free = (p: (typeof all)[number]) => p.available && !inOrder.has(p.id);
  if (isRestaurant(catalog.tenant.businessCategory)) {
    return catalog.categories.filter((c) => ["guarniciones", "bebidas", "jugos"].includes(c.slug)).flatMap((c) => c.products)
      .filter((p) => free(p) && !p.hasPresentations).slice(0, 4);
  }
  return all.filter((p) => free(p) && !p.presentationParentId && !p.garnishParentId).flatMap((p) => {
    if (!p.hasPresentations) return [p];
    const prices = all.filter((child) => child.presentationParentId === p.id && child.available).map((child) => child.price);
    if (!prices.length) return [];
    const price = Math.min(...prices);
    return [{ ...p, price, priceFrom: prices.some((other) => other !== price) }];
  }).slice(0, 4);
}
