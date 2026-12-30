"use client";

import type { CSSProperties } from "react";

import { isCartActionPending, type PendingCartAction } from "./cart-action-queue";
import { OrderButton, ProductPhoto, QuantityStepper, cannotIncrease, type OrderProduct } from "./order-product-card";
import { formatMoney } from "../../../lib/money";
import { browseLabel, isRestaurant } from "../../../lib/store-wording";
import type { Catalog } from "./flash-menu-client";
import { storeInitials } from "./customer-order-labels";
import s from "./store-page.module.css";

/**
 * Web redesign W1/W1b (design/web/fastpay-web.pen): how the store looks on a computer. Each business
 * chooses it in Administración; phones keep the same store, except with Tarjetas (V7), Fogón and Colección (design/modelos).
 */
export type StoreLayout = "VITRINA" | "MOSTRADOR" | "LIBRETA" | "TARJETAS" | "FOGON" | "COLECCION";

export function storeLayoutOf(value: string | null | undefined): StoreLayout {
  return value === "MOSTRADOR" || value === "LIBRETA" || value === "TARJETAS" || value === "FOGON" || value === "COLECCION" ? value : "VITRINA";
}

const SIDE_SLUGS = ["guarniciones", "bebidas", "jugos", "salsas"];

/** The star product: the first main dish with a photo. */
export function starProduct(catalog: Catalog, except: string[] = []) {
  const products = catalog.categories.filter((c) => !SIDE_SLUGS.includes(c.slug)).flatMap((c) => c.products);
  const star = products.find((p) => !p.presentationParentId && p.imageUrl && p.available && !except.includes(p.id));
  if (!star) return null;
  const prices = catalog.categories.flatMap((c) => c.products).filter((p) => p.presentationParentId === star.id && p.available).map((p) => p.price);
  return { product: star, price: prices.length ? Math.min(...prices) : star.price, from: prices.length > 1 };
}

/** Opens the same product sheet as the menu row of that product. */
export function openProduct(id: string) {
  document.querySelector<HTMLButtonElement>(`[data-product-id="${CSS.escape(id)}"] button`)?.click();
}

/** Vitrina: dark cover with the star product. Mostrador: full-width photo with the store name. Only on a computer. */
/** P3: the published brand color replaces FastPay red for actions; it always reads well on white (4.5:1). */
export function brandStyle(color: string | null | undefined): CSSProperties | undefined {
  if (!color || !/^#[0-9A-Fa-f]{6}$/.test(color)) return undefined;
  return {
    "--primario": color,
    "--primario-hover": `color-mix(in srgb, ${color} 85%, black)`,
    "--primario-pressed": `color-mix(in srgb, ${color} 72%, black)`,
    "--primario-suave": `color-mix(in srgb, ${color} 10%, white)`,
    "--primario-texto": `color-mix(in srgb, ${color} 85%, black)`,
  } as CSSProperties;
}

export const waLink = (n: string) => `https://wa.me/${n.replace(/\D/g, "")}`;

/** P3: welcome message, visible hours and contact links the business published. */
export function StoreContact({ catalog, layout }: { catalog: Catalog; layout: StoreLayout }) {
  const t = catalog.tenant;
  const links = [
    t.whatsapp && { href: waLink(t.whatsapp), label: "WhatsApp", detail: t.whatsapp },
    t.instagram && { href: `https://instagram.com/${t.instagram}`, label: "Instagram", detail: `@${t.instagram}` },
    t.facebook && { href: `https://facebook.com/${t.facebook}`, label: "Facebook", detail: t.facebook },
  ].filter(Boolean) as { href: string; label: string; detail: string }[];
  if (!t.welcomeMessage && !t.visibleHours && !links.length) return null;
  return (
    <section className={`${s.storeContact} ${layout === "VITRINA" && t.coverUrl ? s.contactInCover : ""}`} aria-label={`Sobre ${t.name}`}>
      {t.welcomeMessage && <p className={s.contactMessage}>{t.welcomeMessage}</p>}
      {(t.visibleHours || links.length > 0) && (
        <div className={s.contactRow}>
          {t.visibleHours && <p className={s.contactHours}>{t.visibleHours}</p>}
          {links.length > 0 && (
            <span className={s.contactLinks}>
              {links.map((l) => (
                <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" className={s.contactLink} aria-label={`${l.label}: ${l.detail} (se abre en otra pestaña)`}>{l.label}</a>
              ))}
            </span>
          )}
        </div>
      )}
    </section>
  );
}

export function StoreCover({ layout, catalog }: { layout: StoreLayout; catalog: Catalog }) {
  const star = starProduct(catalog);
  const cover = catalog.tenant.coverUrl;
  // Mostrador always has its cover (the header hides the logo and name there); without photos it is plain $tinta.
  if (layout === "MOSTRADOR") return (
    <section className={s.coverMostrador} aria-label={catalog.tenant.name}>
      {/* eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API */}
      {(cover || star) && <img src={cover ?? star?.product.imageUrl ?? ""} alt="" className={s.coverPhoto} fetchPriority="high" />}
      <div className={s.coverShade}>
        {catalog.tenant.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
          <img src={catalog.tenant.logoUrl} alt="" width={64} height={64} className={s.coverLogo} />
        ) : <span aria-hidden="true" className={`${s.coverLogo} ${s.coverInitials}`}>{storeInitials(catalog.tenant.name)}</span>}
        <div>
          <p className={s.coverStore}>{catalog.tenant.name}</p>
          <p className={s.coverBranch}>{catalog.branch.name}</p>
        </div>
      </div>
    </section>
  );
  if (layout === "LIBRETA" || layout === "TARJETAS" || layout === "FOGON" || layout === "COLECCION") return null;
  // P3: with a cover photo, Vitrina opens with the business itself instead of the star product.
  if (cover) return (
    <section className={s.coverVitrina} aria-labelledby="store-cover-title">
      <div className={s.coverText}>
        <h2 id="store-cover-title" className={s.coverTitle}>{catalog.tenant.name}</h2>
        {catalog.tenant.welcomeMessage && <p className={s.coverDesc}>{catalog.tenant.welcomeMessage}</p>}
        {catalog.tenant.visibleHours && <p className={s.coverDesc} style={{ fontSize: 15 }}>{catalog.tenant.visibleHours}</p>}
        <div className={s.coverAction}>
          <button type="button" className={s.coverButton} onClick={() => document.querySelector('[id^="menu-category-"]')?.scrollIntoView({ behavior: "smooth", block: "start" })}>{browseLabel(catalog.tenant.businessCategory)}</button>
        </div>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API */}
      <img src={cover} alt="" className={s.coverStar} fetchPriority="high" />
    </section>
  );
  if (!star) return null;
  const { product } = star;
  const price = `${star.from ? "desde " : ""}${formatMoney(star.price, product.currency)}`;
  return (
    <section className={s.coverVitrina} aria-labelledby="store-cover-title">
      <div className={s.coverText}>
        <h2 id="store-cover-title" className={s.coverTitle}>{product.name}</h2>
        {product.description && <p className={s.coverDesc}>{product.description}</p>}
        <div className={s.coverAction}>
          <p className={s.coverPrice}>{price}</p>
          <button type="button" className={s.coverButton} disabled={!product.available} onClick={() => openProduct(product.id)}>Agregar al pedido</button>
        </div>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API */}
      <img src={product.imageUrl ?? ""} alt="" className={s.coverStar} fetchPriority="high" />
    </section>
  );
}

