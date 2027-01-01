"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type RefObject } from "react";

import { formatMoney } from "../../../lib/money";
import { isCartActionPending } from "./cart-action-queue";
import { cartLineKey, type Product } from "./cart-model";
import { useCatalog } from "./catalog-context";
import { CategoryBar } from "./category-bar";
import { storeInitials } from "./customer-order-labels";
import type { Catalog } from "./flash-menu-client";
import { Icon } from "./fp-icons";
import { GarmentPicker, isGarment, type Picked, type SizeWord } from "./garment-picker";
import { OrderProductCard, cannotIncrease } from "./order-product-card";
import { ProductSheet } from "./product-row";
import { StoreSauces } from "./store-catalog";
import { waLink } from "./store-desktop";
import { ShareStoreButton } from "./store-extras";
import { noSubscribe, partOfFastPay } from "./store-header";
import StoreInfoBar, { useBranchInfo } from "./store-info-bar";
import c from "./store-coleccion.module.css";

/**
 * Colección (design/modelos/fastpay-modelos.pen: hzMku computer, bIwE5 phone, cgOq4 and n3WI5Z the card): a store
 * model for any category. A product's colour and size are chosen on its card, without opening another screen.
 */

/** Its words come from the server (`collectionWords`): the store never asks which category it is. */
export type Collection = {
  size: SizeWord;
  picksTitle: string;
  picksHelp: string;
  picks: string[];
  entriesTitle: string;
  entries: { categoryId: string; imageUrl: string | null; phrase: string | null }[];
  catalogTitle: string;
  browse: string;
  more: string;
  quickAdd: boolean;
  piece: { title: string; text: string | null; imageUrl: string | null } | null;
};
const PLAIN: Collection = {
  size: "Tamaño", picksTitle: "Recién llegado", picksHelp: "Elige aquí mismo.", picks: [], entriesTitle: "Compra por categoría", entries: [],
  catalogTitle: "Todos los productos", browse: "Ver los productos", more: "Ver más productos", quickAdd: false, piece: null,
};
const collectionOf = (catalog: Catalog) => catalog.tenant.collection ?? PLAIN;

const PICKS_ID = "coleccion-elegidos";
const CATALOG_ID = "order-catalog";
/** The catalog opens with two rows on a computer. */
const PAGE = 8;

export function goTo(id: string) {
  const target = document.getElementById(id);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  target?.focus({ preventScroll: true });
}

/** «Vestidos» is «vestidos» inside a sentence; a name such as «LG» keeps its capitals. */
const inSentence = (name: string) => (/^\p{Lu}\p{Ll}/u.test(name) ? name[0].toLocaleLowerCase("es") + name.slice(1) : name);

/** The product's sizes and colours in this branch, with what the API last said is left of each. */
export function useProduct(product: Product) {
  const { catalog, cart, stockLimits } = useCatalog();
  const limited = (p: Product): Product => {
    const limit = stockLimits[p.id];
    return limit === undefined ? p : { ...p, availableQuantity: Math.min(limit, p.availableQuantity ?? Infinity) };
  };
  const children = catalog.categories.flatMap((g) => g.products).filter((p) => p.presentationParentId === product.id)
    .sort((a, b) => (a.presentationSortOrder ?? 0) - (b.presentationSortOrder ?? 0)).map(limited);
  const rice = catalog.categories.some((g) => g.requiresRice && g.products.some((p) => p.id === product.id));
  // A line with rice has its own key: the quantity of a product adds all of them.
  const quantity = (id: string) => Object.values(cart).reduce((sum, line) => sum + ((line.product.baseProductId ?? line.product.id) === id ? line.quantity : 0), 0);
  const garment = !rice && isGarment(children.map((p) => ({ product: p })));
  const own = limited(product);
  const sellable = children.length ? children : [own];
  const available = sellable.filter((p) => !cannotIncrease(p, 0));
  const prices = (available.length ? available : sellable).map((p) => p.price);
  const lowest = Math.min(...prices);
  return {
    own, children, rice, garment, quantity,
    /** Needs its sheet: rice, or sizes that are not colour and size. */
    configurable: !garment && (rice || children.length > 0 || Boolean(product.hasPresentations)),
    soldOut: !product.available || !available.length,
    inOrder: quantity(product.id) + children.reduce((sum, p) => sum + quantity(p.id), 0),
    price: `${lowest === Math.max(...prices) ? "" : "desde "}${formatMoney(lowest, product.currency)}`,
  };
}

