"use client";

import { useState } from "react";

import { formatMoney } from "../../../../lib/money";
import type { PosProduct } from "../../../../lib/ops-pos-api";
import OpsDialog from "./ops-dialog";
import ProductPhoto from "./ops-product-photo";
import { NavIcon } from "./ops-strip";
import s from "./ops-caja.module.css";

export type Rice = "" | "WHITE" | "CHAUFA";
export const soldOut = (product: PosProduct) => !product.available || product.availableQuantity === 0;
/** «Talla M» is «M» under «Elige la talla». */
const shortLabel = (label: string) => label.replace(/^Talla /, "");

export function Stepper({ name, value, min = 1, max, disabled, onChange }: { name: string; value: number; min?: number; max?: number | null; disabled?: boolean; onChange: (value: number) => void }) {
  return <div className={s.stepper} role="group" aria-label={`Cantidad de ${name}`}>
    <button type="button" aria-label={`Reducir ${name}`} disabled={disabled || value <= min} onClick={() => onChange(value - 1)}><NavIcon name="minus" size={18} /></button>
    <span aria-live="polite">{value}</span>
    <button type="button" aria-label={`Aumentar ${name}`} disabled={disabled || (max != null && value >= max)} onClick={() => onChange(value + 1)}><NavIcon name="plus" size={18} /></button>
  </div>;
}

/** «Caja, elegir talla» (u03Yo): the size as buttons that say how many are left, and how many to add. */
export default function OpsSizeDialog({ product, choices, rice: askRice, busy, error, onClose, onAdd }: {
  product: PosProduct; choices: PosProduct[];
  /** The dish includes rice and the customer chooses it. */
  rice: boolean;
  busy: boolean; error: string; onClose: () => void; onAdd: (choice: PosProduct, quantity: number, rice: Rice) => void;
}) {
  const options = product.hasPresentations ? choices : [product];
  const [chosenId, setChosenId] = useState(options.length === 1 && !soldOut(options[0]) ? options[0].id : "");
  const [quantity, setQuantity] = useState(1);
  const [rice, setRice] = useState<Rice>("");
  const chosen = options.find((option) => option.id === chosenId) ?? null;
  const sizes = options.every((option) => option.presentationLabel?.startsWith("Talla "));
  const price = chosen?.price ?? product.price;
  const prices = new Set(options.map((option) => option.price));
  const ready = chosen && (!askRice || rice);
  return <OpsDialog title={product.name} subtitle={<strong className={s.price}>{!chosen && prices.size > 1 ? "Desde " : ""}{formatMoney(!chosen && prices.size > 1 ? Math.min(...prices) : price, product.currency)}</strong>}
    head={<ProductPhoto src={product.imageUrl} size="xl" />} busy={busy} onClose={onClose}
    actions={<button type="button" className={s.primary} disabled={busy || !ready} aria-busy={busy} onClick={() => { if (chosen) onAdd(chosen, quantity, rice); }}>
      {busy ? "Agregando…" : ready ? `Agregar a la venta, ${formatMoney(Math.round(price * quantity * 100) / 100, product.currency)}` : !chosen ? (sizes ? "Elige la talla" : "Elige una opción") : "Elige el arroz"}</button>}>
    {product.hasPresentations && <fieldset className={s.choices} disabled={busy}>
      <legend>{sizes ? "Elige la talla" : "Elige una opción"}</legend>
      <div className={s.sizes} data-wide={!sizes || undefined}>
        {options.map((option) => {
          const out = soldOut(option), left = option.availableQuantity;
          return <button key={option.id} type="button" disabled={out} aria-pressed={option.id === chosenId} onClick={() => { setChosenId(option.id); setQuantity((q) => left == null ? q : Math.min(q, left)); }}>
            <strong>{sizes ? shortLabel(option.presentationLabel!) : option.presentationLabel ?? option.name}</strong>
            <span>{out ? (sizes ? "Agotada" : "Agotado") : left == null ? "Disponible" : left === 1 ? "Queda 1" : `Quedan ${left}`}{prices.size > 1 ? `, ${formatMoney(option.price, option.currency)}` : ""}</span>
          </button>;
        })}
      </div>
    </fieldset>}
    {askRice && <fieldset className={s.choices} disabled={busy}>
      <legend>Elige el arroz incluido</legend>
      <div className={s.sizes} data-wide="true">{(["WHITE", "CHAUFA"] as const).map((value) => <button key={value} type="button" aria-pressed={rice === value} onClick={() => setRice(value)}><strong>{value === "WHITE" ? "Blanco" : "Chaufa"}</strong></button>)}</div>
    </fieldset>}
    <div className={s.quantity}><span>Cantidad</span><Stepper name={product.name} value={quantity} max={chosen?.availableQuantity} disabled={busy} onChange={setQuantity} /></div>
    {error && <p role="alert" className={s.error}>{error}</p>}
  </OpsDialog>;
}
