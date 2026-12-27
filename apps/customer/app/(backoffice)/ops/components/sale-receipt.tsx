"use client";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { FlashApiError, getSaleReceipt, issueSaleReceipt, type SaleReceipt } from '../../../../lib/flash-api';
import { formatMoney } from '../../../../lib/money';
import { SaleReceiptDocument } from '../../../_shared/sale-receipt-document';
import doc from '../../../_shared/sale-receipt-document.module.css';
import { downloadSaleReceipt } from '../../../_shared/sale-receipt-pdf';
import w2 from './ops-w2.module.css';
import s from './sale-receipt.module.css';

const failure = (e: unknown, text: string) => (e instanceof FlashApiError && !e.message.startsWith('Flash API error') ? e.message : text);

/** Prints only the receipt, on a page of its own size. */
function PrintJob({ receipt, onDone }: { receipt: SaleReceipt; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    let live = true;
    const page = document.createElement('style');
    const finish = () => { if (live) done.current(); };
    void (async () => {
      await Promise.all([document.fonts.ready, ...[...node.querySelectorAll('img')].map(image => image.decode().catch(() => undefined))]);
      // A logo that failed becomes the initials in the next paint.
      await new Promise(next => setTimeout(next, 50));
      if (!live) return;
      const height = Math.ceil((node.getBoundingClientRect().height * 25.4) / 96) + 2;
      page.textContent = `@page{${receipt.paper === 'LETTER' ? 'size:letter;margin:15mm' : `size:80mm ${height}mm;margin:0`}}@media print{html,body{background:white!important;height:auto!important;min-height:0!important}body>*:not([data-print-receipt]){display:none!important}}`;
      document.head.append(page);
      window.addEventListener('afterprint', finish, { once: true });
      window.print();
    })();
    return () => { live = false; page.remove(); window.removeEventListener('afterprint', finish); };
  }, [receipt]);
  return createPortal(<div ref={root} className={s.print} data-print-receipt="" aria-hidden="true"><SaleReceiptDocument receipt={receipt} paper={receipt.paper} className={doc.print} /></div>, document.body);
}

/** Reads the receipt of a sale, takes the customer's data while it is not issued, and issues it on the first print or download. */
function useSaleReceipt(orderId: string) {
  const [receipt, setReceipt] = useState<SaleReceipt | null>(null);
  const [name, setName] = useState('');
  const [document, setDocument] = useState('');
  const [busy, setBusy] = useState<'' | 'PRINT' | 'FILE'>('');
  const [error, setError] = useState('');
  const [failed, setFailed] = useState('');
  const [retry, setRetry] = useState(0);
  const [printing, setPrinting] = useState<SaleReceipt | null>(null);
  const lock = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    getSaleReceipt(orderId, abort.signal).then(
      data => { if (abort.signal.aborted) return; setReceipt(data); setFailed(''); setName(data.customer.name ?? ''); setDocument(data.customer.document ?? ''); },
      e => { if (!abort.signal.aborted) setFailed(failure(e, 'No pudimos cargar el comprobante. Revisa tu conexión y vuelve a intentarlo.')); },
    );
    return () => abort.abort();
  }, [orderId, retry]);

  async function run(action: 'PRINT' | 'FILE') {
    if (lock.current || !receipt) return;
    lock.current = true; setBusy(action); setError('');
    try {
      let ready = receipt;
      if (!ready.number) { ready = await issueSaleReceipt(orderId, { customerName: name.trim(), customerDocument: document.trim() }); setReceipt(ready); }
      if (action === 'PRINT') setPrinting({ ...ready });
      else await downloadSaleReceipt(ready);
    } catch (e) {
      setError(failure(e, action === 'PRINT' ? 'No pudimos imprimir el comprobante. Vuelve a intentarlo.' : 'No pudimos preparar el PDF. Vuelve a intentarlo.'));
    } finally { lock.current = false; setBusy(''); }
  }
  const stopPrinting = useCallback(() => setPrinting(null), []);

  return {
    receipt, name, setName, document, setDocument, busy, error, failed, run,
    reload: () => { setFailed(''); setRetry(value => value + 1); },
    shown: receipt && !receipt.number ? { ...receipt, customer: { name: name.trim() || null, document: document.trim() || null } } : receipt,
    canIssue: !!receipt && (!!receipt.number || (receipt.ready && !receipt.cancelled)),
    printJob: printing && <PrintJob receipt={printing} onDone={stopPrinting} />,
  };
}
type Receipt = ReturnType<typeof useSaleReceipt>;

function CustomerFields({ data }: { data: Receipt }) {
  if (!data.receipt || data.receipt.number || !data.canIssue) return null;
  return <div className={s.customer} role="group" aria-labelledby="receipt-customer">
    <div><h3 id="receipt-customer">Datos del cliente</h3><p className={s.help}>Son opcionales. No podrás cambiarlos después de imprimir el comprobante.</p></div>
    <div className={s.fields}>
      <label className={s.field}>Nombre o razón social (opcional)<input value={data.name} maxLength={120} autoComplete="off" disabled={data.busy !== ''} onChange={event => data.setName(event.target.value)} /></label>
      <label className={s.field}>CI o NIT (opcional)<input value={data.document} maxLength={20} autoComplete="off" disabled={data.busy !== ''} onChange={event => data.setDocument(event.target.value)} /></label>
    </div>
  </div>;
}

