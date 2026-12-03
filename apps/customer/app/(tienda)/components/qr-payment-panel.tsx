'use client';

import { useRef } from 'react';
import QRCode from 'react-qr-code';

import type { PaymentAttempt } from '../../../lib/flash-api';
import { formatMoney } from '../../../lib/money';
import { Icon } from './fp-icons';
import QrCountdown from './qr-countdown';
import styles from './qr-payment.module.css';

/**
 * Design v3 "Paga con QR" (av21a) and "Pago QR vencido" (yAcV0): amount, QR, countdown, steps and save.
 * Same states as before: generating, active QR, expired or not generated yet, waiting for review, error.
 */
export default function QrPaymentPanel({ payment, amount, currency, busy, active, expired, canGenerate, needsPhone, phone, onPhone, onGenerate, cashAvailable, onCash, needsReview, error, onExpire }: {
  payment: PaymentAttempt | null; amount: number; currency: string;
  busy: boolean; active: boolean; expired: boolean; canGenerate: boolean;
  needsPhone: boolean; phone: string; onPhone: (value: string) => void;
  onGenerate: () => void; cashAvailable: boolean; onCash: () => void;
  needsReview: boolean; error: string | null; onExpire: () => void;
}) {
  const qrBox = useRef<HTMLDivElement>(null);
  const expiredAt = payment?.expiresAt ? new Date(payment.expiresAt).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', hour12: false }) : null;

  async function saveQr() {
    const name = `qr-pedido${payment?.externalReference ? `-${payment.externalReference}` : ''}.png`;
    let href: string | null = null;
    if (payment?.qrContentType === 'IMAGE_BASE64' && payment.qrPayload) {
      href = `data:${payment.qrMimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png'};base64,${payment.qrPayload}`;
    } else {
      const svg = qrBox.current?.querySelector('svg');
      if (!svg) return;
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 600;
      const context = canvas.getContext('2d');
      if (!context) return;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, 600, 600);
      context.drawImage(image, 40, 40, 520, 520);
      href = canvas.toDataURL('image/png');
    }
    const link = document.createElement('a');
    link.href = href;
    link.download = name;
    link.click();
  }

  return <div className={styles.panel}>
    <div className={styles.amount}>
      <span>Total a pagar</span>
      <strong>{formatMoney(payment?.amount ?? amount, payment?.currency ?? currency)}</strong>
    </div>

    {busy && <div className={`${styles.qrBox} ${styles.qrMuted}`} role="status"><span className={styles.qrMessage}>Generando un QR seguro…</span></div>}

    {active && payment?.qrPayload && <>
      <div className={styles.qrBox} ref={qrBox}>
        {payment.qrContentType === 'IMAGE_BASE64'
          ? <img src={`data:${payment.qrMimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png'};base64,${payment.qrPayload}`} alt="QR de pago BCP" width={200} height={200} />
          : <QRCode value={payment.qrPayload} size={200} aria-label="QR de pago" />}
      </div>
      {payment.expiresAt && <QrCountdown expiresAt={payment.expiresAt} onExpire={onExpire} />}
      <ol className={styles.steps}>
        <li><span>1</span>Abre la app de tu banco y elige pagar con QR</li>
        <li><span>2</span>Escanea este código o súbelo desde tu galería</li>
        <li><span>3</span>Vuelve aquí: el pago se confirma solo</li>
      </ol>
      <button type="button" className={styles.secondary} onClick={() => void saveQr()}><Icon name="download" />Guardar QR en la galería</button>
      {payment.externalReference && <p className={styles.reference}>Referencia {payment.externalReference}</p>}
    </>}

    {canGenerate && <>
      {expired ? <>
        <div className={`${styles.qrBox} ${styles.qrMuted}`}><Icon name="timer" size={28} /><span className={styles.qrMessage}>Este QR venció</span></div>
        {expiredAt && <p className={styles.expiredAt}><Icon name="timer" size={18} />Venció a las {expiredAt}</p>}
        <p className={styles.explain}>No se cobró nada. Genera un QR nuevo{cashAvailable ? ' o paga en efectivo cuando llegue tu pedido' : ''}.</p>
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

    {needsReview && <p className={styles.notice}>La sucursal está revisando el pago antes de que el pedido avance.</p>}
    {error && <p className={styles.error} role="alert">No se pudo actualizar el pago: {error}</p>}
  </div>;
}