/** Shared with Escaparate (store-escaparate.tsx), like `goTo`, `useProduct`, `Sheet` and `ColeccionFacts`. */
export function Photo({ src, alt }: { src: string | null | undefined; alt: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const img = useRef<HTMLImageElement>(null);
  // One that failed before React was ready gave no onError: asking again does (the same as in category-bar.tsx).
  useEffect(() => {
    const el = img.current;
    if (src && el?.complete && !el.naturalWidth) el.src = src;
  }, [src]);
  if (!src || src === failed) return <span className={c.noPhoto}><Icon name="image" size={32} /><span className="sr-only">Sin foto</span></span>;
  // eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API
  return <img ref={img} src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(src)} />;
}

export function ColeccionCover({ atTable, orderTotal, onOpenOrders, onOpenCart }: { atTable: boolean; orderTotal: string | null; onOpenOrders: () => void; onOpenCart: () => void }) {
  const { catalog } = useCatalog();
  const t = catalog.tenant;
  const words = collectionOf(catalog);
  const showBack = useSyncExternalStore(noSubscribe, partOfFastPay, () => false) && !atTable;
  const picks = chosenProducts(catalog);
  return (
    <>
      <div className={c.bar}>
        <div className={c.links}>
          {showBack && <a href="/tiendas" className={c.chip} aria-label="Volver a FastPay"><Icon name="arrowLeft" size={18} />FastPay</a>}
          <nav aria-label={t.name} className={c.nav}>
            {picks.length > 0 && <button type="button" onClick={() => goTo(PICKS_ID)}>{words.picksTitle}</button>}
            <button type="button" onClick={() => goTo(CATALOG_ID)}>{words.catalogTitle}</button>
          </nav>
        </div>
        <div className={c.brand}>
          {t.logoUrl
            // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
            ? <img src={t.logoUrl} alt="" width={44} height={44} className={c.logo} />
            : <span aria-hidden="true" className={`${c.logo} ${c.initials}`}>{storeInitials(t.name)}</span>}
          <p>{t.name}</p>
        </div>
        <div className={c.tools}>
          {!atTable && <span className={c.share}><ShareStoreButton compact store={t.name} /></span>}
          <button type="button" className={c.orders} aria-label="Mis pedidos" aria-haspopup="dialog" onClick={onOpenOrders}><Icon name="orders" size={20} /><span>Mis pedidos</span></button>
          {orderTotal && <button type="button" className={c.order} aria-haspopup="dialog" onClick={onOpenCart}>Mi pedido, {orderTotal}</button>}
        </div>
      </div>
      <section className={`${c.cover} ${t.coverUrl ? "" : c.plain}`} aria-labelledby="coleccion-title">
        {/* eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API */}
        {t.coverUrl && <img src={t.coverUrl} alt="" fetchPriority="high" />}
        <div className={c.lead}>
          <h1 id="coleccion-title">{t.coverTitle ?? t.name}</h1>
          {t.welcomeMessage && <p>{t.welcomeMessage}</p>}
          <button type="button" className={c.white} onClick={() => goTo(CATALOG_ID)}>{words.browse}</button>
        </div>
      </section>
      <div className={c.facts}><StoreInfoBar brief tenant={t.code} branch={catalog.branch.code} /></div>
    </>
  );
}

/** The products the business chose that this branch sells, in its order. */
function chosenProducts(catalog: Catalog) {
  const all = catalog.categories.flatMap((g) => g.products);
  return collectionOf(catalog).picks.flatMap((id) => all.find((p) => p.id === id && !p.presentationParentId && !p.garnishParentId) ?? []);
}

/** The photo the business chose for a category or, without one, its first product's. */
const categoryPhoto = (catalog: Catalog, id: string) =>
  collectionOf(catalog).entries.find((e) => e.categoryId === id)?.imageUrl ?? catalog.categories.find((g) => g.id === id)?.products.find((p) => p.imageUrl)?.imageUrl ?? null;

