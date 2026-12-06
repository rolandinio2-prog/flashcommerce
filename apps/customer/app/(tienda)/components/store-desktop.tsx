"use client";

import { isCartActionPending, type PendingCartAction } from "./cart-action-queue";
import { OrderButton, ProductPhoto, QuantityStepper, cannotIncrease, type OrderProduct } from "./order-product-card";
import { formatMoney } from "../../../lib/money";
import type { Catalog } from "./flash-menu-client";
import { storeInitials } from "./customer-order-labels";
import s from "./store-page.module.css";

/**
 * Web redesign W1/W1b (design/web/fastpay-web.pen): how the store looks on a computer. Each business
 * chooses it in Administración; phones keep the same store whatever the choice.
 */
export type StoreLayout = "VITRINA" | "MOSTRADOR" | "LIBRETA";

export function storeLayoutOf(value: string | null | undefined): StoreLayout {
  return value === "MOSTRADOR" || value === "LIBRETA" ? value : "VITRINA";
}

const SIDE_SLUGS = ["guarniciones", "bebidas", "jugos", "salsas"];

/** The star product: the first main dish with a photo. */
function starProduct(catalog: Catalog) {
  const products = catalog.categories.filter((c) => !SIDE_SLUGS.includes(c.slug)).flatMap((c) => c.products);
  const star = products.find((p) => !p.presentationParentId && p.imageUrl && p.available);
  if (!star) return null;
  const prices = catalog.categories.flatMap((c) => c.products).filter((p) => p.presentationParentId === star.id && p.available).map((p) => p.price);
  return { product: star, price: prices.length ? Math.min(...prices) : star.price, from: prices.length > 1 };
}

/** Opens the same product sheet as the menu row of that product. */
function openProduct(id: string) {
  document.querySelector<HTMLButtonElement>(`[data-product-id="${CSS.escape(id)}"] button`)?.click();
}

/** Vitrina: dark cover with the star product. Mostrador: full-width photo with the store name. Only on a computer. */
export function StoreCover({ layout, catalog }: { layout: StoreLayout; catalog: Catalog }) {
  const star = starProduct(catalog);
  // Mostrador always has its cover (the header hides the logo and name there); without photos it is plain $tinta.
  if (layout === "MOSTRADOR") return (
    <section className={s.coverMostrador} aria-label={catalog.tenant.name}>
      {/* eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API */}
      {star && <img src={star.product.imageUrl ?? ""} alt="" className={s.coverPhoto} fetchPriority="high" />}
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
  if (layout === "LIBRETA" || !star) return null;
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
export function DesktopOrder({ items, total, currency, ready, busy, pendingActions, onAdd, onDecrease, onRemove, onContinue }: {
  items: Line[]; total: number; currency: string; ready: boolean; busy: boolean; pendingActions: readonly PendingCartAction[];
  onAdd: (product: OrderProduct) => void; onDecrease: (id: string) => void; onRemove: (id: string) => void; onContinue: () => void;
}) {
  return (
    <aside className={s.desktopOrder} aria-labelledby="desktop-order-title">
      <h2 id="desktop-order-title" className={s.orderTitle}>Tu pedido</h2>
      {items.length === 0 ? <p className={s.orderEmpty}>Elige tus favoritos del menú para agregarlos.</p> : <>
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
        <p className={s.orderNote}>El envío se calcula al continuar.</p>
        <OrderButton disabled={items.length === 0 || !ready} onClick={() => { if (!busy && ready) onContinue(); }}>Continuar al pago</OrderButton>
      </div>
    </aside>
  );
}
