"use client";
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { apiRequest, getCashSummary, reconcileCashSummaryOrder, type CashSummary } from '../../../../lib/flash-api';
import { formatMoney } from '../../../../lib/money';
import OpsCajaCloseDialog, { type ClosingPreview } from './ops-caja-close-dialog';
import { NavIcon } from './ops-strip';
import s from './ops-w2.module.css';

/** Bolivia's calendar day, the one the cash summary and the daily closing use. */
export function cajaToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return ['year', 'month', 'day'].map(type => parts.find(p => p.type === type)?.value).join('-');
}
const longDate = (now = new Date()) => {
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-BO', { timeZone: 'America/La_Paz', ...o }).format(now);
  return `${part({ weekday: 'long' })} ${part({ day: 'numeric', month: 'long' })}`;
};
const total = (data: CashSummary | null, category: string) => {
  const rows = data?.totals.filter(row => row.category === category && row.currency === 'BOB') ?? [];
  return { amount: rows.reduce((sum, row) => sum + Number(row.amount), 0), count: rows.reduce((sum, row) => sum + Number(row.count), 0) };
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * W2b «Caja» head (design w51WWY, R0aXM): «Cerrar caja», the tabs, today's figures and payments to review.
 * R1: the tabs stay under the title in the three sections; «Ventas» has its own figures.
 * Desvío: no change fund or movement list; the API does not keep them (design/web/PLAN.md, W2b).
 */
export default function OpsCajaSummary({ title, tabs, showFigures, revision, canReconcile, onChanged }: { /** The title of the page, with the day under it. */ title: (detail: string) => ReactNode; tabs: ReactNode; showFigures: boolean; revision: number; canReconcile: boolean; onChanged: () => void }) {
  const [date] = useState(cajaToday);
  const [summary, setSummary] = useState<CashSummary | null>(null);
  const [closing, setClosing] = useState<ClosingPreview | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);
  const [showReview, setShowReview] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      getCashSummary(date),
      apiRequest<ClosingPreview>('/api/v1/ops/payments/closing?date=' + encodeURIComponent(date), { cache: 'no-store' }),
    ]).then(([nextSummary, nextClosing]) => { if (active) { setSummary(nextSummary); setClosing(nextClosing); setError(''); } })
      .catch(() => { if (active) setError('No pudimos cargar el resumen de la caja. Revisa tu conexión y vuelve a intentarlo.'); });
    return () => { active = false; };
  }, [date, revision, reload]);

  async function reconcile(orderNumber: string) {
    if (!canReconcile || lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      await reconcileCashSummaryOrder(orderNumber);
      setMessage(`Consultamos el pago del pedido #${orderNumber} con el banco. Revisa su estado actualizado.`);
    } catch {
      setMessage(`No pudimos consultar el pago del pedido #${orderNumber}. Revisa su estado antes de intentarlo otra vez.`);
    } finally { lock.current = false; setBusy(false); setReload(value => value + 1); onChanged(); }
  }

  const cash = total(summary, 'LOCAL_CASH');
  const qr = total(summary, 'QR');
  // The driver has this money: it counts as a sale, like in «Ventas», but not as cash in the register.
  const driver = total(summary, 'DRIVER_CASH');
  const review = Number(summary?.reviewRequiredCount ?? 0);
  const closed = closing?.closing;
  const closedAt = closed ? new Date(closed.closedAt).toLocaleTimeString('es-BO', { timeZone: 'America/La_Paz', hour: '2-digit', minute: '2-digit' }) : '';

  return <>
    <div className={s.cajaHead}>
      <div>
        {title(`Hoy, ${longDate()}.`)}
        {closed && <p className={s.closedNote}>Cerraste la caja a las {closedAt}.</p>}
      </div>
      {closing && !closed && <button type="button" className={s.secondaryButton} disabled={!closing.canClose} onClick={() => setCloseOpen(true)}>Cerrar caja</button>}
    </div>
    {error && !summary && <p role="alert" className={`${s.dialogError} ${s.cajaNote}`}>{error}</p>}
    {closing && !closed && !closing.canClose && <p role="status" className={`${s.subtitle} ${s.cajaNote}`}>{closing.blocked ? `Para cerrar la caja, primero revisa los pagos pendientes${showFigures ? '' : ' en «Por cobrar»'}.` : 'Todavía no se puede cerrar la caja de hoy.'}</p>}
    {tabs}
    {showFigures && summary && <div className={s.cajaFigures}>
      <div className={s.figure}>
        <span className={s.figureLabel}>Efectivo esperado</span>
        <strong className={s.figureAmount}>{formatMoney(Number(closing?.expectedCash ?? cash.amount), 'BOB')}</strong>
        <span className={s.figureDetail}>{plural(cash.count, 'venta', 'ventas')}</span>
      </div>
      <div className={s.figure}>
        <span className={s.figureLabel}>Cobrado con QR</span>
        <strong className={s.figureAmount}>{formatMoney(qr.amount, 'BOB')}</strong>
        <span className={s.figureDetail}>{plural(qr.count, 'pago', 'pagos')}</span>
      </div>
      <div className={s.figure}>
        <span className={s.figureLabel}>Ventas de hoy</span>
        <strong className={s.figureAmount}>{formatMoney(cash.amount + qr.amount + driver.amount, 'BOB')}</strong>
        <span className={s.figureDetail}>{plural(cash.count + qr.count + driver.count, 'venta', 'ventas')}</span>
      </div>
      {review > 0 && <button type="button" className={s.figure} data-warn="true" aria-expanded={showReview} onClick={() => setShowReview(value => !value)}>
        <span className={s.figureLabel}>Por revisar</span>
        <strong className={s.figureAmount}>{review}</strong>
        <span className={s.figureDetail}>{review === 1 ? 'Un QR sin confirmar' : `${review} QR sin confirmar`}<NavIcon name="chevron" size={14} /></span>
      </button>}
    </div>}
    {message && <p role="status" className={s.subtitle}>{message}</p>}
    {showFigures && showReview && summary && review > 0 && <section className={s.reviewBox} aria-label="Pagos por revisar">
      <strong>Pagos por revisar</strong>
      <span className={s.figureDetail}>Pueden ser de otros días. No se marcan como pagados a mano: se consultan con el banco.</span>
      {summary.reviewRequired.map(row => <div key={row.orderNumber} className={s.reviewRow}>
        <span>Pedido #{row.orderNumber}, {formatMoney(Number(row.total), row.currency)}</span>
        {canReconcile && <button type="button" className={s.secondaryButton} disabled={busy} onClick={() => void reconcile(row.orderNumber)}>Consultar con el banco</button>}
      </div>)}
    </section>}
    {closeOpen && closing && <OpsCajaCloseDialog preview={closing} onCancel={() => setCloseOpen(false)}
      onClosed={() => { setCloseOpen(false); setReload(value => value + 1); onChanged(); }} />}
  </>;
}
