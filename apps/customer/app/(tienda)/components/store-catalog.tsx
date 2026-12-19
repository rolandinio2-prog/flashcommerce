"use client";
import CategoryTabs from "./category-tabs";
import { isRestaurant } from "../../../lib/store-wording";
import { CatalogSection } from "./catalog-section";
import { ProductRow } from "./product-row";
import { storeLayoutOf } from "./store-desktop";
import { BarOrdersButton } from "./store-extras";
import { SauceCounter, SauceSelector } from "./sauce-selector";
import orderStyles from "./order-design.module.css";
import { cartLineKey } from "./cart-model";
import type { Category } from "./flash-menu-client";
import { useCatalog } from "./catalog-context";

/** «4 prendas» when everything in the category has sizes, «4 productos» otherwise. */
function countLabel(category: Category, all: Category[]) {
  const variants = all.flatMap((c) => c.products);
  const roots = category.products.filter((p) => !p.presentationParentId);
  const garments = roots.length > 0 && roots.every((p) => variants.some((c) => c.presentationParentId === p.id && c.variantSize));
  const noun = garments ? "prenda" : "producto";
  return `${roots.length} ${noun}${roots.length === 1 ? "" : "s"}`;
}

/**
 * The menu: category tabs, main dishes as rows, sides and drinks as tiles, and the sauces.
 * Moved unchanged out of FlashMenuClient (composition phase 7).
 */