function Problems({ data, canSetUp, onRetry }: { data: Receipt; canSetUp: boolean; onRetry?: () => void }) {
  const { receipt } = data;
  return <>
    {data.failed && <div role="alert" className={s.alert}>{data.failed}<br /><button type="button" className={w2.secondaryButton} style={{ marginTop: 8 }} onClick={() => { onRetry?.(); data.reload(); }}>Reintentar</button></div>}
    {receipt && !receipt.ready && <div className={s.alert}>
      {canSetUp ? <>Completa la razón social y el NIT para poder emitir comprobantes.<a href="/admin?section=receipt">Completar los datos</a></> : 'Faltan la razón social y el NIT de la tienda. Quien la administra los completa en Administración, en «Comprobante».'}
    </div>}
    {receipt && !receipt.number && receipt.cancelled && <p className={s.alert}>Este pedido se canceló sin comprobante: ya no se puede emitir.</p>}
    {data.error && <p role="alert" className={s.alert}>{data.error}</p>}
  </>;
}

/** «Caja, venta cobrada» (design/web/fastpay-web.pen: pBoDZ): what follows a paid counter sale. */
export function OpsSaleDone({ titleRef, orderId, orderNumber, total, change, canSetUp, busy, onNext }: { titleRef?: Ref<HTMLHeadingElement>; orderId: string; orderNumber: string; total: number; change: number | null; canSetUp: boolean; busy: boolean; onNext: () => void }) {
  const data = useSaleReceipt(orderId);
  const { receipt } = data;
  const back = change ?? (receipt?.sale.payment === 'CASH' ? receipt.sale.change : null);
  const how = receipt ? (receipt.sale.payment === 'QR' ? ' con QR' : ' en efectivo') : '';
  return <div className={s.sold}>
    <div className={s.card}>
      <div className={s.paid}><h3 ref={titleRef} tabIndex={-1} aria-describedby="sale-done-detail">Pago confirmado</h3><p id="sale-done-detail">Pedido #{orderNumber}, {formatMoney(total)}{how}.{back ? ` Entrega ${formatMoney(back)} de cambio.` : ''}</p></div>
      <Problems data={data} canSetUp={canSetUp} />
      <CustomerFields data={data} />
      {receipt?.number && <p className={s.previewTitle} role="status">Comprobante N.º {receipt.number}</p>}
      <div className={s.actions}>
        <button type="button" className={`${w2.secondaryButton} ${s.side}`} disabled={busy || data.busy !== ''} onClick={onNext}>Empezar otra venta</button>
        <button type="button" className={`${w2.primaryButton} ${s.main}`} disabled={!data.canIssue} aria-busy={data.busy === 'PRINT'} onClick={() => void data.run('PRINT')}>{data.busy === 'PRINT' ? 'Preparando…' : receipt?.number ? 'Reimprimir' : 'Imprimir comprobante'}</button>
      </div>
    </div>
    <section className={`${s.card} ${s.preview}`} aria-label="Vista previa">
      <h3 className={s.previewTitle}>Vista previa</h3>
      {data.shown ? <SaleReceiptDocument receipt={data.shown} paper="ROLL_80" className={doc.framed} /> : !data.failed && <p className={s.help}>Cargando…</p>}
    </section>
    {data.printJob}
  </div>;
}

/** «Caja, ventas, ver comprobante» (design/web/fastpay-web.pen: az1Gz). */
export function OpsReceiptPanel({ orderId, orderNumber, canSetUp, onClose }: { orderId: string; orderNumber: string; canSetUp: boolean; onClose: () => void }) {
  const data = useSaleReceipt(orderId);
  const { receipt } = data;
  const panel = useRef<HTMLElement>(null);
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') { onClose(); return; }
    if (event.key !== 'Tab') return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), [tabindex="0"]')];
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  return <div className={w2.scrim} onKeyDown={keys} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={panel} tabIndex={-1} className={s.panel} role="dialog" aria-modal="true" aria-labelledby="receipt-panel-title">
      <div className={s.panelHead}>
        <div><h2 id="receipt-panel-title">{receipt?.number ? `Comprobante N.º ${receipt.number}` : 'Comprobante'}</h2>
          <p>Pedido #{orderNumber}{receipt ? (receipt.issuedAt ? `, emitido el ${receipt.issuedAt}` : ', sin emitir') : ''}</p></div>
        <button type="button" className={w2.panelClose} onClick={onClose} aria-label="Cerrar el comprobante" autoFocus><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg></button>
      </div>
      <div className={s.panelBody} role="region" aria-label="Contenido del comprobante" tabIndex={0}>
        <Problems data={data} canSetUp={canSetUp} onRetry={() => panel.current?.focus()} />
        <CustomerFields data={data} />
        {data.shown ? <div className={s.sheet}><SaleReceiptDocument receipt={data.shown} paper="ROLL_80" /></div> : !data.failed && <p className={s.help}>Cargando el comprobante…</p>}
      </div>
      <div className={s.panelFoot}><div className={s.actions}>
        <button type="button" className={w2.secondaryButton} disabled={!data.canIssue} aria-busy={data.busy === 'FILE'} onClick={() => void data.run('FILE')}>{data.busy === 'FILE' ? 'Preparando…' : 'Descargar PDF'}</button>
        <button type="button" className={w2.primaryButton} disabled={!data.canIssue} aria-busy={data.busy === 'PRINT'} onClick={() => void data.run('PRINT')}>{data.busy === 'PRINT' ? 'Preparando…' : receipt?.number ? 'Reimprimir' : 'Imprimir'}</button>
      </div></div>
    </section>
    {data.printJob}
  </div>;
}
