"use client";

import { useState } from "react";
import QRCode from "react-qr-code";

import type { PaymentAttempt } from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import OpsDialog from "./ops-dialog";
import { NavIcon } from "./ops-strip";
import s from "./ops-caja.module.css";

export type QrState = "CREATING" | "WAITING" | "EXPIRED" | "FAILED" | "REVIEW";

/**
 * «Caja, cobrar con QR» (yDd0C). The sale is paid only when the bank confirms it. Closing leaves the order
 * in «Por cobrar». The phone is asked only when the provider needs it.
 */
export default function OpsQrDialog({ subtitle, total, state, payment, needsPhone, error, busy, onRetry, onCash, onClose }: {
  subtitle: string; total: number; state: QrState; payment: PaymentAttempt | null; needsPhone: boolean; error: string; busy: boolean;
  onRetry: (phone: string) => void;
  /** Null when the person or the state of the payment does not allow cash. */
  onCash: (() => void) | null;
  onClose: () => void;
}) {
  const [phone, setPhone] = useState("");
  const phoneOk = phone.replace(/\D/g, "").length >= 7;
  const problem = state === "EXPIRED" || state === "FAILED";
  return <OpsDialog title="Cobrar con QR" subtitle={subtitle} busy={busy} onClose={onClose} actions={<>
    <button type="button" className={s.secondary} disabled={busy} onClick={onClose}>Dejar por cobrar</button>
    {onCash && <button type="button" className={s.secondary} disabled={busy} onClick={onCash}>Cobrar en efectivo</button>}
  </>}>
    {needsPhone ? <form className={s.form} onSubmit={(event) => { event.preventDefault(); if (phoneOk && !busy) onRetry(phone); }}>
      <p className={s.bigTotal}><span>Total</span><strong>{formatMoney(total, "BOB")}</strong></p>
      <label className={s.label}>Celular del cliente<input className={s.input} type="tel" inputMode="tel" autoComplete="off" maxLength={25} value={phone} disabled={busy} autoFocus onChange={(event) => setPhone(event.target.value)} /></label>
      <p className={s.muted}>El banco lo pide para generar el QR.</p>
      <button type="submit" className={s.primary} disabled={busy || !phoneOk} aria-busy={busy}>{busy ? "Generando…" : "Generar QR"}</button>
    </form> : <>
      <div className={s.qrBox}>
        {state === "WAITING" && payment?.qrPayload ? <span className={s.qr}>
          {payment.qrContentType === "TEXT" ? <QRCode value={payment.qrPayload} size={240} title="QR del pedido" style={{ width: "100%", height: "auto" }} />
            // eslint-disable-next-line @next/next/no-img-element -- a data URI from the bank
            : <img alt="QR del pedido" src={`data:${payment.qrMimeType};base64,${payment.qrPayload}`} />}
        </span> : <span className={s.qrEmpty} data-problem={problem || undefined}><NavIcon name={state === "CREATING" ? "loader" : "alert"} size={32} /></span>}
        <strong className={s.qrTotal}>{formatMoney(total, "BOB")}</strong>
        {state === "WAITING" && <p className={s.muted}>Se escanea desde la app de cualquier banco.</p>}
      </div>
      <div className={s.waiting} role="status" data-problem={problem || undefined}>
        {state === "WAITING" && <span className={s.spin}><NavIcon name="loader" size={22} /></span>}
        <div>
          <strong>{state === "CREATING" ? "Generando el QR…" : state === "WAITING" ? "Esperando el pago" : state === "EXPIRED" ? "El QR venció" : state === "REVIEW" ? "El banco está revisando este pago" : "No se pudo generar el QR"}</strong>
          <p>{state === "CREATING" ? "Tarda unos segundos."
            : state === "WAITING" ? "La confirmación llega sola. Una captura no acredita el pago."
            : state === "EXPIRED" ? "Nadie pagó a tiempo. Genera otro o cobra en efectivo."
            : state === "REVIEW" ? "No lo cobres otra vez. Queda en «Por revisar» hasta que el banco responda."
            : error || "Inténtalo otra vez o cobra en efectivo."}</p>
        </div>
      </div>
      {problem && <button type="button" className={s.primary} disabled={busy} aria-busy={busy} onClick={() => onRetry("")}>{busy ? "Generando…" : "Generar otro QR"}</button>}
    </>}
    {error && (needsPhone || state === "WAITING") && <p role="alert" className={s.error}>{error}</p>}
  </OpsDialog>;
}
