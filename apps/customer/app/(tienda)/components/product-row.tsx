"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";

import { isCartActionPending } from "./cart-action-queue";
import type { SizeGuide } from "./cart-model";
import { Icon } from "./fp-icons";
import { GarmentPicker, isGarment } from "./garment-picker";
import { OrderProductCard, ProductPhoto, QuantityStepper, cannotIncrease, orderMoney } from "./order-product-card";
import styles from "./order-design.module.css";

type CardProps = ComponentProps<typeof OrderProductCard>;

/**
 * Design v3 "Product Row" (Tienda R9etNd) and the garnish grid tile. A simple product is added with "+";
 * a product with sizes or a rice choice opens a sheet with the same controls as before (OrderProductCard).
 */
export function ProductRow(props: CardProps & { variant?: "row" | "tile" | "card"; videosHref?: string; sizeGuide?: SizeGuide }) {
  const { product, quantity, ready, busy, pendingActions = [], presentations = [], requiresRice = false, onAdd, onDecrease, variant = "row" } = props;
  const [sheetOpen, setSheetOpen] = useState(false);
  const configurable = Boolean(product.hasPresentations) || presentations.length > 0 || requiresRice;
  const inOrder = configurable
    ? Object.entries(props.totalQuantities ?? {}).filter(([id]) => id === product.id || presentations.some(p => p.product.id === id)).reduce((sum, [, n]) => sum + n, 0)
    : quantity;
  const prices = presentations.filter(p => p.product.available).map(p => p.product.price);
  const price = configurable && prices.length ? `desde ${orderMoney(Math.min(...prices), product.currency)}` : orderMoney(product.price, product.currency);
  const soldOut = configurable ? !presentations.some(p => !cannotIncrease(p.product, 0)) && presentations.length > 0 || !product.available : cannotIncrease(product, 0) && quantity === 0;
  const adding = isCartActionPending(pendingActions, product.id, "add");
  const disabled = !ready || busy || soldOut || adding;

  const addButton = (
    <button type="button" className={variant === "row" ? styles.rowAdd : variant === "card" ? styles.cardAdd : styles.tileAdd} disabled={disabled} aria-busy={adding}
      aria-label={configurable ? `Elegir ${product.name}` : `Agregar ${product.name} al pedido`}
      aria-haspopup={configurable ? "dialog" : undefined}
      onClick={() => (configurable ? setSheetOpen(true) : onAdd())}>
      <Icon name="plus" size={variant === "row" ? 22 : 20} />
    </button>
  );
  const stepper = !configurable && quantity > 0 && (
    <QuantityStepper name={product.name} quantity={quantity} disabled={!ready || busy} increaseDisabled={cannotIncrease(product, quantity)}
      adding={adding} decreasing={isCartActionPending(pendingActions, product.id, "decrease")} onDecrease={onDecrease} onIncrease={onAdd} />
  );
  const note = soldOut ? <p className={styles.rowNote}>No disponible</p> : configurable && inOrder > 0 ? <p className={styles.rowNote}>{inOrder} en tu pedido</p> : null;

  const sheet = sheetOpen && (
    <ProductSheet title={product.name} onClose={() => setSheetOpen(false)}>
      {isGarment(presentations)
        ? <GarmentPicker product={product} options={presentations} ready={ready} busy={busy} totalQuantities={props.totalQuantities} sizeGuide={props.sizeGuide}
            onAdd={(id) => { props.onAddPresentation?.(id); setSheetOpen(false); }} />
        : <OrderProductCard {...props} preselect={!requiresRice}
            onAdd={() => { onAdd(); setSheetOpen(false); }}
            onAddPresentation={(id, rice) => { props.onAddPresentation?.(id, rice); setSheetOpen(false); }} />}
    </ProductSheet>
  );

  if (variant === "card") {
    const garment = isGarment(presentations);
    const sizes = [...new Set(presentations.map((p) => p.product.variantSize).filter((s): s is string => Boolean(s)))];
    const colors = [...new Map(presentations.filter((p) => p.product.variantColor).map((p) => [p.product.variantColor!, p.product.variantColorHex ?? null])).entries()];
    const stock = garment ? presentations.filter((p) => p.product.available).map((p) => p.product.availableQuantity) : [product.availableQuantity];
    const left = stock.reduce<number>((sum, n) => sum + (n ?? Infinity), 0);
    const low = !soldOut && (garment || !configurable) && left > 0 && left <= 3;
    const varies = prices.length > 0 && Math.min(...prices) !== Math.max(...prices);
    return (
      <article className={styles.productCard} data-product-id={product.id} data-sold-out={soldOut || undefined}>
        {/* The photo is a bigger target for «+», which is the control for the keyboard and screen readers. */}
        <div className={styles.cardPhoto} onClick={configurable && !disabled ? () => setSheetOpen(true) : undefined}>
          <ProductPhoto compact product={product} />
          {product.video && props.videosHref && (
            <a href={props.videosHref} className={styles.cardVideo} aria-label={`Ver video de ${product.name}`} onClick={(event) => event.stopPropagation()}>
              <Icon name="play" size={16} />Ver video
            </a>
          )}
        </div>
        <div className={styles.cardBody}>
          <h3 className={styles.cardName}>{product.name}</h3>
          {sizes.length > 0
            ? <p className={styles.cardDetail}>{sizes.length === 1 ? "Talla" : "Tallas"} {sizes.length > 4 ? `${sizes[0]} a ${sizes[sizes.length - 1]}` : sizes.join(", ")}</p>
            : product.description && <p className={styles.cardDetail}>{product.description}</p>}
          {(colors.length > 0 || low) && (
            <div className={styles.cardColors}>
              {colors.length > 0 && <span className="sr-only">Colores: {colors.map(([name]) => name).join(", ")}</span>}
              {colors.slice(0, 4).map(([name, hex]) => <span key={name} aria-hidden="true" title={name} className={styles.cardSwatch} style={{ background: hex ?? "var(--linea)" }} />)}
              {colors.length > 4 && <span aria-hidden="true" className={styles.cardDetail}>+{colors.length - 4}</span>}
              {low && <span className={styles.cardLow}>{left === 1 ? "Queda 1" : `Quedan ${left}`}</span>}
            </div>
          )}
          {!soldOut && configurable && note}
          <div className={styles.cardLine}>
            <p className={styles.cardPrice}>{varies && <span className={styles.cardFrom}>desde </span>}{orderMoney(prices.length ? Math.min(...prices) : product.price, product.currency)}</p>
            {soldOut ? <span className={styles.cardSoldOut}>{garment ? "Agotada" : "No disponible"}</span> : !stepper && addButton}
          </div>
          {stepper}
        </div>
        {sheet}
      </article>
    );
  }

  if (variant === "tile") return (
    <article className={styles.tile} data-product-id={product.id}>
      <ProductPhoto compact product={product} />
      <h3 className={styles.tileName}>{product.name}</h3>
      {note}
      <div className={styles.tileLine}><p className={styles.rowPrice}>{price}</p>{!stepper && addButton}</div>
      {stepper}
      {sheet}
    </article>
  );

  return (
    <article className={styles.productRow} data-product-id={product.id}>
      <div className={styles.rowInfo}>
        <h3 className={styles.rowName}>{product.name}</h3>
        {product.description && <p className={styles.rowDesc}>{product.description}</p>}
        <p className={styles.rowPrice}>{price}</p>
        {note}
        {stepper}
      </div>
      <div className={styles.rowPhoto}>
        <ProductPhoto compact product={product} />
        {!stepper && addButton}
      </div>
      {sheet}
    </article>
  );
}

/** Bottom sheet (full screen on small phones) to choose a size, rice or presentation. */
function ProductSheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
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
  return (
    <dialog ref={ref} className={`${styles.scope} ${styles.sheet}`} aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={styles.sheetBody}>
        <button type="button" autoFocus className={`${styles.iconButton} ${styles.sheetClose}`} aria-label="Cerrar" onClick={onClose}><Icon name="close" /></button>
        {children}
      </div>
    </dialog>
  );
}
