"use client";
import CategoryTabs, { CategoryFilter } from "./category-tabs";
import { isRestaurant } from "../../../lib/store-wording";
import { CatalogSection } from "./catalog-section";
import { ProductRow } from "./product-row";
import { storeLayoutOf } from "./store-desktop";
import { isSmallCatalog } from "./store-cards";
import { BarOrdersButton } from "./store-extras";
import { SauceCounter, SauceSelector } from "./sauce-selector";
import fogonStyles from "./store-fogon.module.css";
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
    categoryFilter,
    setCategoryFilter,
    sauceProducts,
    cartReady,
    draftRestoring,
    cartUncertain,
    cartLoading,
    pendingCartActions,
    findCatalogProduct,
    addProduct,
    decreaseProduct,
  } = useCatalog();

  const layout = storeLayoutOf(catalog.tenant.storeLayout);
  const cards = layout === "TARJETAS";
  const fogon = layout === "FOGON";
  const videosHref = `/videos/${encodeURIComponent(catalog.tenant.code)}/${encodeURIComponent(catalog.branch.code)}`;

  const store = cards ? { tenant: catalog.tenant.code, branch: catalog.branch.code, name: catalog.tenant.name } : undefined;

  function renderProduct(category: Category, product: Category["products"][number]) {
    const isTile = !fogon && ["guarniciones", "bebidas", "jugos"].includes(category.name.trim().toLocaleLowerCase("es"));
    return (
      <ProductRow
        store={store}
        videosHref={videosHref}
        variant={cards ? "card" : isTile ? "tile" : "row"}
        requiresRice={Boolean(category.requiresRice)}
        riceQuantities={Object.fromEntries(Object.entries(cart).map(([key,item]) => [key,item.quantity]))}
        totalQuantities={Object.values(cart).reduce<Record<string,number>>((counts,item)=>{const id=item.product.baseProductId ?? item.product.id;counts[id]=(counts[id] ?? 0)+item.quantity;return counts;},{})}
        presentations={catalog.categories.flatMap(group => group.products).filter(child => child.presentationParentId === product.id).sort((a,b) => (a.presentationSortOrder ?? 0) - (b.presentationSortOrder ?? 0)).map(child => ({product:child,label:child.presentationLabel ?? child.name,quantity:cart[child.id]?.quantity ?? 0}))}
        onAddPresentation={(id,rice) => {const selected=findCatalogProduct(id);if(selected)void addProduct(selected,rice);}}
        onDecreasePresentation={(id,rice) => void decreaseProduct(cartLineKey(id,rice))}
        sizeGuide={category.sizeGuide}
        key={product.id}
        product={product}
        quantity={cart[product.id]?.quantity ?? 0}
        ready={cartReady && !draftRestoring && !cartUncertain}
        busy={cartLoading} pendingActions={pendingCartActions}
        onAdd={() => void addProduct(product)}
        onDecrease={() => void decreaseProduct(product.id)}
      />
    );
  }

  function renderCategory(category: Category, showTitle = true) {
    return (<section className={orderStyles.category} id={`menu-category-${category.id}`} key={category.id}>
              {showTitle && <h2 className="mb-4 text-xl font-bold">{category.name.trim().toLocaleLowerCase("es") === "guarniciones" ? "Guarniciones (Extras)" : category.name}{cards && <span className={orderStyles.cardCount}>{countLabel(category, catalog.categories)}</span>}</h2>}

              {/* Design v3: rows for main dishes, a two-column grid for sides and drinks; sizes and rice in a sheet. */}
              <div className={cards ? orderStyles.cardGrid : !fogon && ["guarniciones", "bebidas", "jugos"].includes(category.name.trim().toLocaleLowerCase("es")) ? orderStyles.tileGrid : orderStyles.rowList} role="region" aria-label={"Productos de " + category.name}>
                {category.products.map((product) => renderProduct(category, product))}
              </div>
            </section>);
  }

  // T4 (d69kxx, xgr63): few products fit in one grid; a row per category would be almost empty. A search looks in all of them.
  if (cards && isSmallCatalog(catalog)) {
    const picked = normalizedSearch ? undefined : visibleCategories.find((c) => c.id === categoryFilter);
    const shown = picked ? [picked] : visibleCategories;
    const title = normalizedSearch ? "Resultados" : picked?.name ?? (visibleCategories.length === 1 ? visibleCategories[0].name : "Todos los productos");
    return (
      <>
        <CategoryFilter value={picked?.id ?? null} onChange={setCategoryFilter}
          options={catalog.categories.filter((c) => c.products.length > 0).map((c) => ({ id: c.id, label: c.name }))} />
        <div id="order-catalog" tabIndex={-1} className={`mx-auto max-w-6xl px-5 py-8 ${orderStyles.catalogAnchor} ${orderStyles.catalogCompact}`}>
          {shown.length === 0
            ? <p className={orderStyles.empty} role="status">{normalizedSearch ? "No encontramos productos con esa búsqueda." : "Los productos estarán disponibles pronto."}</p>
            : <section className={orderStyles.category} aria-label={title}>
                <h2 className="mb-4 text-xl font-bold" aria-live="polite">{title}</h2>
                <div className={orderStyles.cardGrid}>{shown.flatMap((c) => c.products.map((p) => renderProduct(c, p)))}</div>
              </section>}
        </div>
      </>
    );
  }

  return (
    <>
      {/* Audit mockup v2: categories pinned while scrolling (same grouping as the sections below). */}
      <CategoryTabs heading={fogon ? <h2 className={fogonStyles.menuTitle}>La carta</h2> : undefined} action={cards || fogon ? undefined : <BarOrdersButton onOpen={onOpenOrders} />} tabs={[
        ...visibleCategories.filter(category => !category.saucePromotion && !['guarniciones','bebidas','jugos'].includes(category.slug)).map(category => ({ id: `menu-category-${category.id}`, label: category.name })),
        ...visibleCategories.filter(category => category.slug === 'guarniciones').slice(0, 1).map(category => ({ id: `menu-category-${category.id}`, label: 'Guarniciones' })),
        ...visibleCategories.filter(category => ['bebidas','jugos'].includes(category.slug)).slice(0, 1).map(category => ({ id: `menu-category-${category.id}`, label: 'Bebidas y jugos' })),
        ...(sauceProducts.length > 0 ? [{ id: 'menu-sauces', label: 'Salsas' }] : []),
      ]} />

      <div id="order-catalog" tabIndex={-1} className={`mx-auto max-w-6xl px-5 py-8 ${orderStyles.catalogAnchor} ${orderStyles.catalogCompact}`}>
        {visibleCategories.length === 0 && <p className={orderStyles.empty} role="status">{normalizedSearch ? "No encontramos productos con esa búsqueda." : (isRestaurant(catalog.tenant.businessCategory) ? "El menú estará disponible pronto." : "Los productos estarán disponibles pronto.")}</p>}
        <div className="space-y-10">
          {visibleCategories.filter(category => !category.saucePromotion && !['guarniciones','bebidas','jugos'].includes(category.slug)).map(category => renderCategory(category))}
          {/* Design v3: sides and drinks are plain sections with a tile grid, no bordered panel. */}
          {visibleCategories.some(category => category.slug === 'guarniciones') && <div>
            <h2 className="mb-4 text-xl font-bold">Guarniciones</h2>
            {visibleCategories.filter(category => category.slug === 'guarniciones').map(category => renderCategory(category, false))}
          </div>}
          {visibleCategories.some(category => ['bebidas','jugos'].includes(category.slug)) && <div>
            <h2 className="mb-4 text-xl font-bold">Bebidas y jugos</h2>
            {visibleCategories.filter(category => ['bebidas','jugos'].includes(category.slug)).map(category => renderCategory(category, false))}
          </div>}
          <StoreSauces />
        </div>
      </div>
    </>
  );
}

