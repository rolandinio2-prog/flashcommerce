"use client";
import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../../../lib/flash-api';
import { formatMoney } from '../../../../lib/money';
import s from './ops-w2.module.css';

export type ClosingPreview = {
  date: string; expectedCash: string; snapshotHash: string; canClose: boolean; blocked: boolean; future: boolean;
  closing: { expectedCash: string; countedCash: string; difference: string; note: string; actorCode: string; closedAt: string } | null;
  changedAfterClosing: boolean; cashChangeAfterClosing: string;
};

const AMOUNT = /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/;

/**
 * W2b «Cerrar caja» (design i7bFQ, oPucG): a blind count first, then the expected cash and the difference.
 * Desvío: the count leaves the change fund aside, because the closing compares only the cash of the sales.
 */
export default function OpsCajaCloseDialog({ preview: livePreview, onCancel, onClosed }: { preview: ClosingPreview; onCancel: () => void; onClosed: () => void }) {
  // The numbers the cashier counts against stay fixed while the dialog is open.
  const [preview] = useState(livePreview);
  const [step, setStep] = useState<1 | 2>(1);
  const [uncertain, setUncertain] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const requestId = useRef(crypto.randomUUID());
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => { if (step === 1) first.current?.focus(); else title.current?.focus(); }, [step]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  const valid = AMOUNT.test(counted);
  const expected = Number(preview.expectedCash);
  const difference = valid ? Math.round((Number(counted) - expected) * 100) / 100 : 0;
  const needsNote = difference !== 0;
  const canSubmit = !busy && !uncertain && (!needsNote || note.trim().length >= 5);

  async function close() {
    if (lock.current || !canSubmit) return;
    lock.current = true; setBusy(true); setError('');
    try {
      await apiRequest('/api/v1/ops/payments/closing', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: preview.date, snapshotHash: preview.snapshotHash, requestId: requestId.current, countedCash: counted, note: note.trim() }) });
      onClosed();
    } catch {
      // A money action is never repeated on its own after an uncertain answer.
      setUncertain(true);
      setError('No pudimos confirmar el cierre. Cierra esta ventana y revisa el estado de la caja antes de intentarlo otra vez.');
    } finally { lock.current = false; setBusy(false); }
  }

  return <div className={s.veil} role="presentation">
    <div className={s.dialog} role="dialog" aria-modal="true" aria-labelledby="caja-close-title">
      <p className={s.dialogStep}>Paso {step} de 2</p>
      {step === 1 ? <>
        <h2 id="caja-close-title" tabIndex={-1} ref={title} className={s.dialogTitle}>¿Cuánto efectivo hay en la caja?</h2>
        <p className={s.dialogHelp}>Cuenta el efectivo de las ventas de hoy y deja aparte el fondo de cambio. Después de contar verás cuánto debería haber.</p>
        <label className={s.fieldLabel}>Efectivo contado
          <span className={s.moneyField}><span>Bs</span>
            <input ref={first} inputMode="decimal" autoComplete="off" value={counted} onChange={event => setCounted(event.target.value.replace(',', '.'))}
              onKeyDown={event => { if (event.key === 'Enter' && valid) setStep(2); }} aria-invalid={Boolean(counted) && !valid} aria-describedby={counted && !valid ? 'caja-count-help' : undefined} /></span>
        </label>
        {counted && !valid && <p id="caja-count-help" className={s.dialogError}>Escribe el monto con números, por ejemplo 320 o 320.50.</p>}
        <div className={s.dialogActions}>
          <button type="button" className={s.secondaryButton} onClick={onCancel}>Cancelar</button>
          <button type="button" className={s.primaryButton} disabled={!valid} onClick={() => setStep(2)}>Ver resultado</button>
        </div>
      </> : <>
        <h2 id="caja-close-title" tabIndex={-1} ref={title} className={s.dialogTitle}>Resultado del conteo</h2>
        <dl className={s.accounts}>
          <div><dt>Cobros en efectivo de hoy</dt><dd>{formatMoney(expected, 'BOB')}</dd></div>
          <div><dt>Contaste</dt><dd>{formatMoney(Number(counted), 'BOB')}</dd></div>
        </dl>
        <div className={s.difference} data-ok={!needsNote} role="status">
          <span>{difference === 0 ? 'Coincide' : difference < 0 ? 'Faltan' : 'Sobran'}</span>
          {difference !== 0 && <strong>{formatMoney(Math.abs(difference), 'BOB')}</strong>}
        </div>
        {needsNote && <label className={s.fieldLabel}>Explica la diferencia
          <textarea className={s.textArea} maxLength={500} value={note} disabled={busy} onChange={event => setNote(event.target.value)}
            placeholder="Di qué pasó, por ejemplo: di cambio de más en una venta." />
          <span className={s.figureDetail}>Hace falta una explicación porque el conteo no coincide.</span>
        </label>}
        <p className={s.figureDetail}>El cierre queda guardado y no se puede editar.</p>
        {error && <p role="alert" className={s.dialogError}>{error}</p>}
        <div className={s.dialogActions}>
          <button type="button" className={s.secondaryButton} disabled={busy || uncertain} onClick={() => { setStep(1); setError(''); }}>Volver a contar</button>
          <button type="button" className={s.primaryButton} disabled={!canSubmit} aria-busy={busy} onClick={() => void close()}>{busy ? 'Cerrando…' : 'Cerrar caja'}</button>
        </div>
      </>}
    </div>
  </div>;
}
