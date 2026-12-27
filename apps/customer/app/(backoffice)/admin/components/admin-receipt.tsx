"use client";

import { useEffect, useRef, useState } from "react";

import { getReceiptSettings, type ReceiptPaper, type ReceiptSettings, saveReceiptSettings, type SaleReceipt } from "../../../../lib/flash-api";
import { SaleReceiptDocument } from "../../../_shared/sale-receipt-document";
import doc from "../../../_shared/sale-receipt-document.module.css";
import s from "./admin.module.css";
import r from "./admin-receipt.module.css";

const PAPERS: [ReceiptPaper, string][] = [["ROLL_80", "Rollo de 80 mm"], ["LETTER", "Hoja carta"]];
const message = (e: unknown) => (e instanceof Error ? e.message : "No pudimos completar la acción. Inténtalo de nuevo.");
type Form = { legalName: string; taxId: string; phone: string; footer: string; paper: ReceiptPaper };
const toForm = ({ store, paper }: ReceiptSettings): Form => ({ legalName: store.legalName ?? "", taxId: store.taxId ?? "", phone: store.phone ?? "", footer: store.footer ?? "", paper });

/** A made-up sale, so the preview shows every part of the document. */
const example = (form: Form, data: ReceiptSettings): SaleReceipt => ({
  orderId: "", number: null, issuedAt: null, paper: form.paper, ready: true, cancelled: false, refund: null,
  store: { ...data.store, legalName: form.legalName.trim() || null, taxId: form.taxId.trim() || null, phone: form.phone.trim() || null, footer: form.footer.trim() || null },
  customer: { name: "Ana Rojas", document: "6234519" },
  sale: {
    orderNumber: "94", paidAt: "26/12/2026, 17:22", payment: "CASH", fulfillment: "LOCAL", origin: "CAJA", seller: "Carla R", tableCode: null,
    items: [{ name: "Producto de ejemplo", quantity: 1, unitPrice: 65, total: 65 }, { name: "Otro producto", quantity: 2, unitPrice: 40, total: 80 }],
    subtotal: 145, discount: 0, deliveryFee: 0, total: 145, totalInWords: "Ciento cuarenta y cinco 00/100 bolivianos", received: 200, change: 55,
  },
});

/** CV1 «Administración, comprobante» (design/web/fastpay-web.pen: H1nZ9y, t22uFi). */
export default function AdminReceipt({ onOpenBranch }: { onOpenBranch: () => void }) {
  const [data, setData] = useState<ReceiptSettings | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const nameField = useRef<HTMLInputElement>(null);
  const taxField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    getReceiptSettings(ctrl.signal).then((x) => { setData(x); setForm(toForm(x)); }, (e: unknown) => { if (!ctrl.signal.aborted) setError(message(e)); });
    return () => ctrl.abort();
  }, [retry]);

  if (error && !form) return <div className={s.card}><p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p><div><button type="button" className={s.btn} onClick={() => { setError(null); setRetry((n) => n + 1); }}>Reintentar</button></div></div>;
  if (!data || !form) return <p className={s.help}>Cargando…</p>;

  const digits = form.taxId.replace(/[\s.-]/g, "");
  const nameError = checked && form.legalName.trim().length < 2 ? "Escribe la razón social." : null;
  const taxError = !checked ? null : !digits ? "Escribe el NIT." : !/^\d{5,15}$/.test(digits) ? "El NIT lleva solo números, de 5 a 15." : null;
  const set = (patch: Partial<Form>) => { setForm({ ...form, ...patch }); setSaved(false); };

  async function save() {
    if (!form || busy) return;
    setChecked(true); setSaved(false); setError(null);
    if (form.legalName.trim().length < 2) { nameField.current?.focus(); return; }
    if (!/^\d{5,15}$/.test(digits)) { taxField.current?.focus(); return; }
    setBusy(true);
    try {
      const next = await saveReceiptSettings({ ...form, taxId: digits });
      setData(next); setForm(toForm(next)); setSaved(true); setChecked(false);
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }

  return (
    <div className={`${s.grid} ${r.layout}`}>
      <form className={s.card} noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className={s.cardHead}>
          <h2 className={s.cardTitle}>Datos del comprobante</h2>
          <p className={s.help}>Salen en la cabecera de cada comprobante de venta.</p>
        </div>
        {!data.ready && <p className={`${s.notice} ${s.bad}`}>Completa la razón social y el NIT para poder emitir comprobantes.</p>}
        <label className={s.label}>Razón social
          <input ref={nameField} aria-label="Razón social" className={s.input} value={form.legalName} maxLength={150} required autoComplete="organization" placeholder="Como figura en tu NIT" aria-invalid={!!nameError} aria-describedby="receipt-name-help" onChange={(e) => set({ legalName: e.target.value })} />
          <span id="receipt-name-help" className={nameError ? s.fieldError : s.help}>{nameError ?? "Como figura en tu NIT."}</span>
        </label>
        <div className={r.pair}>
          <label className={s.label}>NIT
            <input ref={taxField} aria-label="NIT" className={s.input} value={form.taxId} maxLength={20} required inputMode="numeric" autoComplete="off" placeholder="Solo números" aria-invalid={!!taxError} aria-describedby={taxError ? "receipt-tax-error" : undefined} onChange={(e) => set({ taxId: e.target.value })} />
            {taxError && <span id="receipt-tax-error" className={s.fieldError}>{taxError}</span>}
          </label>
          <label className={s.label}>Teléfono (opcional)
            <input className={s.input} type="tel" value={form.phone} maxLength={30} autoComplete="tel" placeholder="Ej.: 721 21289" onChange={(e) => set({ phone: e.target.value })} />
          </label>
        </div>
        <div className={s.row}>
          <div className={`${s.grow} ${r.address}`}><span className={s.labelText}>Dirección</span><span>{data.store.address ?? "Todavía no la escribiste."}</span></div>
          <button type="button" className={s.btn} onClick={onOpenBranch}>Cambiar en Sucursal</button>
        </div>
        <label className={s.label}>Mensaje al pie (opcional)
          <input className={s.input} value={form.footer} maxLength={120} placeholder="Ej.: Gracias por tu compra." onChange={(e) => set({ footer: e.target.value })} />
        </label>
        <fieldset className={s.fieldsetPlain}>
          <legend className={s.labelText}>Formato para imprimir</legend>
          <div className={r.papers}>
            {PAPERS.map(([value, label]) => <label key={value}><input type="radio" name="receipt-paper" checked={form.paper === value} onChange={() => set({ paper: value })} />{label}</label>)}
          </div>
        </fieldset>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        <p role="status" className={saved ? `${s.notice} ${s.ok}` : r.empty}>{saved ? "Los datos quedaron guardados." : ""}</p>
        <div className={s.row}>
          <p className={`${s.help} ${s.grow}`}>Los comprobantes ya emitidos no cambian.</p>
          <button type="submit" className={s.btnPrimary} disabled={busy} aria-busy={busy}>{busy ? "Guardando…" : "Guardar datos"}</button>
        </div>
      </form>
      <section className={`${s.card} ${r.preview}`} aria-label="Vista previa">
        <h2 className={r.previewTitle}>Vista previa</h2>
        <SaleReceiptDocument key={data.store.logoUrl ?? ""} receipt={example(form, data)} paper={form.paper} className={form.paper === "LETTER" ? doc.small : doc.framed} />
      </section>
    </div>
  );
}