/** The order of the design: products to choose, categories with a photo and the highlighted piece. */
export function ColeccionSections() {
  const { catalog, visibleCategories, setCategoryFilter } = useCatalog();
  const t = catalog.tenant;
  const words = collectionOf(catalog);
  const picks = chosenProducts(catalog);
  const entries = words.entries.flatMap((entry) => {
    const category = visibleCategories.find((g) => g.id === entry.categoryId && !g.saucePromotion);
    return category ? [{ ...entry, name: category.name, photo: categoryPhoto(catalog, category.id) }] : [];
  });
  return (
    <>
      {picks.length > 0 && (
        <section id={PICKS_ID} tabIndex={-1} className={c.section} aria-labelledby="coleccion-picks">
          <div>
            <h2 id="coleccion-picks">{words.picksTitle}</h2>
            <p className={c.help}>{words.picksHelp}</p>
          </div>
          <ul className={c.picks}>{picks.map((p) => <li key={p.id}><PickCard product={p} word={words.size} /></li>)}</ul>
        </section>
      )}
      {entries.length > 0 && (
        <section className={c.section} aria-labelledby="coleccion-entries">
          <h2 id="coleccion-entries">{words.entriesTitle}</h2>
          <ul className={c.entries}>
            {entries.map((e) => (
              <li key={e.categoryId} className={c.entry}>
                {/* eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API */}
                {e.photo && <img src={e.photo} alt="" loading="lazy" decoding="async" />}
                <div className={c.entryText}>
                  <h3>{e.name}</h3>
                  {e.phrase && <p>{e.phrase}</p>}
                  <button type="button" className={c.white} onClick={() => { setCategoryFilter(e.categoryId); goTo(CATALOG_ID); }}>Ver {inSentence(e.name)}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {words.piece && (
        <section className={c.section} aria-labelledby="coleccion-piece">
          <div className={c.piece}>
            <div className={c.pieceText}>
              <h2 id="coleccion-piece">{words.piece.title}</h2>
              {words.piece.text && <p>{words.piece.text}</p>}
              {t.whatsapp && <a href={waLink(t.whatsapp)} target="_blank" rel="noopener noreferrer" className={c.primary}>Escribir por WhatsApp<span className="sr-only"> (se abre en otra pestaña)</span></a>}
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API */}
            <img src={words.piece.imageUrl ?? ""} alt="" loading="lazy" decoding="async" />
          </div>
        </section>
      )}
    </>
  );
}

/** What is chosen on a card, shared with its sheet: coming back, the size picked there is on the card. */
const NOTHING: Picked = { color: null, size: null };

function PickCard({ product, word }: { product: Product; word: SizeWord }) {
  const { cartReady, draftRestoring, cartUncertain, cartLoading, pendingCartActions, addProduct, decreaseProduct, addFailure, retryAdd, findCatalogProduct } = useCatalog();
  const { own, children, garment, configurable, quantity, price, soldOut, inOrder } = useProduct(product);
  const [picked, setPicked] = useState<Picked>(NOTHING);
  const [sheet, setSheet] = useState(false);
  const group = useId();
  const sizesBox = useRef<HTMLFieldSetElement>(null);
  const action = useRef<HTMLDivElement>(null);
  const nameButton = useRef<HTMLButtonElement>(null);

  const free = (p: Product) => !cannotIncrease(p, 0);
  const colors = [...new Map(children.filter((p) => p.variantColor).map((p) => [p.variantColor!, p.variantColorHex ?? null])).entries()]
    .map(([name, hex]) => ({ name, hex, out: !children.some((p) => p.variantColor === name && free(p)) }));
  const color = garment ? picked.color ?? colors.find((k) => !k.out)?.name ?? colors[0]?.name ?? null : null;
  const sizes = garment ? [...new Set(children.map((p) => p.variantSize!))].map((name) => {
    const variant = children.find((p) => (p.variantColor ?? null) === color && p.variantSize === name);
    return { name, variant, out: !variant || !free(variant) };
  }) : [];
  // With only one size there is nothing to choose.
  const size = picked.size ?? (sizes.length === 1 && !sizes[0].out ? sizes[0].name : null);
  const variant = sizes.find((s) => s.name === size && !(s.out && !quantity(s.variant?.id ?? "")))?.variant;
  const chosen = garment ? variant : configurable ? undefined : own;
  const units = chosen ? quantity(chosen.id) : 0;
  const noneLeft = garment ? sizes.every((s) => s.out) : soldOut;

  const failure = addFailure && (addFailure.id === product.id || children.some((p) => p.id === addFailure.id)) ? addFailure : null;
  const failedSize = failure && children.find((p) => p.id === failure.id)?.variantSize;
  const she = word === "Talla";
  const lower = word.toLocaleLowerCase("es");
  const ready = cartReady && !draftRestoring && !cartUncertain && !cartLoading;
  const adding = chosen ? isCartActionPending(pendingCartActions, cartLineKey(chosen.id), "add") : false;
  const taking = chosen ? isCartActionPending(pendingCartActions, cartLineKey(chosen.id), "decrease") : false;
  const full = Boolean(chosen && units > 0 && cannotIncrease(chosen, units));

  // The other sizes of this product already in the order.
  const others = children.filter((p) => p.id !== chosen?.id && quantity(p.id) > 0);
  const otherUnits = others.reduce((sum, p) => sum + quantity(p.id), 0);
  const otherText = !others.length ? "" : others.length > 1 ? `Tienes ${otherUnits} en ${she ? "otras tallas" : "otros tamaños"}`
    : `Tienes ${otherUnits} en ${lower} ${others[0].variantSize}${others[0].variantColor && others[0].variantColor !== color ? `, ${others[0].variantColor.toLocaleLowerCase("es")}` : ""}`;
  const fullText = full ? (units === 1 ? "Ya tienes la única que queda" : `Ya tienes las ${units} que quedan`) : "";
  const sizeLine = [noneLeft && !units ? `${word}: ${she ? "ninguna" : "ninguno"} disponible` : `${word}${size ? `: ${size}` : ""}`, fullText || otherText].filter(Boolean).join(". ");
  const outColors = colors.filter((k) => k.out && k.name !== color).map((k) => k.name);

  // Three sizes and «Más» when they do not fit; the chosen one is always among them.
  const shownSizes = sizes.length <= 4 ? sizes : (() => {
    const first = sizes.slice(0, 3);
    const mine = sizes.find((s) => s.name === size);
    return mine && !first.includes(mine) ? [...first.slice(0, 2), mine] : first;
  })();
  const photo = (color && product.photos?.find((p) => p.color === color)?.url) || product.imageUrl;

  // «Agregar» turns into the quantity and back: the focus stays in the same place.
  const mode = units > 0 ? "units" : "add";
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    const buttons = action.current?.querySelectorAll("button");
    if (document.activeElement === document.body) buttons?.[buttons.length - 1]?.focus();
  }, [mode]);
  const add = () => { if (!chosen || !ready || adding) return; pressed.current = true; const original = findCatalogProduct(chosen.id); if (original) addProduct(original); };
  const take = () => { if (!chosen || !ready || taking) return; pressed.current = units === 1; decreaseProduct(chosen.id); };

  const button = () => {
    if (chosen && units > 0) return (
      <div className={c.units} role="group" aria-label={`Cantidad de ${product.name}`}>
        <button type="button" aria-disabled={!ready || taking} aria-busy={taking} aria-label={units === 1 ? `Quitar ${product.name} de tu pedido` : `Quitar una unidad de ${product.name}`} onClick={take}><Icon name={units === 1 ? "trash" : "minus"} size={20} /></button>
        <output aria-live="polite">{units} en tu pedido</output>
        <button type="button" aria-disabled={!ready || adding || full} aria-busy={adding} aria-label={`Agregar una unidad de ${product.name}`} onClick={() => { if (!full) add(); }}><Icon name="plus" size={20} /></button>
      </div>
    );
    if (noneLeft) return <button type="button" className={c.off} disabled>Agotado</button>;
    if (configurable) return <button type="button" className={c.primary} aria-haspopup="dialog" aria-label={`Elegir ${product.name}`} onClick={() => setSheet(true)}>{inOrder ? `Elegir, ${inOrder} en tu pedido` : "Elegir"}</button>;
    if (!chosen) return (
      <button type="button" className={c.outline} aria-label={`Elige tu ${lower} de ${product.name}`} onClick={() => sizesBox.current?.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus()}>Elige tu {lower}</button>
    );
    if (failure && !failure.soldOut) return <button type="button" className={c.primary} aria-disabled={cartLoading} aria-label={`Reintentar: ${product.name}`} onClick={() => { const original = findCatalogProduct(chosen.id); if (original && !cartLoading) { pressed.current = true; retryAdd(original); } }}>{cartLoading ? "Revisando…" : "Reintentar"}</button>;
    return (
      <button type="button" className={c.primary} aria-disabled={!ready || adding} aria-busy={adding} aria-label={adding ? undefined : `Agregar al pedido: ${product.name}${size ? `, ${lower} ${size}` : ""}`} onClick={add}>
        {adding ? <><span className={c.spinner} aria-hidden="true" />Agregando…</> : "Agregar"}
      </button>
    );
  };

  return (
    <article className={c.card}>
      {/* The photo is a bigger target for the name, which is the control for the keyboard and screen readers. */}
      <div className={c.photo} onClick={() => setSheet(true)}><Photo src={photo} alt={color ? `${product.name}, ${color.toLocaleLowerCase("es")}` : product.name} /></div>
      <div className={c.data}>
        <div>
          <h3><button ref={nameButton} type="button" aria-haspopup="dialog" onClick={() => setSheet(true)}>{product.name}</button></h3>
          <p className={c.price} aria-live="polite">{chosen ? formatMoney(chosen.price, chosen.currency) : price}</p>
        </div>
        {!garment && product.description && <p className={c.desc}>{product.description}</p>}
        {colors.length > 0 && (
          <fieldset className={c.group} disabled={adding}>
            <legend>Color: {color}{outColors.length ? `. ${outColors.join(", ")}, agotado${outColors.length > 1 ? "s" : ""}` : ""}</legend>
            <div className={c.swatches}>
              {colors.map((k) => (
                <label key={k.name} title={k.name} data-out={k.out || undefined}>
                  <input type="radio" name={`${group}-color`} value={k.name} checked={k.name === color} aria-label={k.out ? `${k.name}, agotado` : k.name}
                    onChange={() => setPicked({ color: k.name, size: size && children.some((p) => p.variantColor === k.name && p.variantSize === size && free(p)) ? size : null })} />
                  <span style={{ background: k.hex ?? "var(--linea)" }} aria-hidden="true" />
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {garment && (
          <fieldset ref={sizesBox} className={c.group} disabled={adding}>
            <legend aria-live="polite">{sizeLine}</legend>
            <div className={c.sizes}>
              {shownSizes.map((s) => (
                <label key={s.name} data-out={s.out || undefined}>
                  <input type="radio" name={`${group}-size`} value={s.name} checked={s.name === size} disabled={s.out && !(s.variant && quantity(s.variant.id))}
                    aria-label={s.out ? `${s.name}, agotad${she ? "a" : "o"}` : s.name} onChange={() => setPicked({ color, size: s.name })} />
                  <span aria-hidden="true">{s.name}</span>
                </label>
              ))}
              {shownSizes.length < sizes.length && <button type="button" aria-haspopup="dialog" aria-label={`Más ${she ? "tallas" : "tamaños"} de ${product.name}`} onClick={() => setSheet(true)}>Más</button>}
            </div>
          </fieldset>
        )}
        <div ref={action} className={c.action}>
          {failure && <p role="alert" className={c.error}>
            {!failure.soldOut ? "No pudimos agregarlo. Revisa tu conexión y vuelve a intentarlo."
              : failedSize ? `Se agotó ${she ? "la talla" : "el tamaño"} ${failedSize}. Elige ${she ? "otra" : "otro"}.` : "Se agotó. Ya no quedan más unidades."}
          </p>}
          {!garment && fullText && <p className={c.note}>{fullText}</p>}
          {button()}
        </div>
      </div>
      {sheet && <Sheet product={product} initial={{ color, size: chosen ? size : null }} onChoose={setPicked} returnTo={nameButton} onClose={() => setSheet(false)} />}
    </article>
  );
}

/** The product's own sheet, the same as in the other models, with what was already picked on the card. */
export function Sheet({ product, initial, onChoose, returnTo, onClose }: { product: Product; initial?: Picked; onChoose?: (picked: Picked) => void; returnTo?: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const { catalog, cart, cartReady, draftRestoring, cartUncertain, cartLoading, pendingCartActions, findCatalogProduct, addProduct, decreaseProduct } = useCatalog();
  const { own, children, rice, configurable, quantity } = useProduct(product);
  const category = catalog.categories.find((g) => g.products.some((p) => p.id === product.id));
  const ready = cartReady && !draftRestoring && !cartUncertain;
  const units = quantity(product.id);
  const options = children.map((p) => ({ product: p, label: p.presentationLabel ?? p.name, quantity: cart[p.id]?.quantity ?? 0 }));
  const totals = Object.fromEntries([own, ...children].map((p) => [p.id, quantity(p.id)]));
  return (
    <ProductSheet title={product.name} onClose={onClose} shareId={product.id} returnTo={returnTo}>
      {configurable
        ? <OrderProductCard product={own} quantity={units} ready={ready} busy={cartLoading} pendingActions={pendingCartActions} presentations={options} requiresRice={rice} preselect={!rice}
            riceQuantities={Object.fromEntries(Object.entries(cart).map(([key, line]) => [key, line.quantity]))} totalQuantities={totals}
            onAdd={() => { addProduct(product); onClose(); }} onDecrease={() => decreaseProduct(product.id)}
            onAddPresentation={(id, choice) => { const original = findCatalogProduct(id); if (original) addProduct(original, choice); onClose(); }}
            onDecreasePresentation={(id, choice) => decreaseProduct(cartLineKey(id, choice))} />
        : <GarmentPicker product={own} options={options} ready={ready} busy={cartLoading} totalQuantities={totals} sizeGuide={category?.sizeGuide}
            store={{ tenant: catalog.tenant.code, branch: catalog.branch.code, name: catalog.tenant.name }} sizeWord={catalog.tenant.showcase?.size ?? collectionOf(catalog).size} initial={initial} onChoose={onChoose}
            onAdd={(id) => { const original = findCatalogProduct(id); if (original) addProduct(original); onClose(); }} />}
    </ProductSheet>
  );
}

/** Opened from the catalog, the buyer's chat or a link to a product. */
export function ColeccionSheet() {
  const { openedProduct, setOpenedProduct, findCatalogProduct } = useCatalog();
  const found = openedProduct ? findCatalogProduct(openedProduct) : undefined;
  const product = found?.presentationParentId ? findCatalogProduct(found.presentationParentId) : found;
  return product ? <Sheet key={product.id} product={product} onClose={() => setOpenedProduct(null)} /> : null;
}

export function ColeccionCatalog() {
  const { catalog, visibleCategories, normalizedSearch, categoryFilter, setCategoryFilter } = useCatalog();
  const words = collectionOf(catalog);
  const groups = visibleCategories.filter((g) => !g.saucePromotion);
  const picked = groups.find((g) => g.id === categoryFilter);
  // Another category starts again with its first products (state adjusted while rendering, React's documented pattern).
  const [shown, setShown] = useState({ filter: categoryFilter, count: PAGE });
  if (shown.filter !== categoryFilter) setShown({ filter: categoryFilter, count: PAGE });
  const products = picked ? picked.products : groups.flatMap((g) => g.products);
  const visible = products.slice(0, shown.count);
  const list = useRef<HTMLUListElement>(null);
  const more = () => {
    const next = shown.count;
    setShown({ filter: categoryFilter, count: next + PAGE });
    // The first new product takes the focus: the button moves away, or goes.
    window.setTimeout(() => list.current?.querySelectorAll<HTMLButtonElement>("h3 button")[next]?.focus({ preventScroll: true }), 0);
  };
  return (
    <>
      <section id={CATALOG_ID} tabIndex={-1} className={c.section} aria-labelledby="coleccion-catalog">
        <div className={c.catalogHead}>
          <h2 id="coleccion-catalog">{words.catalogTitle}</h2>
          {groups.length > 1 && (
            <CategoryBar items={[{ id: null, name: "Todo" }, ...groups.map((g) => ({ id: g.id, name: g.name, photo: categoryPhoto(catalog, g.id) }))]}
              value={picked?.id ?? null} onChange={setCategoryFilter} />
          )}
        </div>
        {products.length === 0
          ? <p className={c.help} role="status">{normalizedSearch ? "No encontramos productos con esa búsqueda." : "Los productos estarán disponibles pronto."}</p>
          : <ul ref={list} className={c.grid}>{visible.map((p) => <li key={p.id}><CatalogItem product={p} quickAdd={words.quickAdd} /></li>)}</ul>}
        {visible.length < products.length && <button type="button" className={c.more} onClick={more}>{words.more}</button>}
      </section>
      <div className={c.sauces}><StoreSauces /></div>
      <ColeccionFacts />
    </>
  );
}

function CatalogItem({ product, quickAdd }: { product: Product; quickAdd: boolean }) {
  const { cartReady, draftRestoring, cartUncertain, cartLoading, pendingCartActions, addProduct, setOpenedProduct } = useCatalog();
  const { own, children, garment, configurable, soldOut, inOrder, price } = useProduct(product);
  const colors = new Set(children.map((p) => p.variantColor).filter(Boolean)).size;
  const nameButton = useRef<HTMLButtonElement>(null);
  // The focus goes to the name first, so closing the sheet comes back to it also from the photo.
  const open = () => { nameButton.current?.focus({ preventScroll: true }); setOpenedProduct(product.id); };
  const simple = !garment && !configurable;
  const adding = isCartActionPending(pendingCartActions, product.id, "add");
  const blocked = !cartReady || draftRestoring || cartUncertain || cartLoading || adding || (simple && cannotIncrease(own, inOrder));
  return (
    <article className={c.item} data-product-id={product.id} data-out={soldOut || undefined}>
      <div className={c.photo} onClick={open}>
        <Photo src={product.imageUrl} alt={product.name} />
      </div>
      <div>
        <h3><button ref={nameButton} type="button" aria-haspopup="dialog" onClick={open}>{product.name}</button></h3>
        <p className={c.price}>{price}</p>
        {inOrder > 0 ? <p className={c.inOrder}>{inOrder} en tu pedido</p>
          : soldOut ? <p className={c.note}>Agotado</p>
          : colors > 0 && <p className={c.note}>{colors} {colors === 1 ? "color" : "colores"}</p>}
      </div>
      {quickAdd && !soldOut && (
        <button type="button" className={c.plus} aria-busy={adding} aria-disabled={simple && blocked} aria-haspopup={simple ? undefined : "dialog"} aria-label={simple ? `Agregar ${product.name} al pedido` : `Elegir ${product.name}`}
          onClick={() => { if (!simple) open(); else if (!blocked) addProduct(product); }}><Icon name="plus" size={20} /></button>
      )}
    </article>
  );
}

/** What the buyer needs to know at the end: hours, contact, payment and delivery. */
export function ColeccionFacts() {
  const { catalog } = useCatalog();
  const t = catalog.tenant;
  const info = useBranchInfo(t.code, catalog.branch.code);
  const fee = info?.hasDelivery ? info.delivery?.feeFrom : null;
  const newTab = <span className="sr-only"> (se abre en otra pestaña)</span>;
  return (
    <div className={c.foot}>
      {t.visibleHours && <div><h2>Horario</h2><p>{t.visibleHours}</p></div>}
      {t.whatsapp && <a href={waLink(t.whatsapp)} target="_blank" rel="noopener noreferrer" className={c.whatsapp}><Icon name="chat" size={20} />Escribir por WhatsApp{newTab}</a>}
      {(t.instagram || t.facebook) && <div><h2>Redes</h2><p>
        {t.instagram && <a href={`https://instagram.com/${t.instagram}`} target="_blank" rel="noopener noreferrer">Instagram{newTab}</a>}
        {t.facebook && <a href={`https://facebook.com/${t.facebook}`} target="_blank" rel="noopener noreferrer">Facebook{newTab}</a>}
      </p></div>}
      {info?.open && <div><h2>Cómo pagas</h2><p>{info.hasDelivery && info.cashOnDelivery ? "Con QR o en efectivo al recibir" : "Con QR"}</p></div>}
      {typeof fee === "number" && <div><h2>Envíos</h2><p>{fee === 0 ? "Envío gratis" : `Envío desde ${formatMoney(fee, "BOB")}`}</p></div>}
    </div>
  );
}
