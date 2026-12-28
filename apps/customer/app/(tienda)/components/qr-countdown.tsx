'use client';

import { useEffect, useState } from 'react';
import { Icon } from './fp-icons';
import styles from './qr-payment.module.css';

/** Time left to pay the QR (T5 yc6So, GB5Qf), with a bar when its full validity is known. Calls onExpire once when it reaches zero. */
export default function QrCountdown({ createdAt, expiresAt, onExpire }: { createdAt?: string; expiresAt: string; onExpire?: () => void }) {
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
  const total = (end - Date.parse(createdAt ?? '')) / 1000;

  if (left === null || Number.isNaN(end)) return null;
  const two = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(left / 3600), minutes = Math.floor(left / 60) % 60;
  const clock = `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(left % 60)}`;
  const urgent = left <= 60;
  return (
    <div className={`${styles.countdown} ${urgent ? styles.countdownUrgent : ''}`}>
      <p role="timer" aria-live={urgent ? 'polite' : 'off'}>
        <span><Icon name="timer" size={18} />{left > 0 ? 'El QR vence en' : 'El QR venció'}</span>
        {left > 0 && <strong>{clock}</strong>}
      </p>
      {total > 0 && <span className={styles.bar} aria-hidden="true"><span style={{ transform: `scaleX(${Math.min(1, left / total)})` }} /></span>}
    </div>
  );
}
