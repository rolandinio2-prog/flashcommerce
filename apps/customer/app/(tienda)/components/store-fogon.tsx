"use client";

import { useSyncExternalStore } from "react";

import { formatMoney } from "../../../lib/money";
import { isCartActionPending } from "./cart-action-queue";
import { useCatalog } from "./catalog-context";
import { storeInitials } from "./customer-order-labels";
import type { Catalog } from "./flash-menu-client";
import type { Product } from "./cart-model";
import { Icon } from "./fp-icons";
import { ProductPhoto, QuantityStepper, cannotIncrease } from "./order-product-card";
import { openProduct, starProduct, waLink } from "./store-desktop";
import { ShareStoreButton } from "./store-extras";
import { noSubscribe, partOfFastPay } from "./store-header";
import StoreInfoBar, { useBranchInfo } from "./store-info-bar";
import f from "./store-fogon.module.css";

/**
 * Fogón (design/modelos/fastpay-modelos.pen: m13DS computer, JzoK0 phone): a store model for restaurants, led by
 * the dish as it cooks and as it is served. Like Tarjetas, it also changes the phone.
 */

const reserve = () => document.querySelector<HTMLButtonElement>("#reserve-tables button")?.click();
const showMenu = () => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelector('[id^="menu-category-"]')?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
};

/** Adds a simple dish here; one with sizes or rice opens the same sheet as its row in the menu. */
function DishAction({ product, className, short = false }: { product: Product; className: string; short?: boolean }) {
  const { cart, cartReady, draftRestoring, cartUncertain, cartLoading, pendingCartActions, addProduct, decreaseProduct, catalog } = useCatalog();
  const ready = cartReady && !draftRestoring && !cartUncertain;
  const rice = catalog.categories.some((c) => c.requiresRice && c.products.some((p) => p.id === product.id));
  const configurable = Boolean(product.hasPresentations) || rice;
  const quantity = cart[product.id]?.quantity ?? 0;
  const adding = isCartActionPending(pendingCartActions, product.id, "add");
  if (configurable) return (
    <button type="button" className={className} disabled={!product.available} aria-haspopup="dialog" aria-label={product.available ? `Elegir ${product.name}` : `No disponible: ${product.name}`} onClick={() => openProduct(product.id)}>
      {product.available ? "Elegir" : "No disponible"}
    </button>
  );
  if (quantity > 0) return (
    <QuantityStepper name={product.name} quantity={quantity} disabled={!ready || cartLoading} increaseDisabled={cannotIncrease(product, quantity)}
      adding={adding} decreasing={isCartActionPending(pendingCartActions, product.id, "decrease")}
      onDecrease={() => void decreaseProduct(product.id)} onIncrease={() => void addProduct(product)} />
  );
  const soldOut = cannotIncrease(product, 0);
  return (
    <button type="button" className={className} disabled={soldOut || !ready || cartLoading || adding} aria-busy={adding} aria-label={`${soldOut ? "No disponible" : "Agregar al pedido"}: ${product.name}`} onClick={() => void addProduct(product)}>
      {soldOut ? "No disponible" : short ? "Agregar" : <>Agregar<span className={f.wide}>&nbsp;al pedido</span></>}
    </button>
  );
}

/** The price a dish shows: the lowest of its sizes when it has them. */
function dishPrice(catalog: Catalog, product: Product) {
  const sizes = catalog.categories.flatMap((c) => c.products).filter((p) => p.presentationParentId === product.id && p.available).map((p) => p.price);
  return sizes.length ? `desde ${formatMoney(Math.min(...sizes), product.currency)}` : formatMoney(product.price, product.currency);
}

/** The dishes the business chose that this branch sells and that have at least one photo. */
function houseDishes(catalog: Catalog) {
  const products = catalog.categories.flatMap((c) => c.products);
  return (catalog.tenant.houseDishes ?? []).flatMap(({ productId, fireImageUrl }) => {
    const product = products.find((p) => p.id === productId);
    return product && (product.imageUrl || fireImageUrl) ? [{ product, fire: fireImageUrl }] : [];
  });
}