export default function StoreCatalog({ onOpenOrders }: { onOpenOrders: () => void }) {
  const {
    catalog,
    cart,
    visibleCategories,
    normalizedSearch,
    sauceProducts,
    sauceRevealRequest,
    sauceSummary,
    cartItems,
    cartReady,
    draftRestoring,
    cartUncertain,
    cartLoading,
    pendingCartActions,
    findCatalogProduct,
    addProduct,
    decreaseProduct,
  } = useCatalog();

  const cards = storeLayoutOf(catalog.tenant.storeLayout) === "TARJETAS";
  const videosHref = `/videos/${encodeURIComponent(catalog.tenant.code)}/${encodeURIComponent(catalog.branch.code)}`;

  function renderCategory(category: Category, showTitle = true) {
    return (<section className={orderStyles.category} id={`menu-category-${category.id}`} key={category.id}>
              {showTitle && <h2 className="mb-4 text-xl font-bold">{category.name.trim().toLocaleLowerCase("es") === "guarniciones" ? "Guarniciones (Extras)" : category.name}{cards && <span className={orderStyles.cardCount}>{countLabel(category, catalog.categories)}</span>}</h2>}

              {/* Design v3: rows for main dishes, a two-column grid for sides and drinks; sizes and rice in a sheet. */}
              <div className={cards ? orderStyles.cardGrid : ["guarniciones", "bebidas", "jugos"].includes(category.name.trim().toLocaleLowerCase("es")) ? orderStyles.tileGrid : orderStyles.rowList} role="region" aria-label={"Productos de " + category.name}>
                {category.products.map((product) => {
                  const cartItem = cart[product.id];

                  return (
                    <ProductRow
                      videosHref={videosHref}
                      variant={cards ? "card" : ["guarniciones", "bebidas", "jugos"].includes(category.name.trim().toLocaleLowerCase("es")) ? "tile" : "row"}
                      requiresRice={category.slug === 'pollos'}
                      riceQuantities={Object.fromEntries(Object.entries(cart).map(([key,item]) => [key,item.quantity]))}
                      totalQuantities={Object.values(cart).reduce<Record<string,number>>((counts,item)=>{const id=item.product.baseProductId ?? item.product.id;counts[id]=(counts[id] ?? 0)+item.quantity;return counts;},{})}
                      presentations={catalog.categories.flatMap(group => group.products).filter(child => child.presentationParentId === product.id).sort((a,b) => (a.presentationSortOrder ?? 0) - (b.presentationSortOrder ?? 0)).map(child => ({product:child,label:child.presentationLabel ?? child.name,quantity:cart[child.id]?.quantity ?? 0}))}
                      onAddPresentation={(id,rice) => {const selected=findCatalogProduct(id);if(selected)void addProduct(selected,rice);}}
                      onDecreasePresentation={(id,rice) => void decreaseProduct(cartLineKey(id,rice))}
                      sizeGuide={category.sizeGuide}
                      key={product.id}
                      product={product}
                      quantity={cartItem?.quantity ?? 0}
                      ready={cartReady && !draftRestoring && !cartUncertain}
                      busy={cartLoading} pendingActions={pendingCartActions}
                      onAdd={() => void addProduct(product)}
                      onDecrease={() => void decreaseProduct(product.id)}
                    />
                  );
                })}
              </div>
            </section>);
  }

  return (
    <>
      {/* Audit mockup v2: categories pinned while scrolling (same grouping as the sections below). */}
      <CategoryTabs action={cards ? undefined : <BarOrdersButton onOpen={onOpenOrders} />} tabs={[
        ...visibleCategories.filter(category => !['guarniciones','bebidas','jugos','salsas'].includes(category.slug)).map(category => ({ id: `menu-category-${category.id}`, label: category.name })),
        ...visibleCategories.filter(category => category.slug === 'guarniciones').slice(0, 1).map(category => ({ id: `menu-category-${category.id}`, label: 'Guarniciones' })),
        ...visibleCategories.filter(category => ['bebidas','jugos'].includes(category.slug)).slice(0, 1).map(category => ({ id: `menu-category-${category.id}`, label: 'Bebidas y jugos' })),
        ...(sauceProducts.length > 0 ? [{ id: 'menu-sauces', label: 'Salsas' }] : []),
      ]} />

      <div id="order-catalog" tabIndex={-1} className={`mx-auto max-w-6xl px-5 py-8 ${orderStyles.catalogAnchor} ${orderStyles.catalogCompact}`}>
        {visibleCategories.length === 0 && <p className={orderStyles.empty} role="status">{normalizedSearch ? "No encontramos productos con esa búsqueda." : (isRestaurant(catalog.tenant.businessCategory) ? "El menú estará disponible pronto." : "Los productos estarán disponibles pronto.")}</p>}
        <div className="space-y-10">
          {visibleCategories.filter(category => !['guarniciones','bebidas','jugos','salsas'].includes(category.slug)).map(category => renderCategory(category))}
          {/* Design v3: sides and drinks are plain sections with a tile grid, no bordered panel. */}
          {visibleCategories.some(category => category.slug === 'guarniciones') && <div>
            <h2 className="mb-4 text-xl font-bold">Guarniciones</h2>
            {visibleCategories.filter(category => category.slug === 'guarniciones').map(category => renderCategory(category, false))}
          </div>}
          {visibleCategories.some(category => ['bebidas','jugos'].includes(category.slug)) && <div>
            <h2 className="mb-4 text-xl font-bold">Bebidas y jugos</h2>
            {visibleCategories.filter(category => ['bebidas','jugos'].includes(category.slug)).map(category => renderCategory(category, false))}
          </div>}
          {sauceProducts.length > 0 && <div id="menu-sauces" tabIndex={-1} className={orderStyles.catalogAnchor}>
            <CatalogSection title="Salsas" revealRequest={sauceRevealRequest || (normalizedSearch ? 1 : 0)} summary={<SauceCounter summary={sauceSummary} />}>
              <SauceSelector includedQuantities={Object.fromEntries(cartItems.map(item => [item.product.baseProductId ?? item.product.id, item.includedQuantity ?? 0]))} products={sauceProducts} summary={sauceSummary} quantities={Object.fromEntries(cartItems.map(item => [item.product.baseProductId ?? item.product.id,item.quantity]))}
                ready={cartReady && !draftRestoring && !cartUncertain} busy={cartLoading} pendingActions={pendingCartActions} onAdd={product => { const original = findCatalogProduct(product.id); if (original) void addProduct(original); }} onDecrease={id => void decreaseProduct(id)} />
            </CatalogSection>
          </div>}
        </div>
      </div>
    </>
  );
}
