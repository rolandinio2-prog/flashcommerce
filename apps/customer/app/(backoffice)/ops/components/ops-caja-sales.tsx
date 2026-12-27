"use client";
import { useEffect, useRef, useState } from 'react';
import { getSalesReport, type SaleRecord, type SalesReport } from '../../../../lib/flash-api';
import { formatMoney } from '../../../../lib/money';
import { downloadXlsx } from '../../../../lib/xlsx';
import { cajaToday } from './ops-caja-summary';
import { OpsReceiptPanel } from './sale-receipt';
import { FULFILLMENT, ORIGIN } from '../../../_shared/sale-receipt-text';
import w2 from './ops-w2.module.css';
import s from './ops-caja-sales.module.css';

// The report tells where the cash went; the receipt has its own shorter words.
const PAYMENT: Record<string, string> = { QR: 'QR', CASH: 'Efectivo en Caja', DRIVER_CASH: 'Efectivo al repartidor' };
const RANGES = [['TODAY', 'Hoy'], ['YESTERDAY', 'Ayer'], ['WEEK', '7 días'], ['MONTH', 'Este mes'], ['CUSTOM', 'Elegir fechas']] as const;
type Range = (typeof RANGES)[number][0];
const NO_FILTERS = { payment: '', fulfillment: '', origin: '' };