export function FogonCover({ atTable, reservations, orderTotal, onOpenOrders, onOpenCart }: {
  atTable: boolean; reservations: boolean; orderTotal: string | null; onOpenOrders: () => void; onOpenCart: () => void;
}) {
  const { catalog } = useCatalog();
  const t = catalog.tenant;
  const showBack = useSyncExternalStore(noSubscribe, partOfFastPay, () => false) && !atTable;
  // Not one of the dishes right below.
  const star = starProduct(catalog, houseDishes(catalog).map((d) => d.product.id))?.product as Product | undefined;
  return (
    <section className={f.cover} aria-labelledby="fogon-title">
      {/* eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API */}
      {t.coverUrl && <img src={t.coverUrl} alt="" className={f.coverPhoto} fetchPriority="high" />}
      <div className={f.inner}>
        <div className={f.bar}>
          {showBack && <a href="/tiendas" className={f.chip} aria-label="Volver a FastPay"><Icon name="arrowLeft" size={18} /><span>FastPay</span></a>}
          <div className={f.brand}>
            {t.logoUrl
              // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
              ? <img src={t.logoUrl} alt="" width={48} height={48} className={f.logo} />
              : <span aria-hidden="true" className={`${f.logo} ${f.initials}`}>{storeInitials(t.name)}</span>}
            {/* Without a cover title, the name is already the title below. */}
            {t.coverTitle && <p className={f.store}>{t.name}</p>}
          </div>
          <nav className={f.nav} aria-label={t.name}>
            <button type="button" onClick={showMenu}>La carta</button>
            {t.story && <a href="#nuestra-historia">Nuestra historia</a>}
            {reservations && <button type="button" onClick={reserve}>Reservar mesa</button>}
          </nav>
          <div className={f.tools}>
            {!atTable && <span className={f.share}><ShareStoreButton compact store={t.name} /></span>}
            <button type="button" className={f.orders} aria-label="Mis pedidos" aria-haspopup="dialog" onClick={onOpenOrders}><Icon name="orders" size={20} /><span>Mis pedidos</span></button>
            {orderTotal && <button type="button" className={f.order} aria-haspopup="dialog" onClick={onOpenCart}><Icon name="bag" size={18} />Mi pedido, {orderTotal}</button>}
          </div>
        </div>
        <div className={f.lead}>
          <h1 id="fogon-title" className={f.title}>{t.coverTitle ?? t.name}</h1>
          {t.welcomeMessage && <p className={f.message}>{t.welcomeMessage}</p>}
          <div className={f.actions}>
            <button type="button" className={f.primary} onClick={showMenu}>Ver la carta</button>
            {reservations && <button type="button" className={f.ghost} onClick={reserve}>Reservar mesa</button>}
          </div>
        </div>
        <StoreInfoBar brief tenant={t.code} branch={catalog.branch.code} />
        {star && (
          <div className={f.quick}>
            <ProductPhoto compact product={star} />
            <div className={f.quickText}>
              <p className={f.quickName}>{star.name}</p>
              <p className={f.price}>{dishPrice(catalog, star)}</p>
            </div>
            <DishAction product={star} className={f.primary} short />
          </div>
        )}
      </div>
    </section>
  );
}

/** «Del fuego a tu plato»: each dish cooking, its name and price, and served. With one photo it is wider,
    and those alternate sides (CCRMK). */
export function FogonDishes() {
  const { catalog, normalizedSearch } = useCatalog();
  const dishes = houseDishes(catalog);
  if (!dishes.length || normalizedSearch) return null;
  const singles = dishes.filter((d) => !d.fire || !d.product.imageUrl).map((d) => d.product.id);
  return (
    <section className={f.dishes} aria-labelledby="fogon-dishes">
      <h2 id="fogon-dishes" className={f.heading}>Del fuego a tu plato</h2>
      {dishes.map(({ product, fire }) => {
        const single = singles.indexOf(product.id);
        return (
          <article key={product.id} className={`${f.dish} ${single < 0 ? "" : f.single} ${single % 2 === 1 ? f.flip : ""}`}>
            {/* eslint-disable @next/next/no-img-element -- tenant media served by the API */}
            {fire && <img src={fire} alt={`${product.name} en el fuego`} loading="lazy" decoding="async" className={f.fire} />}
            {product.imageUrl && <img src={product.imageUrl} alt={product.name} loading="lazy" decoding="async" className={f.served} />}
            {/* eslint-enable @next/next/no-img-element */}
            <div className={f.card}>
              {product.description && <p className={f.desc}>{product.description}</p>}
              <div className={f.dishName}>
                <h3>{product.name}</h3>
                <p className={f.price}>{dishPrice(catalog, product)}</p>
              </div>
              <div className={f.dishAction}><DishAction product={product} className={f.primary} /></div>
            </div>
          </article>
        );
      })}
    </section>
  );
}

/** The story, only when the business wrote it, and what the buyer needs to know: hours, contact and payment. */
export function FogonStory({ catalog, reservations }: { catalog: Catalog; reservations: boolean }) {
  const t = catalog.tenant;
  const info = useBranchInfo(t.code, catalog.branch.code);
  const cash = Boolean(info?.hasDelivery && info.cashOnDelivery);
  return (
    <>
      {t.story && (
        <section id="nuestra-historia" className={f.story} aria-label="Nuestra historia">
          {/* eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API */}
          {t.story.imageUrl && <img src={t.story.imageUrl} alt="" loading="lazy" decoding="async" />}
          <div className={f.storyText}>
            <h2>{t.story.title ?? "Nuestra historia"}</h2>
            {t.story.text && <p>{t.story.text}</p>}
            {reservations && <button type="button" className={f.light} onClick={reserve}>Reservar mesa</button>}
          </div>
        </section>
      )}
      <dl className={f.facts}>
        {t.visibleHours && <div><dt>Horario</dt><dd>{t.visibleHours}</dd></div>}
        {t.whatsapp && <div><dt>WhatsApp</dt><dd><a href={waLink(t.whatsapp)} target="_blank" rel="noopener noreferrer">Escribir por WhatsApp<span className="sr-only"> (se abre en otra pestaña)</span></a></dd></div>}
        {(t.instagram || t.facebook) && <div><dt>Redes</dt><dd>
          {t.instagram && <a href={`https://instagram.com/${t.instagram}`} target="_blank" rel="noopener noreferrer">Instagram<span className="sr-only"> (se abre en otra pestaña)</span></a>}
          {t.facebook && <a href={`https://facebook.com/${t.facebook}`} target="_blank" rel="noopener noreferrer">Facebook<span className="sr-only"> (se abre en otra pestaña)</span></a>}
        </dd></div>}
        {info?.open && <div><dt>Cómo pagas</dt><dd>{cash ? "Con QR o en efectivo al recibir" : "Con QR"}</dd></div>}
      </dl>
    </>
  );
}
