'use client';

import { useEffect, useState } from 'react';

/** Time left to pay the QR (design v2, Bloque C). Calls onExpire once when it reaches zero. */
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

  if (left === null || Number.isNaN(end)) return null;
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, '0');
  const urgent = left <= 60;
  return (
    <div
      role="timer"
      aria-live={urgent ? 'polite' : 'off'}
      className={`mx-auto mt-4 w-fit rounded-full px-4 py-2 text-sm font-bold tabular-nums ${urgent ? 'bg-red-100 text-red-800' : 'bg-blue-50 text-blue-900'}`}
    >
      {left > 0 ? `El QR vence en ${mm}:${ss}` : 'El QR venció'}
    </div>
  );
}
