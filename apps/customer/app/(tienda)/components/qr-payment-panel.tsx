'use client';

import { useRef, useState } from 'react';
import QRCode from 'react-qr-code';

import type { PaymentAttempt } from '../../../lib/flash-api';
import { formatMoney } from '../../../lib/money';
import { saveQrImage } from '../../../lib/save-qr';
import { Icon } from './fp-icons';
import QrCountdown from './qr-countdown';
import styles from './qr-payment.module.css';

/**
 * T5 «Paga con QR» (design/web yc6So, GB5Qf): on a computer the QR is scanned with the phone; on a phone it is
 * saved and uploaded to the bank app, because a phone cannot scan its own screen.
 * Same states as before: generating, active QR, expired or not generated yet, waiting for review, error.
 */
export default function QrPaymentPanel({ payment, amount, currency, busy, active, expired, canGenerate, needsPhone, phone, onPhone, onGenerate, cashAvailable, onCash, needsReview, error, onExpire, over = null }: {
  payment: PaymentAttempt | null; amount: number; currency: string;
  busy: boolean; active: boolean; expired: boolean; canGenerate: boolean;
  needsPhone: boolean; phone: string; onPhone: (value: string) => void;
  onGenerate: () => void; cashAvailable: boolean; onCash: () => void;
  needsReview: boolean; error: string | null; onExpire: () => void;
  /** The order can no longer be paid (a hold whose time ended): what to do, instead of another QR. */
  over?: string | null;
}) {
  const qrBox = useRef<HTMLDivElement>(null);
  const expiredAt = payment?.expiresAt ? new Date(payment.expiresAt).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', hour12: false }) : null;

  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  async function qrImage() {
    if (payment?.qrContentType === 'IMAGE_BASE64' && payment.qrPayload)
      return `data:${payment.qrMimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png'};base64,${payment.qrPayload}`;
    const svg = qrBox.current?.querySelector('svg');
    if (!svg) throw new Error('No QR');
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 600;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, 600, 600);
    context.drawImage(image, 40, 40, 520, 520);
    return canvas.toDataURL('image/png');
  }

  async function saveQr() {
    if (saving) return;
    setSaving(true); setNotice(''); setFailed(false);
    try {
      const extension = payment?.qrMimeType === 'image/jpeg' ? 'jpg' : 'png';
      const saved = await saveQrImage(await qrImage(), `qr-pedido${payment?.externalReference ? `-${payment.externalReference}` : ''}.${extension}`);
      if (saved === 'DOWNLOADED') setNotice('Listo. El QR está en tus descargas.');
      if (saved === 'UNSUPPORTED') { setFailed(true); setNotice('Esta versión de la app no puede guardar el QR. Toma una captura de pantalla.'); }
    } catch {
      setFailed(true); setNotice('No pudimos guardar el QR. Toma una captura de pantalla.');
    } finally { setSaving(false); }
  }

  const showQr = active && Boolean(payment?.qrPayload);
  const step = (n: number, text: string) => <li key={n}><span aria-hidden="true">{n}</span>{text}</li>;

  return <div className={styles.panel}>
    <div className={styles.amount}>
      <span>Total a pagar</span>
      <strong>{formatMoney(payment?.amount ?? amount, payment?.currency ?? currency)}</strong>
    </div>

    <div className={styles.code}>
      {busy ? <div className={`${styles.qrBox} ${styles.qrMuted}`} role="status"><span className={styles.qrMessage}>Generando un QR seguro…</span></div>
        : showQr && payment ? <>
          <div className={styles.qrBox} ref={qrBox}>
            {payment.qrContentType === 'IMAGE_BASE64'
              ? <img src={`data:${payment.qrMimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png'};base64,${payment.qrPayload}`} alt="QR de pago BCP" width={296} height={296} />
              : <QRCode value={payment.qrPayload!} size={296} aria-label="QR de pago" />}
          </div>
          {payment.expiresAt && <QrCountdown createdAt={payment.createdAt} expiresAt={payment.expiresAt} onExpire={onExpire} />}
          <div>
            <button type="button" className={styles.save} aria-busy={saving} onClick={() => void saveQr()}><Icon name="download" />
              <span className={styles.onPhone}>Guardar QR</span><span className={styles.onComputer}>Descargar QR</span></button>
            <p role="status" className={failed ? styles.saveFailed : styles.saveNotice}>{notice}</p>
          </div>
        </>
        : <div className={`${styles.qrBox} ${styles.qrMuted}`}><Icon name={needsReview ? 'info' : expired ? 'timer' : 'qr'} size={28} />
          <span className={styles.qrMessage}>{needsReview ? 'Pago en revisión' : expired ? 'Este QR venció' : 'Todavía no hay un QR'}</span></div>}
    </div>

    <div className={styles.how}>
    {showQr && !busy && <>
      <ol className={`${styles.steps} ${styles.onPhone}`}>
        {step(1, 'Guarda el QR o toma una captura de pantalla')}
        {step(2, 'Abre la app de tu banco y súbelo en pagar con QR')}
        {step(3, 'Vuelve aquí para seguir tu pedido')}
      </ol>
      <ol className={`${styles.steps} ${styles.onComputer}`}>
        {step(1, 'Abre la app de tu banco en tu celular')}
        {step(2, 'Elige pagar con QR y escanea este código')}
        {step(3, 'Revisa el monto y confirma el pago')}
      </ol>
      <div className={styles.waiting}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 12a9 9 0 1 1-6.2-8.6" /></svg>
        <p><strong>Esperando tu pago</strong>Se confirma solo cuando el banco nos avisa.</p>
      </div>
      {payment?.externalReference && <p className={styles.reference}>Referencia {payment.externalReference}</p>}
    </>}

    {canGenerate && !over && <>
      {expired ? <>
        {expiredAt && <p className={styles.expiredAt}><Icon name="timer" size={18} />Venció a las {expiredAt}</p>}
        <p className={styles.explain}>Si ya pagaste, no pagues otra vez: espera aquí unos minutos a que el banco nos avise. Si no pagaste, genera un QR nuevo{cashAvailable ? ' o paga en efectivo cuando llegue tu pedido' : ''}.</p>
      </> : <p className={styles.explain}>Genera el código QR para pagar tu pedido.</p>}
      {needsPhone && <label className={styles.phone}>
        <span>Celular para el pago QR</span>
        <input type="tel" inputMode="tel" autoComplete="tel" maxLength={25} value={phone} onChange={event => onPhone(event.target.value)} aria-describedby="qr-phone-help" />
        <small id="qr-phone-help">El banco pide este dato para generar el QR.</small>
      </label>}
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={onGenerate}><Icon name="refresh" />{expired ? 'Generar nuevo QR' : 'Generar QR'}</button>
        {cashAvailable && <button type="button" className={styles.secondary} onClick={onCash}><Icon name="cash" />Pagar en efectivo al recibir</button>}
      </div>
    </>}

    {over && !needsReview && !showQr && !busy && <p className={styles.notice} role="status">{over}</p>}
    {needsReview && <p className={styles.notice}>La sucursal está revisando el pago antes de que el pedido avance. No pagues otra vez.</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
  </div>;
}
