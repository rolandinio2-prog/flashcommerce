"use client";

import { useEffect, useId, useRef, useState } from "react";

import type { SizeGuide } from "./cart-model";
import { Icon } from "./fp-icons";
import { type OrderProduct, ProductPhoto, cannotIncrease, orderMoney } from "./order-product-card";
import { DeliveryAndPayment } from "./store-info-bar";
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

export type SizeWord = "Talla" | "Tamaño";
export type Picked = { color: string | null; size: string | null };

/** The store a product belongs to, for the full product view (T4). */
export type ProductStore = { tenant: string; branch: string; name: string };

/** With `store` it is the T4 product view (lpCqu, JDXOm), which also shows a product without sizes. */
export function GarmentPicker({ product, options, ready, busy, totalQuantities = {}, sizeGuide, store, sizeWord: givenWord, initial, onChoose, onAdd }: {
  product: OrderProduct;
  store?: ProductStore;
  sizeGuide?: SizeGuide;
  /** Colección: «Talla» or «Tamaño», as the server says. */
  sizeWord?: SizeWord;
  /** Colección: what was already picked on the card, and what is picked here. */
  initial?: Picked;
  onChoose?: (picked: Picked) => void;
  options: Option[];
  ready: boolean;
  busy: boolean;
  totalQuantities?: Record<string, number>;
  onAdd: (id: string) => void;
}) {
  const sizeWord = givenWord ?? "Talla";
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
  const [color, setColor] = useState<string | null>(() => initial?.color ?? colors.find((k) => options.some((o) => o.product.variantColor === k.name && free(o)))?.name ?? colors[0]?.name ?? null);
  const [size, setSize] = useState<string | null>(initial?.size ?? null);
  const choose = (picked: Picked) => { setColor(picked.color); setSize(picked.size); onChoose?.(picked); };
  const word = sizeWord.toLocaleLowerCase("es");
  const [one, ending] = sizeWord === "Talla" ? ["una", "a"] : ["uno", "o"];
  const inColor = (s: string) => options.find((o) => (o.product.variantColor ?? null) === color && o.product.variantSize === s);
  const simple = options.length === 0;
  const chosen: Option | undefined = simple ? { product, quantity: totalQuantities[product.id] ?? 0 } : size ? inColor(size) : undefined;
  const chosenFree = chosen ? free(chosen) : false;
  const soldOutSizes = sizes.filter((s) => { const o = inColor(s); return !o || !free(o); });
  const prices = (simple ? [chosen!] : options).filter(free).map((o) => o.product.price);
  const shown = chosen?.product ?? product;
  const fromPrice = !chosen && prices.length && Math.min(...prices) !== Math.max(...prices);

  return (
    <article className={`${styles.garment} ${store ? styles.detail : ""}`} data-product-id={product.id}>
      {product.photos && product.photos.length > 0 ? <Gallery name={product.name} photos={product.photos} color={color} /> : <ProductPhoto product={product} />}
      <div className={styles.body}>
        <header className={styles.head}>
          {store && <p className={styles.store}>{store.name}</p>}
          <h3>{product.name}</h3>
          <div className={styles.priceLine}>
            <p className={styles.price} aria-live="polite">{fromPrice ? `desde ${orderMoney(Math.min(...prices), product.currency)}` : orderMoney(shown.price, shown.currency)}</p>
            {simple && chosenFree && left(chosen!) <= LOW_STOCK && <p className={styles.low}>{left(chosen!) === 1 ? "Queda 1" : `Quedan ${left(chosen!)}`}</p>}
          </div>
        </header>

        {colors.length > 0 && <fieldset className={styles.group} disabled={!ready || busy}>
          <legend>Color: <strong>{color}</strong></legend>
          <div className={styles.swatches}>
            {colors.map((k) => (
              <label key={k.name} className={styles.swatch} data-selected={color === k.name || undefined} title={k.name}>
                <input type="radio" name={`${groupId}-color`} value={k.name} checked={color === k.name} aria-label={k.name}
                  onChange={() => choose({ color: k.name, size: null })} />
                <span style={{ background: k.hex ?? "var(--linea)" }} aria-hidden="true" />
              </label>
            ))}
          </div>
        </fieldset>}

        {!simple && <fieldset className={styles.group} disabled={!ready || busy}>
          <legend className={styles.sizeLegend}>
            <span>{sizeWord}: <strong>{size ?? `elige ${one}`}</strong></span>
            {sizeGuide && <SizeGuideButton guide={sizeGuide} size={size} />}
          </legend>
          <div className={styles.sizes}>
            {sizes.map((s) => {
              const out = soldOutSizes.includes(s);
              return (
                <label key={s} className={styles.size} data-selected={size === s || undefined} data-out={out || undefined}>
                  <input type="radio" name={`${groupId}-size`} value={s} checked={size === s} disabled={out}
                    aria-label={out ? `${s}, agotad${ending}` : s} onChange={() => choose({ color, size: s })} />
                  <span aria-hidden="true">{s}</span>
                </label>
              );
            })}
          </div>
          {chosen && chosenFree && left(chosen) <= LOW_STOCK && <p className={styles.low}>Quedan {left(chosen)} en {word} {size}</p>}
          {soldOutSizes.length > 0 && <p className={styles.note}>
            {soldOutSizes.length === 1 ? `${sizeWord === "Talla" ? "La" : "El tamaño"} ${soldOutSizes[0]} está agotad${ending}` : `Agotad${ending}s: ${soldOutSizes.join(", ")}`}{color ? ` en ${color.toLocaleLowerCase("es")}` : ""}.
          </p>}
        </fieldset>}

        {product.description && <section className={styles.details}>
          <h4>Detalles</h4>
          <p>{product.description}</p>
        </section>}
        {store && <DeliveryAndPayment tenant={store.tenant} branch={store.branch} />}
      </div>

      <div className={styles.bar}>
        <button type="button" className={styles.add} disabled={!chosen || !chosenFree || !ready || busy}
          onClick={() => chosen && onAdd(chosen.product.id)}>
          <span>{!prices.length ? (simple ? "No disponible" : givenWord ? "Agotado" : "Agotada") : chosen ? "Agregar al pedido" : `Elige tu ${word}`}</span>
          {chosen && prices.length > 0 && <span className={styles.addPrice}>{orderMoney(chosen.product.price, chosen.product.currency)}</span>}
        </button>
      </div>
    </article>
  );
}

