"use client";

import { useEffect, useRef, useState } from "react";

import {
  getOrderShipment,
  getShippingSettings,
  markOrderShipped,
  orderShipmentReceiptUrl,
  type OperationalOrder,
  type ShipmentInfo,
} from "../../../../lib/flash-api";
import { resizeImage } from "../../../../lib/image-resize";
import { formatMoney } from "../../../../lib/money";
import s from "./ops-shipping.module.css";

/** V5: who picks the parcel up and, once shipped, the company, waybill and receipt (order panel). */
export function OpsShipmentInfo({ orderId }: { orderId: string }) {
  const [shipment, setShipment] = useState<ShipmentInfo | null>(null);
  useEffect(() => {
    const c = new AbortController();
    getOrderShipment(orderId, c.signal).then((r) => setShipment(r.shipment), () => undefined);
    return () => c.abort();
  }, [orderId]);
  if (!shipment) return null;
  return (
    <section className={s.info} aria-label="Datos del envío">
      <p className={s.infoTitle}>Recoge en {shipment.city.name}</p>
      <p className={s.infoName}>{shipment.recipient.name}</p>
      <p>CI {shipment.recipient.document}</p>
      <p className={s.tabular}>{shipment.recipient.phone}</p>
      <p className={s.infoMuted}>Envío {formatMoney(shipment.price, "BOB")}, llega en {shipment.eta}</p>
      {shipment.status === "SHIPPED" && (
        <p>Enviado por {shipment.carrier}, guía <span className={s.tabular}>{shipment.waybill}</span>.{" "}
          {shipment.hasReceipt && <a className={s.receiptLink} href={orderShipmentReceiptUrl(orderId)} target="_blank" rel="noopener">Ver comprobante</a>}
        </p>
      )}
    </section>
  );
}

/**
 * Design V5 `Ops, marcar encomienda como enviada` (kIsb6, dialog BAcaZ): company, waybill and a photo of
 * the courier receipt. The customer sees them in the tracking and gets a notice.
 */
export function OpsShipDialog({ order, onClose, onShipped }: { order: OperationalOrder & { fulfillment?: { customerName?: string | null } | null }; onClose: () => void; onShipped: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [carrier, setCarrier] = useState("");
  const [waybill, setWaybill] = useState("");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shipment, setShipment] = useState<ShipmentInfo | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
    const c = new AbortController();
    getOrderShipment(order.id, c.signal).then((r) => setShipment(r.shipment), () => undefined);
    // The store's usual company, from Administración › Envíos (only admins can read it).
    getShippingSettings(c.signal).then((v) => setCarrier((x) => x || v.carrier || ""), () => undefined);
    return () => c.abort();
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const name = order.fulfillment?.customerName?.split(" ")[0] || "La clienta";
  const label = shipment
    ? `Para: ${shipment.recipient.name}\nCI ${shipment.recipient.document}, cel. ${shipment.recipient.phone}\nDestino: ${shipment.city.name}, recoge en oficina`
    : "";
  const submit = async () => {
    if (!carrier.trim()) return setError("Escribe la empresa de encomiendas.");
    if (!waybill.trim()) return setError("Escribe el número de guía.");
    if (!photo) return setError("Sube la foto del comprobante.");
    setBusy(true); setError(null);
    try {
      await markOrderShipped(order.id, { carrier: carrier.trim(), waybill: waybill.trim(), receipt: photo });
      onShipped();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo marcar como enviado. Vuelve a intentar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className={s.dialog} aria-labelledby="ship-title" onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault(); }}>
      <form method="dialog" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <h2 id="ship-title">Marcar como enviado</h2>
        <p className={s.help}>{name} verá estos datos en el seguimiento y le avisaremos que su pedido va en camino.</p>
        {/* Design V5 UX v2 «Ops, marcar encomienda como enviada v2» (qeFYG): what to write on the parcel, ready to copy. */}
        {label && (
          <div className={s.parcel}>
            <div className={s.parcelHead}>
              <strong>Escribe esto en el paquete</strong>
              <button type="button" className={s.secondary} onClick={() => { navigator.clipboard?.writeText(label).then(() => { setCopied(true); setTimeout(() => setCopied(false), 3000); }, () => undefined); }}>{copied ? "Copiado" : "Copiar"}</button>
            </div>
            <p className={s.parcelText}>{label}</p>
            <span role="status" className="sr-only">{copied ? "Datos del paquete copiados" : ""}</span>
          </div>
        )}
        <label className={s.field}>Empresa de encomiendas
          <input value={carrier} onChange={(e) => setCarrier(e.target.value)} maxLength={60} disabled={busy} placeholder="Ej.: Trans Copacabana" />
        </label>
        <label className={s.field}>Número de guía
          <input value={waybill} onChange={(e) => setWaybill(e.target.value)} maxLength={40} disabled={busy} inputMode="text" autoComplete="off" className={s.tabular} />
        </label>
        <div className={s.field}>
          <span id="ship-photo-label">Foto del comprobante</span>
          <label className={s.photo}>
            {preview
              // eslint-disable-next-line @next/next/no-img-element -- local preview of the photo being uploaded
              ? <img src={preview} alt="Comprobante elegido" />
              : <span className={s.photoText}><strong>Toma una foto del comprobante</strong><small>Que se lea el número de guía. También puedes subirla desde tu galería.</small></span>}
            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" aria-labelledby="ship-photo-label" disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                try {
                  const blob = await resizeImage(file, 1400);
                  setPhoto(blob);
                  setPreview(URL.createObjectURL(blob));
                  setError(null);
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : "No se pudo preparar la foto.");
                }
              }} />
          </label>
        </div>
        {error && <p role="alert" className={s.error}>{error}</p>}
        <div className={s.actions}>
          <button type="button" className={s.secondary} disabled={busy} onClick={() => dialog.current?.close()}>Cancelar</button>
          <button type="submit" className={s.primary} disabled={busy}>{busy ? "Enviando…" : "Marcar como enviado"}</button>
        </div>
      </form>
    </dialog>
  );
}
