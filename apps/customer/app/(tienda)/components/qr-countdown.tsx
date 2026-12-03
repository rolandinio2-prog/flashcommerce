'use client';

import { useEffect, useState } from 'react';
import { Icon } from './fp-icons';
import styles from './qr-payment.module.css';

/** Time left to pay the QR (design v3 av21a: "Vence en 9:42" and a bar). Calls onExpire once when it reaches zero. */
export default function QrCountdown({ expiresAt, onExpire }: { expiresAt: string; onExpire?: () => void }) {
  const end = Date.parse(expiresAt);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const left = now === null ? null : Math.max(0, Math.floor((end - now) / 1000));
  useEffect(() => {
    if (left === 0) onExpire?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once at zero
  }, [left === 0]);
  // The bar starts full when the QR is first shown; the API does not send its full validity.
  const [total, setTotal] = useState<number | null>(null);
  if (left !== null && total === null) setTotal(Math.max(left, 1));

  if (left === null || Number.isNaN(end)) return null;
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, '0');
  const urgent = left <= 60;
  const share = total ? Math.min(1, left / total) : 1;
  return (
    <div className={`${styles.countdown} ${urgent ? styles.countdownUrgent : ''}`}>
      <p role="timer" aria-live={urgent ? 'polite' : 'off'}>
        <span><Icon name="timer" size={18} />{left > 0 ? 'Vence en' : 'El QR venció'}</span>
        {left > 0 && <strong>{mm}:{ss}</strong>}
      </p>
      <span className={styles.bar} aria-hidden="true"><span style={{ transform: `scaleX(${share})` }} /></span>
    </div>
  );
}