/** The sauces of a promotion, folded, with their counter. */
export function StoreSauces() {
  const {
    normalizedSearch, sauceProducts, sauceRevealRequest, sauceSummary, cartItems, cartReady, draftRestoring, cartUncertain,
    cartLoading, pendingCartActions, findCatalogProduct, addProduct, decreaseProduct,
  } = useCatalog();
  if (!sauceProducts.length) return null;
  const byProduct = (value: (item: (typeof cartItems)[number]) => number) => Object.fromEntries(cartItems.map((item) => [item.product.baseProductId ?? item.product.id, value(item)]));
  return (
    <div id="menu-sauces" tabIndex={-1} className={orderStyles.catalogAnchor}>
      <CatalogSection title="Salsas" revealRequest={sauceRevealRequest || (normalizedSearch ? 1 : 0)} summary={<SauceCounter summary={sauceSummary} />}>
        <SauceSelector includedQuantities={byProduct((item) => item.includedQuantity ?? 0)} products={sauceProducts} summary={sauceSummary} quantities={byProduct((item) => item.quantity)}
          ready={cartReady && !draftRestoring && !cartUncertain} busy={cartLoading} pendingActions={pendingCartActions}
          onAdd={(product) => { const original = findCatalogProduct(product.id); if (original) void addProduct(original); }} onDecrease={(id) => void decreaseProduct(id)} />
      </CatalogSection>
    </div>
  );
}