/* V2 clothing (Pencil «Prenda, elegir talla» fiVZb): up to 6 photos; choosing a colour shows its first photo. */
function Gallery({ name, photos, color }: { name: string; photos: { url: string; color: string | null }[]; color: string | null }) {
  const [index, setIndex] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  // Choosing a colour jumps to its first photo (state adjusted while rendering, React's documented pattern).
  const [seenColor, setSeenColor] = useState(color);
  if (color !== seenColor) {
    setSeenColor(color);
    const i = photos.findIndex((p) => p.color !== null && p.color === color);
    if (i >= 0) setIndex(i);
  }
  // Keep the strip on the current photo; the customer's own swipe already is there, so this is a no-op then.
  useEffect(() => {
    const el = track.current;
    if (!el || Math.round(el.scrollLeft / Math.max(1, el.clientWidth)) === index) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: index * el.clientWidth, behavior: reduce ? "auto" : "smooth" });
  }, [index]);
  const go = (i: number) => setIndex(i);
  const many = photos.length > 1;
  return (
    <div className={styles.gallery}>
      <div className={styles.frame}>
      <div ref={track} className={styles.track} role="group" aria-label={`Fotos de ${name}`}
        onScroll={(e) => {
          const el = e.currentTarget;
          const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
          if (i !== index) setIndex(i);
        }}>
        {photos.map((p, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- tenant catalog images
          <img key={p.url} src={p.url} alt={p.color ? `${name}, ${p.color.toLocaleLowerCase("es")}` : name}
            loading={i ? "lazy" : "eager"} decoding="async" />
        ))}
      </div>
      {many && <span className={styles.counter} aria-live="polite">{index + 1} de {photos.length}</span>}
      </div>
      {many && <div className={styles.thumbs}>
        {photos.map((p, i) => (
          <button key={p.url} type="button" className={styles.thumb} aria-current={i === index || undefined}
            aria-label={`Ver foto ${i + 1} de ${photos.length}`} onClick={() => go(i)}>
            {/* eslint-disable-next-line @next/next/no-img-element -- tenant catalog images */}
            <img src={p.url} alt="" loading="lazy" decoding="async" />
          </button>
        ))}
      </div>}
    </div>
  );
}

/* V2 (Pencil «Prenda, guía de tallas» ygShx): the category's measures, with the chosen size marked. */
function SizeGuideButton({ guide, size }: { guide: SizeGuide; size: string | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const chosen = size?.toUpperCase() ?? null;
  const marked = chosen !== null && guide.rows.some((r) => r.size === chosen);
  return (
    <>
      <button type="button" className={styles.guideLink} aria-haspopup="dialog" onClick={() => ref.current?.showModal()}>
        <Icon name="ruler" size={18} />Guía de tallas
      </button>
      <dialog ref={ref} className={styles.guide} aria-labelledby={titleId}
        onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close(); }}>
        <div className={styles.guideHead}>
          <div>
            <h3 id={titleId}>Guía de tallas</h3>
            <p>En centímetros</p>
          </div>
          <button type="button" className={styles.guideClose} aria-label="Cerrar la guía de tallas" onClick={() => ref.current?.close()}>
            <Icon name="close" size={20} />
          </button>
        </div>
        <table className={styles.guideTable}>
          <thead>
            <tr><th scope="col">Talla</th>{guide.measures.map((m) => <th key={m} scope="col">{m}</th>)}</tr>
          </thead>
          <tbody>
            {guide.rows.map((r) => (
              <tr key={r.size} data-selected={r.size === chosen || undefined}>
                <th scope="row">{r.size}</th>
                {r.values.map((v, i) => <td key={guide.measures[i]}>{v ?? "–"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {marked && <p className={styles.guideNote}>Marcamos la {size}, la talla que elegiste.</p>}
        <p className={styles.guideTip}>
          <Icon name="ruler" size={20} />
          <span>Mide tu cintura con una cinta y compárala con la tabla. Si estás entre dos tallas, elige la más grande.</span>
        </p>
      </dialog>
    </>
  );
}
