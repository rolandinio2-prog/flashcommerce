"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { updateOperationalOrderStatus, type OperationalOrder } from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import s from "./ops-cancel-order.module.css";

/**
 * «Cancelar pedido» in the Ops panel, for an order already paid by QR and not ready yet. In preparation
 * only administration and management see it.
 * Cancelling does not move money: the order goes to «Devoluciones», where the business registers
 * the customer's account and FastPay returns everything paid. The other actions of the panel (children)
 * step aside while it asks, so two opposite changes cannot be sent at once.
 */
export default function OpsCancelOrder({ order, canRefund, disabled, onCancelled, children }: {
  order: OperationalOrder; canRefund: boolean; disabled: boolean; onCancelled: () => void; children: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const open = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);
  useEffect(() => {
    if (asking) keep.current?.focus();
    else if (wasAsking.current) open.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await updateOperationalOrderStatus(order.id, "CANCELLED");
      onCancelled();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cancelar el pedido. Inténtalo de nuevo.");
      setBusy(false);
    }
  }

  if (!asking) return <>{children}<button ref={open} type="button" className={s.open} disabled={disabled} onClick={() => setAsking(true)}>Cancelar pedido</button></>;
  return (
    <div className={s.confirm} role="group" aria-labelledby="cancel-order-title" aria-describedby="cancel-order-text">
      <p id="cancel-order-title" className={s.title}>¿Cancelar el pedido #{order.orderNumber}?</p>
      <p id="cancel-order-text" className={s.text}>
        {order.status === "PREPARING" && "Ya está en preparación: avisa a cocina para que no siga. "}El cliente ya pagó {formatMoney(order.total, order.currency)} con QR y se le devuelve todo.{" "}
        {canRefund ? "Para que FastPay le transfiera, registra su cuenta bancaria en «Devoluciones»." : "Avisa a administración para que registre la devolución."} No se puede deshacer.
      </p>
      {error && <p role="alert" className={s.error}>{error}</p>}
      <div className={s.buttons}>
        <button ref={keep} type="button" className={s.keep} disabled={busy} onClick={() => { setError(null); setAsking(false); }}>No cancelar</button>
        <button type="button" className={s.yes} disabled={busy} aria-busy={busy} onClick={() => void cancel()}>{busy ? "Cancelando…" : "Sí, cancelar"}</button>
      </div>
    </div>
  );
}
