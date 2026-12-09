"use client";

import { useId, useState } from "react";

import { type OrderProduct, ProductPhoto, cannotIncrease, orderMoney } from "./order-product-card";
import styles from "./garment.module.css";

/*
 * V1 clothing (Pencil «Prenda, elegir talla» fiVZb): a garment's variants are presentation children that name
 * their colour and size. The customer picks a colour, then a size; a sold-out size is struck through and cannot
 * be chosen. Each combination keeps its own price (a size can cost more) and stock.
 */

type Option = { product: OrderProduct; quantity: number };

/** True when the product's presentations are clothing variants (they name a size). */
export function isGarment(presentations: readonly { product: OrderProduct }[]) {
  return presentations.length > 0 && presentations.every((p) => Boolean(p.product.variantSize));
}

const LOW_STOCK = 3;

export function GarmentPicker({ product, options, ready, busy, totalQuantities = {}, onAdd }: {
  product: OrderProduct;
  options: Option[];
  ready: boolean;
  busy: boolean;
  totalQuantities?: Record<string, number>;
  onAdd: (id: string) => void;
}) {
  const groupId = useId();
  const left = (o: Option) => (o.product.availableQuantity === null ? Infinity : o.product.availableQuantity - (totalQuantities[o.product.id] ?? o.quantity));
  const free = (o: Option) => !cannotIncrease(o.product, totalQuantities[o.product.id] ?? o.quantity);

  const colors: { name: string; hex: string | null }[] = [];
  const sizes: string[] = [];
  for (const o of options) {
    const c = o.product.variantColor;
    if (c && !colors.some((k) => k.name === c)) colors.push({ name: c, hex: o.product.variantColorHex ?? null });
    if (!sizes.includes(o.product.variantSize!)) sizes.push(o.product.variantSize!);
  }
  // Start on the first colour that still has stock; the size is always the customer's choice.
  const [color, setColor] = useState<string | null>(() => colors.find((k) => options.some((o) => o.product.variantColor === k.name && free(o)))?.name ?? colors[0]?.name ?? null);
  const [size, setSize] = useState<string | null>(null);
  const inColor = (s: string) => options.find((o) => (o.product.variantColor ?? null) === color && o.product.variantSize === s);
  const chosen = size ? inColor(size) : undefined;
  const chosenFree = chosen ? free(chosen) : false;
  const soldOutSizes = sizes.filter((s) => { const o = inColor(s); return !o || !free(o); });
  const prices = options.filter(free).map((o) => o.product.price);
  const shown = chosen?.product ?? product;
  const fromPrice = !chosen && prices.length && Math.min(...prices) !== Math.max(...prices);

  return (
    <article className={styles.garment} data-product-id={product.id}>
      <ProductPhoto product={product} />
      <div className={styles.body}>
        <header className={styles.head}>
          <h3>{product.name}</h3>
          <p className={styles.price} aria-live="polite">{fromPrice ? `desde ${orderMoney(Math.min(...prices), product.currency)}` : orderMoney(shown.price, shown.currency)}</p>
        </header>

        {colors.length > 0 && <fieldset className={styles.group} disabled={!ready || busy}>
          <legend>Color: <strong>{color}</strong></legend>
          <div className={styles.swatches}>
            {colors.map((k) => (
              <label key={k.name} className={styles.swatch} data-selected={color === k.name || undefined} title={k.name}>
                <input type="radio" name={`${groupId}-color`} value={k.name} checked={color === k.name} aria-label={k.name}
                  onChange={() => { setColor(k.name); setSize(null); }} />
                <span style={{ background: k.hex ?? "var(--linea)" }} aria-hidden="true" />
              </label>
            ))}
          </div>
        </fieldset>}

        <fieldset className={styles.group} disabled={!ready || busy}>
          <legend>Talla: <strong>{size ?? "elige una"}</strong></legend>
          <div className={styles.sizes}>
            {sizes.map((s) => {
              const out = soldOutSizes.includes(s);
              return (
                <label key={s} className={styles.size} data-selected={size === s || undefined} data-out={out || undefined}>
                  <input type="radio" name={`${groupId}-size`} value={s} checked={size === s} disabled={out}
                    aria-label={out ? `${s}, agotada` : s} onChange={() => setSize(s)} />
                  <span aria-hidden="true">{s}</span>
                </label>
              );
            })}
          </div>
          {chosen && chosenFree && left(chosen) <= LOW_STOCK && <p className={styles.low}>Quedan {left(chosen)} en talla {size}</p>}
          {soldOutSizes.length > 0 && <p className={styles.note}>
            {soldOutSizes.length === 1 ? `La ${soldOutSizes[0]} está agotada` : `Agotadas: ${soldOutSizes.join(", ")}`}{color ? ` en ${color.toLocaleLowerCase("es")}` : ""}.
          </p>}
        </fieldset>

        {product.description && <section className={styles.details}>
          <h4>Detalles</h4>
          <p>{product.description}</p>
        </section>}
      </div>

      <div className={styles.bar}>
        <button type="button" className={styles.add} disabled={!chosen || !chosenFree || !ready || busy}
          onClick={() => chosen && onAdd(chosen.product.id)}>
          <span>{!prices.length ? "Agotada" : chosen ? "Agregar al pedido" : "Elige tu talla"}</span>
          {chosen && <span className={styles.addPrice}>{orderMoney(chosen.product.price, chosen.product.currency)}</span>}
        </button>
      </div>
    </article>
  );
}
