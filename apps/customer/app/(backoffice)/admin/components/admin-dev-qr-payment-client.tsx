"use client";

import { type FormEvent, useState } from "react";

import { simulateAdminDevQrPayment } from "../../../../lib/flash-api";
import { askConfirm } from "../../../_shared/confirm-dialog";
import s from "./admin.module.css";

/**
 * W4 «Pagos de prueba»: marks a QR order as paid without moving real money. The admin shell
 * shows this section only when the API reports the simulator as enabled.
 */
export default function AdminDevQrPaymentClient() {
  const [orderNumber, setOrderNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = orderNumber.trim().replace(/^#/, "");
    if (!/^[1-9]\d{0,9}$/.test(normalized)) {
      setResult({ ok: false, text: "Escribe solo el número del pedido, por ejemplo 74." });
      return;
    }
    if (!(await askConfirm({ title: `¿Marcar como pagado el pedido #${normalized}?`, body: "Es un pago de prueba, no mueve dinero.", ok: "Marcar como pagado", cancel: "Volver" }))) return;
    setBusy(true);
    setResult(null);
    try {
      const response = await simulateAdminDevQrPayment(normalized);
      setResult({
        ok: true,
        text: response.changed
          ? `Pedido #${response.order.number} pagado. Ya aparece en Pedidos como confirmado.`
          : `El pedido #${response.order.number} ya estaba pagado.`,
      });
    } catch {
      setResult({ ok: false, text: `No se pudo marcar el pedido #${normalized}. Revisa que exista y que espere el pago con QR.` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={s.card} style={{ maxWidth: 560 }} aria-labelledby="dev-qr-title">
      <div className={s.cardHead}>
        <h2 id="dev-qr-title" className={s.cardTitle}>Simular un pago QR</h2>
        <p className={s.help}>Marca como pagado un pedido que espera el pago con QR. No mueve dinero real.</p>
      </div>
      <form className={s.row} onSubmit={submit}>
        <input className={`${s.input} ${s.grow}`} inputMode="numeric" aria-label="Número de pedido" placeholder="Número de pedido, ej.: 74" value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} />
        <button type="submit" className={s.btn} disabled={busy}>{busy ? "Marcando…" : "Simular pago"}</button>
      </form>
      {result && <p role={result.ok ? "status" : "alert"} className={`${s.notice} ${result.ok ? s.ok : s.bad}`}>{result.text}</p>}
    </section>
  );
}
