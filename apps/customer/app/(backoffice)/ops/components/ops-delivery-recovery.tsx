"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { FlashApiError, returnDelivery, unlockDeliveryCode, type DeliveryProblem } from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import s from "./ops-cancel-order.module.css";
import board from "./ops-orders.module.css";

const message = (e: unknown) => (e instanceof FlashApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429
  ? e.message : "No pudimos guardar el cambio. Revisa tu conexión e intenta otra vez.");

/**
 * T7b «Recuperar un envío» (variants of Pencil XSxVV and pnFIJ): «Desbloquear código» and «Cerrar como devuelto»
 * for an order that left the store and cannot end by itself. Same confirmation as «Cancelar pedido»: the other
 * actions of the panel (children) step aside while it asks.
 */
export default function OpsDeliveryRecovery({ problem: p, driver, enabled, disabled, onDone, children }: {
  problem: DeliveryProblem; driver: string; enabled: boolean; disabled: boolean; onDone: (message: string) => void;
  /** The other actions of the panel; `saving` turns them off while the code is being unlocked. */ children: (saving: boolean) => ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const unlock = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);
  useEffect(() => {
    if (asking) keep.current?.focus();
    else if (wasAsking.current) open.current?.focus();
    wasAsking.current = asking;
  }, [asking]);
  // Disabled while saving, the button loses the keyboard: a failure gives it back.
  useEffect(() => { if (error && !busy) (keep.current ?? unlock.current)?.focus(); }, [error, busy]);

  const { deliveryId } = p;
  if (!enabled || !deliveryId) return <>{children(false)}</>;

  async function run(action: () => Promise<unknown>, done: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      onDone(done);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }

  const n = p.order.orderNumber;
  const others = p.sharedWith ?? [];
  const plural = others.length > 0;
  const orders = plural ? `los pedidos ${[n, ...others].map((x) => `#${x}`).join(", ").replace(/, ([^,]*)$/, " y $1")}` : `el pedido #${n}`;
  const alert = error && <p role="alert" className={s.error}>{error}</p>;

  if (!asking) return <>
    {alert}
    {p.codeLocked && <button ref={unlock} type="button" className={board.main} disabled={busy || disabled} aria-busy={busy}
      onClick={() => void run(() => unlockDeliveryCode(deliveryId), `Desbloqueaste el código del pedido #${n}. Avísale a ${driver === "el repartidor" ? "quien lo lleva" : driver} que lo escriba otra vez.`)}>
      {busy ? "Desbloqueando…" : "Desbloquear código"}</button>}
    {children(busy)}
    <button ref={open} type="button" className={s.open} disabled={busy || disabled} onClick={() => { setError(null); setAsking(true); }}>Cerrar como devuelto</button>
  </>;
  return (
    <div className={s.confirm} role="group" aria-labelledby="return-title" aria-describedby="return-text">
      <p id="return-title" className={s.title}>¿{plural ? "Los pedidos volvieron" : "El pedido volvió"} a la tienda?</p>
      <p id="return-text" className={s.text}>
        Se {plural ? "cancelan" : "cancela"} {orders}, los productos vuelven al stock y {driver} queda libre.{" "}
        {p.order.paymentStatus === "PAID" && `El cliente ya pagó ${formatMoney(p.order.total, p.order.currency)}${plural ? ` por el pedido #${n}` : ""} y se le devuelve todo: si pagó con QR, registra su cuenta en «Devoluciones». `}
        No se puede deshacer.
      </p>
      {alert}
      <div className={s.buttons}>
        <button ref={keep} type="button" className={s.keep} disabled={busy} onClick={() => { setError(null); setAsking(false); }}>Todavía no</button>
        <button type="button" className={s.yes} disabled={busy} aria-busy={busy}
          onClick={() => void run(() => returnDelivery(deliveryId), `Cerraste el envío como devuelto y ${plural ? "se cancelaron" : "se canceló"} ${orders}.`)}>{busy ? "Cerrando…" : "Sí, cerrar"}</button>
      </div>
    </div>
  );
}
