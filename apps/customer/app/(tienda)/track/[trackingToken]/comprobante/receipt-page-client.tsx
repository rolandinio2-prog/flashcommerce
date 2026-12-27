"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { FlashApiError, getBuyerReceipt, issueBuyerReceipt, type SaleReceipt } from "../../../../../lib/flash-api";
import { formatMoney } from "../../../../../lib/money";
import { SaleReceiptDocument } from "../../../../_shared/sale-receipt-document";
import doc from "../../../../_shared/sale-receipt-document.module.css";
import { downloadSaleReceipt, saleReceiptFile } from "../../../../_shared/sale-receipt-pdf";
import { PAYMENT } from "../../../../_shared/sale-receipt-text";
import t from "../tracking-design.module.css";
import s from "./receipt.module.css";

/** Only what our API answered; a network error comes in English from the browser. */
const failure = (e: unknown, text: string) => (e instanceof FlashApiError && !e.message.startsWith("Flash API error") ? e.message : text);
const PAID_WITH: Record<string, string> = { QR: "pagado con QR", CASH: "pagado en efectivo", DRIVER_CASH: "pagado en efectivo" };

/**
 * The FastPay app is a WebView without file downloads: iPhone shares the PDF, Android copies the link
 * to open it in the browser. `null` while it is not known.
 */
type Way = "FILE" | "SHARE" | "LINK";
function deliveryWay(): Way {
  const app = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
  if (!app) return "FILE";
  const probe = new File(["x"], "x.pdf", { type: "application/pdf" });
  return navigator.canShare?.({ files: [probe] }) ? "SHARE" : "LINK";
}

/** CV2 «Comprobante» of the buyer (design/app/fastpay-app.pen: n8VCk, m0oH09). */
export default function ReceiptPageClient({ trackingToken }: { trackingToken: string }) {
  const [receipt, setReceipt] = useState<SaleReceipt | null>(null);
  const [name, setName] = useState("");
  const [document, setDocument] = useState("");
  const [failed, setFailed] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [way, setWay] = useState<Way>("FILE");
  const [created, setCreated] = useState(false);
  const lock = useRef(false);
  // iPhone opens the share sheet only right after the tap: the PDF is ready before.
  const file = useRef<Promise<File> | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const back = `/track/${encodeURIComponent(trackingToken)}`;

  useEffect(() => {
    const abort = new AbortController();
    getBuyerReceipt(trackingToken, abort.signal).then(
      (data) => { if (abort.signal.aborted) return; setWay(deliveryWay()); setReceipt(data); setFailed(""); setName(data.customer.name ?? ""); },
      (e) => { if (!abort.signal.aborted) setFailed(failure(e, "No pudimos cargar el comprobante. Revisa tu conexión y vuelve a intentarlo.")); },
    );
    return () => abort.abort();
  }, [trackingToken, retry]);
  useEffect(() => {
    file.current = way === "SHARE" && receipt?.number ? saleReceiptFile(receipt) : null;
    file.current?.catch(() => undefined);
  }, [way, receipt]);
  // The form is gone after creating it: the title takes the focus.
  useEffect(() => { if (created) title.current?.focus(); }, [created]);

  async function act(action: () => Promise<void>, text: string) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(""); setDone("");
    try { await action(); } catch (e) { setError(failure(e, text)); } finally { lock.current = false; setBusy(false); }
  }
  const create = (event: FormEvent) => {
    event.preventDefault();
    void act(async () => {
      setReceipt(await issueBuyerReceipt(trackingToken, { customerName: name.trim(), customerDocument: document.trim() }));
      setCreated(true); window.scrollTo({ top: 0 });
    }, "No pudimos crear el comprobante. Revisa tu conexión y vuelve a intentarlo.");
  };
  const deliver = (ready: SaleReceipt) => act(async () => {
    if (way === "LINK") { await navigator.clipboard.writeText(window.location.href); setDone("Enlace copiado. Ábrelo en tu navegador para descargar el PDF."); return; }
    if (way === "FILE") { await downloadSaleReceipt(ready); return; }
    // Closing the share sheet is not an error.
    try { await navigator.share({ files: [await (file.current ?? saleReceiptFile(ready))] }); } catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) throw e; }
  }, way === "LINK" ? "No pudimos copiar el enlace. Vuelve a intentarlo." : "No pudimos preparar el PDF. Vuelve a intentarlo.");

  const problem = error && <p role="alert" className={s.alert}>{error}</p>;
  return <main className={`${t.page} ${t.v3} ${s.page}`}><div className={t.shell}>
    <header className={s.head}>
      <Link href={back} className={s.back} aria-label="Volver al pedido"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 19-7-7 7-7M19 12H5" /></svg></Link>
      <h1 ref={title} tabIndex={-1}>Comprobante de venta</h1>
    </header>
    <div className={s.content}>
      {failed ? <><p role="alert" className={s.alert}>{failed}</p><button type="button" className={s.quiet} onClick={() => { title.current?.focus(); setFailed(""); setRetry((n) => n + 1); }}>Reintentar</button></>
        : !receipt ? <p role="status" className={s.help}>Cargando el comprobante…</p>
        : receipt.number ? <>
          <button type="button" className={s.main} aria-busy={busy} onClick={() => void deliver(receipt)}>
            {way !== "LINK" && <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V3M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5" /></svg>}
            {busy ? "Preparando…" : way === "LINK" ? "Copiar enlace del comprobante" : "Descargar PDF"}</button>
          {way === "LINK" && !done && <p className={s.help}>La app no puede guardar el PDF. Copia el enlace y ábrelo en tu navegador para descargarlo.</p>}
          <p role="status" className={done ? s.ok : s.quietStatus}>{done}</p>
          {problem}
          <SaleReceiptDocument receipt={receipt} paper="ROLL_80" className={`${doc.framed} ${doc.wide}`} />
          <p className={s.help}>Cualquiera que tenga el enlace de tu pedido puede ver este comprobante.</p>
        </>
        : !receipt.ready || receipt.cancelled ? <p className={s.alert}>{receipt.cancelled ? "Este pedido se canceló sin comprobante: ya no se puede crear." : "La tienda todavía no puede dar comprobantes. Consúltale directamente."}</p>
        : <form className={s.form} onSubmit={create}>
          <div className={s.summary}><div><strong>{receipt.store.name}</strong><span>Pedido #{receipt.sale.orderNumber}, {PAID_WITH[receipt.sale.payment] ?? PAYMENT[receipt.sale.payment]}</span></div><b>{formatMoney(receipt.sale.total)}</b></div>
          <div><h2>¿A nombre de quién?</h2><p className={s.help}>No podrás cambiarlo después de crear el comprobante.</p></div>
          <label className={s.field}>Nombre o razón social (opcional)<input value={name} maxLength={120} autoComplete="name" readOnly={busy} onChange={(e) => setName(e.target.value)} /></label>
          <label className={s.field}>CI o NIT (opcional)<input value={document} maxLength={20} autoComplete="off" readOnly={busy} onChange={(e) => setDocument(e.target.value)} /></label>
          <p className={s.help}>Tu nombre y tu CI o NIT salen en el comprobante. Los ve la tienda y cualquiera que tenga el enlace de tu pedido.</p>
          {problem}
          <button type="submit" className={s.main} aria-busy={busy}>{busy ? "Creando…" : "Crear comprobante"}</button>
        </form>}
    </div>
  </div></main>;
}
