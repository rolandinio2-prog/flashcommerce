"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { type PaymentAttempt, createQrPayment, getOrderPayment } from "../../../lib/flash-api";
import { formatMoney } from "../../../lib/money";
import { Icon } from "./fp-icons";
import QrPaymentPanel from "./qr-payment-panel";
import live from "./live.module.css";
import styles from "./order-confirmation.module.css";

/**
 * T6: a hold or a won auction is paid on the same «Paga con QR» screen as the store (T5 yc6So, GB5Qf), over the live.
 * `prepare` runs before the QR is made (the hold's delivery choice); if it fails nothing opens.
 */
export default function LiveQrPayment({ token, orderNumber, store, amount, disabled, prepare, onQr, onPaid }: {
  token: string; orderNumber?: number; store: string; amount: number; disabled?: boolean; prepare?: () => Promise<void>; onQr?: () => void; onPaid: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [payment, setPayment] = useState<PaymentAttempt | null>(null);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!payment) return;
    const t = setInterval(() => {
      getOrderPayment(token).then((r) => r.order.paymentStatus === "PAID" && onPaid(), () => undefined);
    }, 4000);
    return () => clearInterval(t);
  }, [payment, token, onPaid]);

  const generate = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const made = (await createQrPayment(token)).payment;
      setPayment(made);
      setExpired(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "No se pudo generar el QR.");
    } finally {
      setBusy(false);
    }
  }, [token]);

  async function pay() {
    setError(null);
    setBusy(true);
    try {
      await prepare?.();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la entrega. Intenta de nuevo.");
      setBusy(false);
      return;
    }
    onQr?.();
    setOpen(true);
    dialog.current?.showModal();
    // The delivery choice may have changed the total: ask again; an active QR for the same total comes back as it is.
    await generate();
  }

  return (
    <>
      <div className={live.payBar}><button ref={button} type="button" className={live.bid} disabled={busy || disabled} onClick={() => void pay()}>
        <Icon name="qr" size={20} />{busy && !open ? "Preparando el pago…" : `Pagar con QR ${formatMoney(amount)}`}
      </button></div>
      {error && !open && <p role="alert" className={live.auctionError}>{error}</p>}
      <dialog ref={dialog} className={`${styles.dialog} ${styles.qrScreen}`} aria-labelledby="live-qr-title" onClose={() => { setOpen(false); button.current?.focus(); }}>
        {open && <>
          <header className={styles.qrHeader}>
            <div><h2 id="live-qr-title">Paga con QR</h2><p>{orderNumber ? `Pedido #${orderNumber} de ${store}` : store}</p></div>
            <button type="button" aria-label="Volver al vivo" onClick={() => dialog.current?.close()}><Icon name="close" size={20} /></button>
          </header>
          <section className={styles.qrPayment} aria-label="Pago del pedido">
            <QrPaymentPanel payment={payment} amount={amount} currency="BOB" busy={busy} active={Boolean(payment?.qrPayload) && !expired} expired={expired}
              canGenerate={!busy && (expired || !payment)} needsPhone={false} phone="" onPhone={() => undefined} onGenerate={() => void generate()}
              cashAvailable={false} onCash={() => undefined} needsReview={false} error={error} onExpire={() => setExpired(true)} />
          </section>
        </>}
      </dialog>
    </>
  );
}