const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const shortDay = (day: string) => new Intl.DateTimeFormat('es-BO', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${day}T00:00:00Z`)).replace('.', '').replace(/ de /g, ' ').replace('-', ' ');
/** «del 1 al 26 de dic», «del 28 nov al 4 dic». */
const span = (from: string, to: string) => from.slice(0, 7) === to.slice(0, 7)
  ? `del ${Number(from.slice(8))} al ${shortDay(to).replace(' ', ' de ')}`
  : `del ${shortDay(from)} al ${shortDay(to)}`;
const sales = (n: number) => `${n} ${n === 1 ? 'venta' : 'ventas'}`;
const products = (sale: SaleRecord) => sale.items.map(item => `${item.quantity} ${item.name}`).join(', ');

function period(range: Range, today: string, from: string, to: string): [string, string] {
  if (range === 'YESTERDAY') return [addDays(today, -1), addDays(today, -1)];
  if (range === 'WEEK') return [addDays(today, -6), today];
  if (range === 'MONTH') return [`${today.slice(0, 7)}-01`, today];
  return range === 'CUSTOM' ? [from, to] : [today, today];
}

/** R1 «Ventas» in Caja (design/web/fastpay-web.pen: Y0YvNg, rEy5x, dXeq7, ZAoOO). */
export default function OpsCajaSales({ revision, live, tables, courier, canSetUp }: { canSetUp: boolean; revision: number; live: boolean; tables: boolean; courier: boolean }) {
  const [today] = useState(cajaToday);
  const [range, setRange] = useState<Range>('TODAY');
  const [custom, setCustom] = useState({ from: today, to: today });
  const [filters, setFilters] = useState(NO_FILTERS);
  const [report, setReport] = useState<{ key: string; data: SalesReport } | null>(null);
  const [error, setError] = useState<{ key: string; text: string } | null>(null);
  const [notice, setNotice] = useState<{ at: 'MORE' | 'FILE'; text: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState<'' | 'MORE' | 'FILE'>('');
  const [receipt, setReceipt] = useState<SaleRecord | null>(null);
  const receiptButton = useRef<HTMLButtonElement | null>(null);
  const current = useRef('');
  // The pressed button may disappear: these keep the keyboard where the person was.
  const section = useRef<HTMLElement>(null);
  const firstFilter = useRef<HTMLSelectElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const [from, to] = period(range, today, custom.from, custom.to);
  const dateError = !from || !to ? 'Elige las dos fechas.'
    : from > to ? 'La fecha «Desde» no puede ser posterior a «Hasta».'
      : addDays(from, 365) < to ? 'Elige un periodo de un año como máximo.' : '';
  const wrongDates = dateError !== '';
  const query = { from, to, ...filters };
  const key = JSON.stringify([query, revision, retry]);
  const filtered = Object.values(filters).some(Boolean);

  useEffect(() => {
    current.current = key;
    if (wrongDates) return;
    const abort = new AbortController();
    const [wanted] = JSON.parse(key) as [typeof query];
    getSalesReport(wanted, abort.signal).then(
      data => { if (!abort.signal.aborted) { setReport({ key, data }); setError(null); setNotice(null); } },
      () => { if (!abort.signal.aborted) setError({ key, text: 'No pudimos cargar las ventas. Revisa tu conexión y vuelve a intentarlo.' }); },
    );
    return () => abort.abort();
  }, [key, wrongDates]);

  async function more() {
    if (!report || busy) return;
    setBusy('MORE'); setNotice(null);
    try {
      const next = await getSalesReport({ ...query, offset: report.data.sales.length });
      // A sale paid meanwhile moves the list one place: never show the same order twice.
      const known = new Set(report.data.sales.map(sale => sale.id));
      if (current.current !== key) return;
      if (!next.hasMore) list.current?.focus();
      setReport({ key, data: { ...next, sales: [...report.data.sales, ...next.sales.filter(sale => !known.has(sale.id))] } });
    } catch { setNotice({ at: 'MORE', text: 'No pudimos cargar más ventas. Vuelve a intentarlo.' }); } finally { setBusy(''); }
  }

  async function download() {
    if (busy) return;
    setBusy('FILE'); setNotice(null);
    try {
      const all = await getSalesReport({ ...query, all: true });
      downloadXlsx(from === to ? `ventas-${from}.xlsx` : `ventas-${from}-a-${to}.xlsx`, 'Ventas', [
        ['Fecha', 'Hora', 'Pedido', 'Productos', 'Origen', 'Vendió', 'Entrega', 'Pago', 'Envío (Bs)', 'Devuelto (Bs)', 'Total (Bs)', 'Estado'],
        ...all.sales.map(sale => [sale.day, sale.time, Number(sale.orderNumber), products(sale), ORIGIN[sale.origin] ?? sale.origin, sale.seller ?? '',
          FULFILLMENT[sale.fulfillment] ?? sale.fulfillment, PAYMENT[sale.payment] ?? sale.payment, sale.deliveryFee, sale.refunded, sale.amount, sale.cancelled ? 'Cancelado' : '']),
      ], [12, 8, 10, 44, 18, 16, 18, 24, 12, 14, 12, 12]);
      if (all.hasMore) setNotice({ at: 'FILE', text: `El archivo tiene las ${all.sales.length} ventas más recientes de ${all.total.count}. Elige menos días para descargar el resto.` });
    } catch { setNotice({ at: 'FILE', text: 'No pudimos preparar el archivo. Vuelve a intentarlo.' }); } finally { setBusy(''); }
  }

  const failed = error?.key === key ? error.text : '';
  const loading = !wrongDates && !failed && report?.key !== key;
  const data = wrongDates || failed ? null : report?.data ?? null;
  const oneDay = data ? data.from === data.to : true;
  const when = !data ? '' : !oneDay ? span(data.from, data.to) : data.from === today ? 'hoy' : data.from === addDays(today, -1) ? 'ayer' : `el ${shortDay(data.from)}`;
  const origins = Object.entries(ORIGIN).filter(([code]) => (code !== 'LIVE' || live) && (code !== 'TABLE' || tables) && (code !== 'COURIER' || courier));

  const select = (name: keyof typeof NO_FILTERS, label: string, all: string, options: [string, string][]) => (
    <label className={s.filter}>{label}
      <select ref={name === 'payment' ? firstFilter : undefined} value={filters[name]} data-active={filters[name] ? 'true' : undefined} onChange={event => setFilters({ ...filters, [name]: event.target.value })}>
        <option value="">{all}</option>
        {options.map(([code, text]) => <option key={code} value={code}>{text}</option>)}
      </select>
    </label>
  );

  return <section ref={section} tabIndex={-1} className={s.sales} aria-label="Ventas" aria-busy={loading}>
    <div className={s.bar}>
      <div className={s.ranges} role="group" aria-label="Fechas">
        {RANGES.map(([code, label]) => <button key={code} type="button" aria-pressed={range === code} onClick={() => setRange(code)}>{label}</button>)}
      </div>
      {data && data.total.count > 0 && <button type="button" className={`${w2.secondaryButton} ${s.download}`} aria-label="Descargar para Excel" disabled={busy !== '' || loading} aria-busy={busy === 'FILE'} onClick={() => void download()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 5-5m-5 5-5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" /></svg>
        <span>{busy === 'FILE' ? 'Preparando…' : <>Descargar<span className={s.wide}> para Excel</span></>}</span>
      </button>}
    </div>
    {notice?.at === 'FILE' && <p role="alert" className={w2.dialogError}>{notice.text}</p>}
    {range === 'CUSTOM' && <div className={s.filters}>
      <label className={s.filter}>Desde<input type="date" value={custom.from} max={today} aria-invalid={wrongDates && (!from || !!to)} aria-describedby={wrongDates ? 'ventas-fechas-error' : undefined} onChange={event => setCustom({ ...custom, from: event.target.value })} /></label>
      <label className={s.filter}>Hasta<input type="date" value={custom.to} max={today} aria-invalid={wrongDates && (!to || !!from)} aria-describedby={wrongDates ? 'ventas-fechas-error' : undefined} onChange={event => setCustom({ ...custom, to: event.target.value })} /></label>
    </div>}
    {wrongDates && <p id="ventas-fechas-error" role="alert" className={w2.dialogError}>{dateError}</p>}

    {data && data.total.count > 0 && <div className={s.summary} data-loading={loading ? 'true' : undefined}>
      <div className={s.card}>
        <h2>Total vendido</h2>
        <strong className={s.total}>{formatMoney(data.total.amount)}</strong>
        <span className={s.detail}>{sales(data.total.count)}, {when}</span>
        {data.total.refundedCount > 0 && <span className={s.refund}>Devuelto: {formatMoney(data.total.refunded)} en {sales(data.total.refundedCount)}</span>}
      </div>
      {([['Por forma de pago', data.byPayment, PAYMENT], ['Por tipo de entrega', data.byFulfillment, FULFILLMENT]] as const).map(([title, rows, labels]) => <div key={title} className={s.card}>
        <h2>{title}</h2>
        <dl>{rows.map(row => <div key={row.code}><dt>{labels[row.code] ?? row.code}, {sales(row.count)}</dt><dd>{formatMoney(row.amount)}</dd></div>)}</dl>
      </div>)}
    </div>}

    <div className={s.filters}>
      {select('payment', 'Pago', 'Todos', Object.entries(PAYMENT))}
      {select('fulfillment', 'Entrega', 'Todas', Object.entries(FULFILLMENT))}
      {select('origin', 'Origen', 'Todos', origins)}
      {filtered && <button type="button" className={s.clear} onClick={() => { setFilters(NO_FILTERS); firstFilter.current?.focus(); }}>Quitar filtros</button>}
    </div>

    <p role="status" className={s.hidden}>{loading ? 'Cargando ventas' : !data ? '' : data.hasMore ? `Mostrando ${data.sales.length} de ${sales(data.total.count)}` : sales(data.total.count)}</p>
    {failed && <div className={s.empty}><p role="alert" className={s.emptyTitle}>{failed}</p><button type="button" className={w2.secondaryButton} onClick={() => { setRetry(value => value + 1); section.current?.focus(); }}>Reintentar</button></div>}
    {loading && !data && <p className={w2.subtitle}>Cargando ventas…</p>}

    {data && data.total.count === 0 && <div className={s.empty}>
      <p className={s.emptyTitle}>{filtered ? 'No hay ventas con estos filtros' : 'No hay ventas en estas fechas'}</p>
      <p>{filtered ? 'Prueba con otras fechas o quita los filtros.' : 'Las ventas aparecen aquí cuando se confirma el pago. Prueba con otras fechas.'}</p>
    </div>}

    {data && data.sales.length > 0 && <>
      <div ref={list} className={s.tableWrap} role="region" aria-label="Listado de ventas" tabIndex={0} data-loading={loading ? 'true' : undefined}>
        <table className={s.table} role="table">
          <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">{oneDay ? 'Hora' : 'Fecha'}</th><th role="columnheader" scope="col">Pedido</th><th role="columnheader" scope="col">Origen</th><th role="columnheader" scope="col">Entrega</th><th role="columnheader" scope="col">Pago</th><th role="columnheader" scope="col" className={s.amount}>Total</th><th role="columnheader" scope="col">Comprobante</th></tr></thead>
          <tbody role="rowgroup">{data.sales.map(sale => <tr key={sale.id} role="row">
            <td role="cell" className={s.when}>{!oneDay && <span>{shortDay(sale.day)}</span>}<span>{sale.time}</span></td>
            <th role="rowheader" scope="row" className={s.order}><strong>#{sale.orderNumber}</strong><small>{products(sale)}</small></th>
            <td role="cell" className={s.origin}>{ORIGIN[sale.origin] ?? sale.origin}{sale.seller && <small>Vendió {sale.seller}.</small>}{sale.origin === 'TABLE' && sale.tableCode && <small>Mesa {sale.tableCode}</small>}</td>
            <td role="cell" className={s.fulfillment}>{FULFILLMENT[sale.fulfillment] ?? sale.fulfillment}</td>
            <td role="cell" className={s.payment}>{sale.payment === 'QR' ? 'QR' : <>Efectivo<small>{sale.payment === 'DRIVER_CASH' ? 'Al repartidor' : 'En Caja'}</small></>}</td>
            <td role="cell" className={s.amount}><strong>{formatMoney(sale.amount)}</strong>
              {sale.deliveryFee > 0 && <small>Envío {formatMoney(sale.deliveryFee)}</small>}
              {sale.refunded > 0 ? <small className={s.refund}>Devuelto {formatMoney(sale.refunded)}</small> : sale.cancelled && <small className={s.refund}>Cancelado, falta devolver</small>}</td>
            <td role="cell" className={s.receipt}>{sale.origin !== 'COURIER' && <button type="button" className={w2.secondaryButton} aria-label={`Ver el comprobante del pedido #${sale.orderNumber}`} onClick={event => { receiptButton.current = event.currentTarget; setReceipt(sale); }}>Ver<span className={s.phone}> comprobante</span></button>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {notice?.at === 'MORE' && <p role="alert" className={w2.dialogError}>{notice.text}</p>}
      {data.hasMore && <button type="button" className={w2.secondaryButton} disabled={busy !== '' || loading} aria-busy={busy === 'MORE'} onClick={() => void more()}>{busy === 'MORE' ? 'Cargando…' : 'Ver más ventas'}</button>}
      <p className={s.note}>El total incluye el envío cuando el cliente lo pagó.<br />El efectivo que cobra el repartidor no entra en el efectivo esperado de la caja.</p>
    </>}
    {receipt && <OpsReceiptPanel orderId={receipt.id} orderNumber={receipt.orderNumber} canSetUp={canSetUp} onClose={() => { setReceipt(null); receiptButton.current?.focus(); }} />}
  </section>;
}
