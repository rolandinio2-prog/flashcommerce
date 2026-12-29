"use client";

import { useEffect, useRef, useState } from "react";

import {
  markStoreDelivered,
  sendWithStoreDelivery,
  updateStoreDelivery,
  type OperationalOrder,
  type StoreCarrier,
} from "../../../../lib/flash-api";
import shipStyles from "./ops-shipping.module.css";
import s from "./ops-store-delivery.module.css";

type Order = OperationalOrder & {
  fulfillment?: { customerName?: string | null; customerPhone?: string | null; deliveryAddress?: string | null; customerNotes?: string | null } | null;
};

const CARRIERS: { value: StoreCarrier; label: string }[] = [
  { value: "YANGO", label: "Yango" },
  { value: "PEDIDOSYA", label: "PedidosYa" },
  { value: "OWN", label: "Motos propias" },
  { value: "OTHER", label: "Otra" },
];
const carrierOf = (company: string | null | undefined): { carrier: StoreCarrier; otherName: string } => {
  const known = CARRIERS.find((c) => c.value !== "OTHER" && c.label === company);
  return known ? { carrier: known.value, otherName: "" } : { carrier: company ? "OTHER" : "YANGO", otherName: company ?? "" };
};

/**
 * Design V6 `Ops, entregar con tu delivery` (kj7kT): the company, an optional driver and tracking link.
 * «Marcar en camino» sends it; the same dialog changes the data while it is on the way.
 */
export function OpsStoreDeliveryDialog({ order, editing, onClose, onDone }: { order: Order; editing: boolean; onClose: () => void; onDone: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const current = order.delivery?.store ?? null;
  const initial = carrierOf(current?.company);
  const [carrier, setCarrier] = useState<StoreCarrier>(initial.carrier);
  const [otherName, setOtherName] = useState(initial.otherName);
  const [driver, setDriver] = useState(current?.driver ?? "");
  const [link, setLink] = useState(current?.trackingUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => { dialog.current?.showModal(); }, []);

  const f = order.fulfillment;
  const name = f?.customerName?.split(" ")[0] || "Tu cliente";
  const to = `Para: ${[f?.customerName, f?.customerPhone].filter(Boolean).join(", ")}`;
  const details = [
    f?.deliveryAddress ?? "",
    f?.customerNotes ? `Referencia: ${f.customerNotes}` : "",
    "Ya está pagado con QR: no cobrar nada.",
  ].filter(Boolean).join("\n");
  const label = `${to}\n${details}`;
  const companyName = carrier === "OTHER" ? otherName.trim() || "la empresa" : CARRIERS.find((c) => c.value === carrier)!.label;

  const submit = async () => {
    if (carrier === "OTHER" && otherName.trim().length < 2) return setError("Escribe el nombre de la empresa.");
    setBusy(true); setError(null);
    const value = { carrier, ...(carrier === "OTHER" ? { otherName: otherName.trim() } : {}), ...(driver.trim() ? { driver: driver.trim() } : {}), ...(link.trim() ? { trackingUrl: link.trim() } : {}) };
    try {
      if (editing) await updateStoreDelivery(order.id, value);
      else await sendWithStoreDelivery(order.id, value);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar. Vuelve a intentar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className={`${shipStyles.dialog} ${s.dialog}`} aria-labelledby="store-delivery-title" onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault(); }}>
      <form method="dialog" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <h2 id="store-delivery-title">{editing ? "Cambiar datos del envío" : "Entregar con tu delivery"}</h2>
        <p className={shipStyles.help}>{name} verá con qué empresa va su pedido y, si lo pones, el link para seguir al conductor.</p>
        <div className={`${shipStyles.parcel} ${s.parcel}`}>
          <div className={shipStyles.parcelHead}>
            <strong>Pásale esto al conductor</strong>
            <button type="button" className={`${shipStyles.secondary} ${s.copy}`} onClick={() => { navigator.clipboard?.writeText(label).then(() => { setCopied(true); setTimeout(() => setCopied(false), 3000); }, () => undefined); }}>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="8" width="14" height="14" rx="2" /><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2" /></svg>
              {copied ? "Copiado" : "Copiar"}
            </button>
          </div>
          <p className={s.parcelTo}>{to}</p>
          <p className={`${shipStyles.parcelText} ${s.parcelDetails}`}>{details}</p>
          <span role="status" className="sr-only">{copied ? "Datos para el conductor copiados" : ""}</span>
        </div>
        <fieldset className={s.chips} disabled={busy}>
          <legend>¿Con quién lo envías?</legend>
          {CARRIERS.map((c) => (
            <label key={c.value} className={s.chip}>
              <input type="radio" name="store-carrier" className="sr-only" checked={carrier === c.value} onChange={() => setCarrier(c.value)} />
              {c.label}
            </label>
          ))}
        </fieldset>
        {carrier === "OTHER" && (
          <label className={shipStyles.field}>Nombre de la empresa
            <input value={otherName} onChange={(e) => setOtherName(e.target.value)} maxLength={40} disabled={busy} autoComplete="off" />
          </label>
        )}
        <label className={shipStyles.field}>Conductor y celular (opcional)
          <input value={driver} onChange={(e) => setDriver(e.target.value)} maxLength={80} disabled={busy} autoComplete="off" placeholder="Ej.: Marco, +591 7 654 3210" />
        </label>
        <label className={shipStyles.field}>Link de seguimiento (opcional)
          <input value={link} onChange={(e) => setLink(e.target.value)} maxLength={500} disabled={busy} inputMode="url" autoComplete="off" placeholder={`Pega el link que te da la app de ${companyName}`} />
        </label>
        {error && <p role="alert" className={shipStyles.error}>{error}</p>}
        <div className={shipStyles.actions}>
          <button type="button" className={shipStyles.secondary} disabled={busy} onClick={() => dialog.current?.close()}>Cancelar</button>
          <button type="submit" className={shipStyles.primary} disabled={busy}>{busy ? "Guardando…" : editing ? "Guardar cambios" : "Marcar en camino"}</button>
        </div>
      </form>
    </dialog>
  );
}

