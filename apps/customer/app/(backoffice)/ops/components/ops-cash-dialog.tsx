"use client";

import { useRef, useState } from "react";

import { formatMoney } from "../../../../lib/money";
import { checkCash, quickAmounts } from "./ops-cash-amount";
import OpsDialog from "./ops-dialog";
import s from "./ops-caja.module.css";

const TILL_KEY = "fastpay:ops:caja";
/** The till of this computer: remembered here, because it is written in each cash payment. */
function savedTill() {
  try { const value = window.localStorage.getItem(TILL_KEY)?.trim(); return value && value.length >= 2 ? value : "CAJA-01"; } catch { return "CAJA-01"; }
}

/**
 * «Cobrar en efectivo» (EEBA5, L9xpR): the same window for «Por cobrar» and «Nueva venta». One step: the
 * button names the amount and stays off until the cash covers it. `onConfirm` rejects with what went wrong.
 */
export default function OpsCashDialog({ subtitle, total, currency = "BOB", cashier, note, onClose, onConfirm }: {
  subtitle: string; total: number; currency?: string; cashier: string;
  /** What else happens when it is collected (a pending QR is cancelled). */
  note?: string;
  onClose: () => void;
  onConfirm: (amount: string, till: string) => Promise<void>;
}) {
  const [received, setReceived] = useState("");
  const [till, setTill] = useState(savedTill);
  const [editingTill, setEditingTill] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const money = (value: number) => formatMoney(value, currency);
  const check = checkCash(received, total);
  const tillOk = till.trim().length >= 2;

  async function confirm() {
    if (check.state !== "OK" || !tillOk || lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    try {
      try { window.localStorage.setItem(TILL_KEY, till.trim()); } catch { /* private window: asked again next time */ }
      await onConfirm(check.amount, till.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo registrar el pago. Revisa el pedido antes de intentarlo otra vez.");
    } finally { lock.current = false; setBusy(false); }
  }
  const quick = [{ label: "Exacto", value: total }, ...quickAmounts(total).map((value) => ({ label: money(value), value }))];

  return <OpsDialog title="Cobrar en efectivo" subtitle={subtitle} busy={busy} onClose={onClose} actions={<>
    <button type="button" className={s.secondary} disabled={busy} onClick={onClose}>Volver</button>
    <button type="submit" form="cash-form" className={s.primary} disabled={busy || check.state !== "OK" || !tillOk} aria-busy={busy}>{busy ? "Registrando…" : `Confirmar ${money(total)}`}</button>
  </>}>
    <form id="cash-form" className={s.form} noValidate onSubmit={(event) => { event.preventDefault(); void confirm(); }}>
      <p className={s.bigTotal}><span>Total</span><strong>{money(total)}</strong></p>
      {note && <p className={s.muted}>{note}</p>}
      <div className={s.fieldGroup}>
        <label htmlFor="cash-received" className={s.label}>Efectivo recibido</label>
        <div className={s.cashField}><span aria-hidden="true">Bs</span>
          <input id="cash-received" className={s.received} data-first type="text" inputMode="decimal" autoComplete="off" value={received} disabled={busy} aria-describedby="cash-result"
            onChange={(event) => { setReceived(event.target.value); setError(null); }} />
        </div>
        <div className={s.quick} role="group" aria-label="Montos rápidos">
          {quick.map((option) => <button key={option.label} type="button" disabled={busy} aria-pressed={check.state === "OK" && Number(check.amount) === option.value}
            onClick={() => { setReceived(Number.isInteger(option.value) ? String(option.value) : option.value.toFixed(2)); setError(null); }}>{option.label}</button>)}
        </div>
      </div>
      <div id="cash-result" role="status" className={s.change} data-state={check.state}>
        {check.state === "OK" ? <><span>Cambio a entregar</span><strong>{money(check.change)}</strong></>
          : check.state === "SHORT" ? <><span>Falta para cubrir el total</span><strong>{money(check.missing)}</strong></>
          : <span>{check.state === "INVALID" ? "Escribe un monto válido, con dos decimales como máximo." : "Escribe cuánto te entregó el cliente."}</span>}
      </div>
      <p className={s.strong}>Confirma solo después de recibir el dinero.</p>
      {editingTill
        ? <label className={s.label}>Caja<input className={s.input} value={till} maxLength={80} disabled={busy} autoFocus aria-invalid={!tillOk} onChange={(event) => setTill(event.target.value)} /></label>
        : <p className={s.till}><span>Cobra {cashier} en {till}.</span><button type="button" className={s.link} disabled={busy} onClick={() => setEditingTill(true)}>Cambiar caja</button></p>}
      {error && <p role="alert" className={s.error}>{error}</p>}
    </form>
  </OpsDialog>;
}