type Line = { product: OrderProduct; quantity: number; lineTotal?: number; includedQuantity?: number };

/** Mostrador and Libreta: the order stays visible next to the menu. Only on a computer. */
export function DesktopOrder({ items, total, currency, ready, busy, pendingActions, onAdd, onDecrease, onRemove, onContinue, businessCategory }: {
  items: Line[]; total: number; currency: string; ready: boolean; busy: boolean; pendingActions: readonly PendingCartAction[]; businessCategory?: string | null;
  onAdd: (product: OrderProduct) => void; onDecrease: (id: string) => void; onRemove: (id: string) => void; onContinue: () => void;
}) {
  return (
    <aside className={s.desktopOrder} aria-labelledby="desktop-order-title">
      <h2 id="desktop-order-title" className={s.orderTitle}>Tu pedido</h2>
      {items.length === 0 ? <p className={s.orderEmpty}>{isRestaurant(businessCategory) ? "Elige tus favoritos del menú para agregarlos." : "Elige productos para agregarlos."}</p> : <>
        <p className={s.orderHint}>Revisa tu pedido antes de pagar.</p>
        <ul className={s.orderLines} aria-busy={busy}>
          {items.map(({ product, quantity, lineTotal, includedQuantity = 0 }) => (
            <li key={product.id} className={s.orderLine}>
              <ProductPhoto compact product={product} />
              <div className={s.orderLineText}>
                <p className={s.orderName}>{product.name}</p>
                <p className={s.orderDetail}>{includedQuantity > 0 ? "Incluida sin costo" : product.riceChoice ? (product.riceChoice === "WHITE" ? "Con arroz blanco" : "Con arroz chaufa") : `${formatMoney(product.price, product.currency)} por unidad`}</p>
                <div className={s.orderControls}>
                  <QuantityStepper name={product.name} quantity={quantity} disabled={!ready} increaseDisabled={cannotIncrease(product, quantity)}
                    adding={isCartActionPending(pendingActions, product.id, "add")} decreasing={isCartActionPending(pendingActions, product.id, "decrease")}
                    onDecrease={() => (quantity === 1 ? onRemove(product.id) : onDecrease(product.id))} onIncrease={() => onAdd(product)} />
                </div>
              </div>
              <p className={s.orderPrice}>{formatMoney(lineTotal ?? product.price * quantity, product.currency)}</p>
            </li>
          ))}
        </ul>
      </>}
      <div className={s.orderFooter}>
        <div className={s.orderTotal}><span>Productos</span><strong>{formatMoney(total, currency)}</strong></div>
        <p className={s.orderNote}>El envío se calcula con tu dirección.</p>
        <OrderButton disabled={items.length === 0 || !ready} onClick={() => { if (!busy && ready) onContinue(); }}>Continuar</OrderButton>
      </div>
    </aside>
  );
}
