"use client";
import { isCartActionPending, type PendingCartAction } from "./cart-action-queue";

import { useEffect, useRef, useState } from "react";
import { OrderButton, ProductPhoto, QuantityStepper, cannotIncrease, type OrderProduct } from "./order-product-card";
import { formatMoney } from "../../../lib/money";
import { browseLabel, isRestaurant } from "../../../lib/store-wording";
import { Icon } from "./fp-icons";
import { type SauceSummary } from './sauce-selector';
import { useBranchInfo } from "./store-info-bar";
import styles from "./order-design.module.css";

/** T5 (design/web IEXVn, b7C8B). */
export function OrderCart({ tenant, branch, asksDelivery, storeLabel, businessCategory, items, busy, ready, pendingActions = [], onRefresh, refreshing = false, total, currency, error, onClose, onAdd, onDecrease, onRemove, onContinue, sauceSummary, onChooseSauces, suggestions = [], onAddSuggestion }: {
  tenant: string; branch: string;
  /** False at a table or for a reservation: there is no delivery to talk about. */
  asksDelivery: boolean;
  /** Design v3: "Mr. Pollo, Sucursal Equipetrol" under the title. */
  storeLabel?: string;
  /** COMIDA or another business: "Ver el menú" or "Ver productos". */
  businessCategory?: string | null;
  pendingActions?: readonly PendingCartAction[]; onRefresh?: () => void; refreshing?: boolean;
  sauceSummary?: SauceSummary; onChooseSauces?: () => void;
  /** Audit mockup v2 "¿Algo más?": quick add-ons (sides, drinks) not yet in the order. */
  suggestions?: (OrderProduct & { priceFrom?: boolean })[]; onAddSuggestion?: (product: OrderProduct) => void;
  items: { product: OrderProduct; quantity: number; lineTotal?: number; includedQuantity?: number }[];
  busy: boolean; ready: boolean; total: number; currency: string; error: string | null;
  onClose: () => void; onAdd: (product: OrderProduct) => void; onDecrease: (id: string) => void;
  onRemove: (id: string) => void; onContinue: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [compact, setCompact] = useState(false);
  const movement = useRef({ last: 0, distance: 0, until: 0 });
  const touch = useRef<{ x: number; y: number } | null>(null);
  function changeChrome(next: boolean) {
    if (next === compact || !window.matchMedia("(max-width: 639px)").matches) return;
    movement.current.until = performance.now() + 300;
    movement.current.distance = 0;
    setCompact(next);
  }
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  // Removing a product takes its button away: the focus goes to the title instead of being lost.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (document.activeElement === document.body) title.current?.focus(); }, [items.length]);
  const info = useBranchInfo(tenant, branch);
  const feeFrom = info?.delivery?.feeFrom ?? null;
  const blocked = !ready;
  return <dialog ref={ref} className={`${styles.scope} ${styles.dialog}`} aria-labelledby="order-cart-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className={`${styles.cartShell} ${compact ? styles.cartCompact : ""}`}>
      <header className={styles.cartHeader}>
        <div><h2 ref={title} tabIndex={-1} style={{ outline: "none" }} id="order-cart-title">Tu pedido</h2>{storeLabel && <p className={styles.eyebrow}>{storeLabel}</p>}</div>
        <button autoFocus type="button" className={styles.iconButton} aria-label="Cerrar carrito" onClick={onClose}><Icon name="close" /></button>
      </header>
      <div className={styles.cartBody} aria-busy={busy} onScroll={(event) => {
        const body = event.currentTarget;
        const y = Math.max(0, Math.min(body.scrollTop, body.scrollHeight - body.clientHeight));
        const state = movement.current;
        const delta = y - state.last;
        state.last = y;
        // Resizing our own bars must not be mistaken for another user gesture.
        if (performance.now() < state.until) return;
        if (y <= 8 && delta < 0) { changeChrome(true); return; }
        state.distance = Math.sign(delta) === Math.sign(state.distance) ? state.distance + delta : delta;
        if (state.distance > 24 && y > 36) changeChrome(true);
        else if (state.distance < -24) changeChrome(true);
      }} onTouchStart={(event) => {
        if (event.touches.length !== 1 || (event.target instanceof Element && event.target.closest("button, input, select, textarea, a"))) { touch.current = null; return; }
        touch.current = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      }} onTouchMove={(event) => {
        if (!touch.current || event.touches.length !== 1) return;
        const dx = event.touches[0].clientX - touch.current.x;
        const dy = event.touches[0].clientY - touch.current.y;
        if (Math.abs(dy) > 28 && Math.abs(dy) > Math.abs(dx) * 1.5) {
          // A short order may not overflow; it should still react to a vertical swipe.
          changeChrome(true);
          touch.current = null;
        }
      }} onTouchEnd={() => { touch.current = null; }} onTouchCancel={() => { touch.current = null; }}
      onWheel={(event) => {
        if (event.ctrlKey || Math.abs(event.deltaY) <= 16 || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
        changeChrome(true);
      }}>
        {error && <div className={styles.error} role="alert">{error}{onRefresh && <button type="button" className={styles.secondary} disabled={refreshing} onClick={onRefresh}>Actualizar pedido</button>}</div>}
        {items.length === 0 ? <div className={styles.empty}><h3>Tu pedido empieza aquí</h3><p>{isRestaurant(businessCategory) ? "Elige tus favoritos del menú para agregarlos." : "Elige productos para agregarlos."}</p></div> :
          items.map(({ product, quantity, lineTotal, includedQuantity = 0 }) => <article className={styles.cartItem} key={product.id}>
            <ProductPhoto compact product={product} /><div className={styles.cartItemTop}><div className={styles.cartItemText}>
              <h3>{product.variantSize ? product.name.replace(/\s*\([^()]*\)$/u, '') : product.name}</h3><p className={styles.caption}>{product.variantSize
                ? <>{product.variantColor ? `${product.variantColor}, talla ${product.variantSize}` : `Talla ${product.variantSize}`}{quantity > 1 ? `, ${formatMoney(product.price, product.currency)} c/u` : ''}</>
                : includedQuantity > 0
                ? quantity === includedQuantity ? 'Incluida sin costo' : <>{includedQuantity} incluidas, {quantity - includedQuantity} con costo</>
                : product.riceChoice ? (product.riceChoice === 'WHITE' ? 'Con arroz blanco' : 'Con arroz chaufa')
                : quantity > 1 ? <>{formatMoney(product.price, product.currency)} por unidad</> : product.description ?? null}</p>
            </div>
              <p className={styles.itemPrice}>{formatMoney(lineTotal ?? product.price * quantity, product.currency)}</p></div>
            <div className={styles.cartItemActions}>
              <QuantityStepper name={product.name} quantity={quantity} adding={isCartActionPending(pendingActions, product.id, "add")} decreasing={isCartActionPending(pendingActions, product.id, "decrease")} disabled={blocked} increaseDisabled={cannotIncrease(product, quantity)} onDecrease={() => onDecrease(product.id)} onIncrease={() => onAdd(product)} />
              <button type="button" className={styles.remove} aria-busy={isCartActionPending(pendingActions, product.id, "remove")} disabled={blocked || isCartActionPending(pendingActions, product.id, "remove")} aria-label={`Quitar ${product.name} del pedido`} onClick={() => onRemove(product.id)}><Icon name="trash" /></button>
            </div>
          </article>)}
        {items.length > 0 && <button type="button" className={styles.addMore} onClick={onClose}><Icon name="plus" size={18} />Agregar más productos</button>}
        {items.length > 0 && suggestions.length > 0 && onAddSuggestion && <section aria-labelledby="cart-more-title" className={styles.more}>
          <h3 id="cart-more-title">¿Algo más?</h3>
          <ul className={styles.moreRow}>
            {suggestions.map(product => <li key={product.id} className={styles.moreItem}>
              <ProductPhoto compact product={product} />
              <span className={styles.moreLine}>
                <span className={styles.moreText}><span className={styles.moreName}>{product.name}</span>
                  <span className={styles.morePrice}>{product.priceFrom ? "Desde " : ""}{formatMoney(product.price, product.currency)}</span></span>
                <button type="button" className={styles.moreAdd} disabled={blocked || cannotIncrease(product, 0) || isCartActionPending(pendingActions, product.id, "add")} aria-label={product.hasPresentations ? `Elegir ${product.name}` : `Agregar ${product.name} al pedido`} onClick={() => onAddSuggestion(product)}><Icon name="plus" /></button>
              </span>
            </li>)}
          </ul>
        </section>}
        {items.length === 0 && <button type="button" className={styles.secondary} onClick={onClose}>{browseLabel(businessCategory)}</button>}
      </div>
      {items.length > 0 && <footer className={styles.cartFooter}>
        <p className={styles.saveStatus} role="status">{busy ? <span className="sr-only">Actualizando el pedido</span> : ""}</p>
        {Boolean(sauceSummary?.missing) && <button type="button" className={styles.secondary} onClick={onChooseSauces}>Elegir mis {sauceSummary?.missing} salsas incluidas pendientes</button>}
        <div className={styles.summary}><span>Productos</span><strong>{formatMoney(total, currency)}</strong></div>
        {asksDelivery && info?.hasDelivery && <div className={styles.summary}><span>{feeFrom === 0 ? "Envío gratis" : feeFrom === null ? "Envío" : `Envío desde ${formatMoney(feeFrom)}`}</span><span className={styles.summaryNote}>{feeFrom === 0 ? "Se confirma con tu dirección" : "Se calcula con tu dirección"}</span></div>}
        <OrderButton className={styles.splitButton} disabled={blocked || Boolean(sauceSummary?.missing)} aria-disabled={busy || blocked || Boolean(sauceSummary?.missing)} onClick={() => { if (!busy && !blocked) onContinue(); }}><span>Continuar</span><span>{formatMoney(total, currency)}</span></OrderButton>
      </footer>}
    </div>
  </dialog>;
}