/** Design V6 `Ops, pedido en camino con tu delivery` (S0bhFh): company, driver and tracking link. */
export function OpsStoreDeliveryNotice({ order }: { order: Order }) {
  const store = order.delivery?.store;
  const name = order.fulfillment?.customerName?.split(" ")[0] || "Tu cliente";
  return (
      <section className={s.onTheWay} aria-label="Envío con tu delivery">
        <p className={s.onTheWayTitle}>En camino con {store?.company ?? "tu delivery"}</p>
        <p>
          {store?.driver ? `Conductor: ${store.driver}. ` : ""}
          {store?.trackingUrl ? `${name} ve el link de seguimiento de ${store.company}. ` : ""}
          Márcalo entregado cuando te confirme.
        </p>
        {store?.trackingUrl && <a href={store.trackingUrl} target="_blank" rel="noopener noreferrer">Abrir seguimiento</a>}
      </section>
  );
}

/** The two actions of an order on the way with the store's delivery (S0bhFh). */
export function OpsStoreDeliveryActions({ order, canAct, compact, onEdit, onDelivered }: { order: Order; canAct: boolean; /** Only «Marcar como entregado», for the card. */ compact?: boolean; onEdit: () => void; onDelivered: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const delivered = async () => {
    setBusy(true); setError(null);
    try { await markStoreDelivered(order.id); onDelivered(); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo marcar como entregado."); }
    finally { setBusy(false); }
  };
  return (
    <>
      {error && <p role="alert" className={s.error}>{error}</p>}
      <div className={compact ? s.single : s.actions}>
        {!compact && <button type="button" className={s.secondary} disabled={busy || !canAct} onClick={onEdit}>Cambiar datos del envío</button>}
        <button type="button" className={s.primary} disabled={busy || !canAct} onClick={() => void delivered()}>{busy ? "Guardando…" : "Marcar como entregado"}</button>
      </div>
    </>
  );
}

/** The button that opens «Entregar con tu delivery»; `alt` is the secondary one under «Buscando repartidor». */
export function OpsStoreDeliveryButton({ alt, disabled, onClick }: { alt?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`${alt ? s.secondary : s.primary} ${s.alt}`} disabled={disabled} onClick={onClick}>
      {alt ? "Mejor envíalo con tu delivery" : "Entregar con tu delivery"}
    </button>
  );
}
