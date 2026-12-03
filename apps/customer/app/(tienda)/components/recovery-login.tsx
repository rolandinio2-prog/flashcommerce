'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { Icon } from './fp-icons';
import styles from './orders-history.module.css';

/**
 * Sending the code by WhatsApp is not built yet. While this is false, the customer types the recovery code
 * they created with their first order, and there is no "send another code" countdown.
 */
export const RECOVERY_CODE_BY_WHATSAPP = false;

/** Design v3 "Código de recuperación" (YxYQf): first the phone, then a 6-digit code in boxes. */
export default function RecoveryLogin({ phone, onPhone, code, onCode, busy, onSubmit }: {
  phone: string; onPhone: (value: string) => void;
  code: string; onCode: (value: string) => void;
  busy: boolean; onSubmit: () => void;
}) {
  const id = useId();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const input = useRef<HTMLInputElement>(null);
  const digits = phone.replace(/\D/g, '');
  const phoneReady = digits.length >= 7;
  const lastDigits = digits.slice(-4);

  function next(event: FormEvent) {
    event.preventDefault();
    if (!phoneReady) return;
    setStep('code');
    requestAnimationFrame(() => input.current?.focus());
  }
  function confirm(event: FormEvent) {
    event.preventDefault();
    if (code.length === 6 && !busy) onSubmit();
  }

  if (step === 'phone') return <form className={styles.recoveryStep} onSubmit={next}>
    <h3>Recupera tus pedidos</h3>
    <p>Escribe el celular con el que hiciste tus pedidos.</p>
    <label htmlFor={`${id}-phone`}>{RECOVERY_CODE_BY_WHATSAPP ? 'Celular (WhatsApp)' : 'Celular'}</label>
    <input id={`${id}-phone`} type="tel" inputMode="tel" autoComplete="tel" maxLength={25} value={phone}
      onChange={event => onPhone(event.target.value)} placeholder="Ej.: 70000000" />
    <button type="submit" className={styles.primary} disabled={!phoneReady}>Continuar</button>
  </form>;

  return <form className={styles.recoveryStep} onSubmit={confirm}>
    <button type="button" className={styles.back} aria-label="Volver al celular" onClick={() => setStep('phone')}><Icon name="back" /></button>
    <h3 id={`${id}-title`}>Ingresa tu código</h3>
    <p id={`${id}-help`}>{RECOVERY_CODE_BY_WHATSAPP
      ? `Para ver tus pedidos en este celular, escribe el código de 6 dígitos que enviamos por WhatsApp al número terminado en ${lastDigits}.`
      : `Escribe tu código de recuperación de 6 dígitos, el que creaste en tu primer pedido con el número terminado en ${lastDigits}.`}</p>
    <div className={styles.codeBoxes} onClick={() => input.current?.focus()}>
      <input ref={input} id={`${id}-code`} className={styles.codeInput} inputMode="numeric" autoComplete="one-time-code" maxLength={6}
        aria-labelledby={`${id}-title`} aria-describedby={`${id}-help`} value={code} disabled={busy}
        onChange={event => onCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
      {Array.from({ length: 6 }, (_, index) => <span key={index} aria-hidden="true"
        className={index === Math.min(code.length, 5) ? styles.codeBoxActive : styles.codeBox}>{code[index] ?? ''}</span>)}
    </div>
    <button type="submit" className={styles.primary} disabled={busy || code.length !== 6}>{busy ? 'Verificando…' : 'Confirmar código'}</button>
    <button type="button" className={styles.link} onClick={() => { onCode(''); setStep('phone'); }}>Usar otro número</button>
  </form>;
}
