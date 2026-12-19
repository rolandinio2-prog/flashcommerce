"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  getRefundableOrders,
  registerOrderRefund,
  type RefundableOrder,
} from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import s from "./ops-w2.module.css";
import r from "./ops-refunds.module.css";

// LQ5 «Registrar devolución» (Pencil hbQQN / EN8v4 / aJ6AY): QR-paid orders delivered in the last
// 7 days. The business registers a return; FastPay transfers it to the customer in the daily cut,
// takes it from the business balance and gives back the proportional commission.
// Orders cancelled after being paid come first: everything paid goes back, with no deadline.

const TZ = "America/La_Paz";
const time = (v: string) => new Date(v).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ });
const dayKey = (v: string) => new Date(v).toLocaleDateString("en-CA", { timeZone: TZ });
const longDay = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("es-BO", { day: "numeric", month: "long", timeZone: "UTC" });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const when = (v: string) => (dayKey(v) === today() ? `hoy a las ${time(v)}` : `el ${longDay(dayKey(v))} a las ${time(v)}`);
const cents = (v: number) => Math.round(v * 100) / 100;
const TYPE: Record<string, string> = { DELIVERY: "Envío", TAKEAWAY: "Para llevar", PICKUP: "Para llevar", DINE_IN: "En el local" };
const EVENT: Record<string, string> = {
  PENDING: "Pedido recibido desde la tienda en línea",
  CONFIRMED: "QR pagado y confirmado por el banco",
  PREPARING: "En preparación",
  READY: "Listo",
  COMPLETED: "Entregado",
  CANCELLED: "Cancelado",
};
const BANKS = ["Banco Nacional de Bolivia", "Banco Mercantil Santa Cruz", "Banco de Crédito de Bolivia", "Banco Unión", "Banco Económico", "Banco Ganadero", "Banco BISA", "Banco FIE", "BancoSol"];

/** Same rule as the API (refund-rules.ts): lines at their share after the discount; commission proportional. */
function preview(order: RefundableOrder, qty: Record<string, number>) {
  if (order.cancelled) return { amount: order.paidAmount, commission: order.commission, net: cents(order.paidAmount - order.commission), rate: null };
  const base = Math.max(order.subtotal - order.discountTotal, 0);
  const factor = order.subtotal > 0 ? base / order.subtotal : 0;
  const raw = order.items.reduce((t, i) => t + (qty[i.id] ? (i.lineTotal * qty[i.id]) / i.quantity : 0), 0);
  const amount = cents(raw * factor);
  const commission = base > 0 ? Math.min(cents(Math.min(order.commission, (order.commission * amount) / base)), amount) : 0;
  return { amount, commission, net: cents(amount - commission), rate: base > 0 ? Math.round((order.commission / base) * 1000) / 10 : 0 };
}

export default function OpsRefunds() {
  const [data, setData] = useState<{ reasons: string[]; days: number; orders: RefundableOrder[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const opener = useRef<HTMLElement | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getRefundableOrders());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar los pedidos entregados.");
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load of the list
    void load();
  }, [load]);

  const order = data?.orders.find((o) => o.id === openId) ?? null;
  function close() {
    setOpenId(null);
    setForm(false);
    const el = opener.current;
    opener.current = null;
    window.setTimeout(() => el?.focus(), 0);
  }

  if (!data) return <div className={s.empty} role={error ? "alert" : "status"}>{error ?? "Cargando pedidos entregados…"}</div>;

  return (
    <>
      <p className={r.listHint}>Pedidos pagados con QR: los cancelados que falta devolver y los entregados en los últimos {data.days} días. Ábrelos para registrar una devolución.</p>
      {data.orders.length === 0 ? (
        <div className={s.empty}>No hay pedidos cancelados por devolver ni entregados en los últimos {data.days} días.</div>
      ) : (
        <div className={r.list}>
          {data.orders.map((o) => (
            <button key={o.id} type="button" className={`${s.cashRow} ${r.row}`} onClick={(e) => { opener.current = e.currentTarget; setOpenId(o.id); setForm(false); }}>
              <span className={s.cashRowNumber}>#{o.orderNumber}</span>
              <span className={`${s.cashRowText} ${r.rowText}`}>{o.customerName ?? "Cliente"}, {o.cancelled ? "cancelado" : "entregado"} {when(o.doneAt)}</span>
              {o.cancelled && !o.refund && <span className={`${r.chip} ${r.chipDue}`}>Falta devolver</span>}
              {o.refund && <span className={`${r.chip} ${o.refund.status === "PAID" ? r.chipOk : ""}`}>{o.refund.status === "PAID" ? "Devuelto" : "Devolución registrada"}</span>}
              <span className={s.cashRowTotal}>{formatMoney(o.total)}</span>
            </button>
          ))}
        </div>
      )}
      {order && (
        <div
          className={s.scrim}
          onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
          onKeyDown={(e) => { if (e.key === "Escape") close(); }}
        >
          <section className={s.panel} role="dialog" aria-modal="true" aria-label={form ? `Devolver pedido #${order.orderNumber}` : `Pedido #${order.orderNumber}`}>
            <div className={s.panelHead}>
              <h2 className={r.title}>{form ? `Devolver pedido #${order.orderNumber}` : `Pedido #${order.orderNumber}`}</h2>
              <button type="button" className={s.panelClose} onClick={close} aria-label="Cerrar" autoFocus>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
              </button>
            </div>
            {form ? (
              <RefundForm order={order} reasons={data.reasons} onCancel={() => setForm(false)} onDone={async () => { await load(); setForm(false); }} />
            ) : (
              <OrderView order={order} onRefund={() => setForm(true)} />
            )}
          </section>
        </div>
      )}
    </>
  );
}

function OrderView({ order, onRefund }: { order: RefundableOrder; onRefund: () => void }) {
  const f = order.refund;
  return (
    <>
      <p className={r.sub}>{TYPE[order.orderType] ?? "Pedido"}. {order.cancelled ? "Cancelado" : "Entregado"} {when(order.doneAt)}.</p>
      {f ? (
        <div className={`${r.notice} ${r.noticeOk}`}>
          <p className={r.noticeTitle}>{f.status === "PAID" ? `Devuelto, ${formatMoney(f.amount)}` : `Devolución registrada, ${formatMoney(f.amount)}`}</p>
          <p className={r.noticeText}>
            {order.cancelled ? "Todo lo que pagó" : f.items.map((i) => `${i.quantity} ${i.name}`).join(", ")}. {f.reason}.{" "}
            {f.status === "PAID"
              ? `FastPay le transfirió a ${f.holderName}${f.paidAt ? ` el ${longDay(dayKey(f.paidAt))}` : ""}.`
              : `FastPay le transfiere a ${f.holderName} en el próximo depósito y descontamos ${formatMoney(cents(f.amount - f.commissionReturned))} de tu saldo.`}
          </p>
        </div>
      ) : (
        <div className={r.notice}>
          <p className={r.noticeTitle}>{order.cancelled ? `Falta devolver ${formatMoney(order.paidAmount)}` : "Pagado con QR"}</p>
          <p className={r.noticeText}>
            {order.cancelled
              ? "El cliente ya había pagado con QR. Pídele los datos de su cuenta y registra la devolución. FastPay le transfiere todo lo que pagó y lo descuenta de tu saldo."
              : order.canRefund
              ? `Si algo salió mal, registra una devolución hasta el ${longDay(order.deadline ?? today())}. FastPay le transfiere al cliente y lo descuenta de tu saldo.`
              : `El plazo para devolver este pedido terminó el ${longDay(order.deadline ?? today())}.`}
          </p>
        </div>
      )}
      <div className={r.section}>
        <p className={r.label}>Cliente</p>
        <p className={r.name}>{order.customerName ?? "Sin nombre"}</p>
        {order.customerPhone && <p className={r.text}>{order.customerPhone}</p>}
        {order.deliveryAddress && <p className={r.text}>{order.deliveryAddress}</p>}
      </div>
      <div className={r.section}>
        <p className={r.label}>Productos</p>
        {order.items.map((i) => (
          <div key={i.id} className={r.line}><span>{i.quantity} {i.name}</span><span>{formatMoney(i.lineTotal)}</span></div>
        ))}
        {order.discountTotal > 0 && <div className={r.line}><span>Descuento</span><span>− {formatMoney(order.discountTotal)}</span></div>}
        {order.deliveryFee > 0 && <div className={r.line}><span>Envío</span><span>{formatMoney(order.deliveryFee)}</span></div>}
        <div className={r.total}><span>Total</span><strong>{formatMoney(order.total)}</strong></div>
      </div>
      <div className={r.section}>
        <p className={r.label}>Historial</p>
        {order.history.map((h, i) => (
          <div key={i} className={r.event}><time dateTime={h.at}>{time(h.at)}</time><span>{h.status === "COMPLETED" && order.driverName ? `Entregado por ${order.driverName}` : EVENT[h.status] ?? h.status}</span></div>
        ))}
        {!order.cancelled && !order.history.some((h) => h.status === "COMPLETED") && <div className={r.event}><time dateTime={order.doneAt}>{time(order.doneAt)}</time><span>{order.driverName ? `Entregado por ${order.driverName}` : "Entregado"}</span></div>}
        {f && <div className={r.event}><time dateTime={f.createdAt}>{time(f.createdAt)}</time><span>Devolución registrada{f.createdBy ? ` por ${f.createdBy}` : ""}</span></div>}
      </div>
      {order.canRefund && (
        <div className={r.actions}>
          <button type="button" className={order.cancelled ? r.btnPrimary : r.btnOutline} onClick={onRefund}>Registrar devolución</button>
        </div>
      )}
    </>
  );
}

function RefundForm({ order, reasons, onCancel, onDone }: { order: RefundableOrder; reasons: string[]; onCancel: () => void; onDone: () => Promise<void> }) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState(reasons[0] ?? "");
  const [acc, setAcc] = useState({ holderName: order.customerName ?? "", holderDocument: "", bank: BANKS[0], accountNumber: "", accountType: "SAVINGS" as "SAVINGS" | "CHECKING" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = useMemo(() => preview(order, qty), [order, qty]);
  const first = (order.customerName ?? "al cliente").split(" ")[0];
  const ready = p.amount > 0 && reason && acc.holderName.trim().length >= 3 && acc.holderDocument.trim().length >= 4 && /^[0-9-]{5,30}$/.test(acc.accountNumber.replace(/\s/g, ""));

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await registerOrderRefund(order.id, {
        items: Object.entries(qty).filter(([, q]) => q > 0).map(([orderItemId, quantity]) => ({ orderItemId, quantity })),
        reason,
        account: { ...acc, accountNumber: acc.accountNumber.replace(/\s/g, "") },
      });
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo registrar la devolución.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className={r.sub}>{order.customerName ?? "Cliente"}. Pagado con QR {order.paidAt ? when(order.paidAt) : ""}.</p>
      <fieldset className={r.section} style={{ border: 0, padding: 0, margin: "0 0 20px" }}>
        <legend className={r.label}>{order.cancelled ? "Se devuelve todo el pedido" : "Qué devuelves"}</legend>
        {order.items.map((i) => {
          if (order.cancelled) return <div key={i.id} className={r.line}><span>{i.quantity} {i.name}</span><span>{formatMoney(i.lineTotal)}</span></div>;
          const on = (qty[i.id] ?? 0) > 0;
          return (
            <div key={i.id} className={r.pickRow}>
              <label className={r.pick}>
                <input type="checkbox" checked={on} onChange={(e) => setQty((q) => ({ ...q, [i.id]: e.target.checked ? i.quantity : 0 }))} />
                <span className={`${r.pickName} ${on ? "" : r.pickOff}`}>{i.quantity} {i.name}</span>
                <span className={`${r.pickPrice} ${on ? "" : r.pickOff}`}>{formatMoney(i.lineTotal)}</span>
              </label>
              {on && i.quantity > 1 && (
                <input className={r.qty} type="number" min={1} max={i.quantity} value={qty[i.id]} aria-label={`Cuántos ${i.name} devuelves`}
                  onChange={(e) => setQty((q) => ({ ...q, [i.id]: Math.max(1, Math.min(i.quantity, Math.floor(Number(e.target.value) || 1))) }))} />
              )}
            </div>
          );
        })}
        {order.cancelled && order.discountTotal > 0 && <div className={r.line}><span>Descuento</span><span>− {formatMoney(order.discountTotal)}</span></div>}
        {order.cancelled && order.deliveryFee > 0 && <div className={r.line}><span>Envío</span><span>{formatMoney(order.deliveryFee)}</span></div>}
        {!order.cancelled && order.deliveryFee > 0 && <p className={r.help}>El envío no se devuelve: el viaje se hizo.</p>}
      </fieldset>
      {!order.cancelled && <div className={r.section}>
        <label className={r.label} htmlFor="refund-reason">Motivo</label>
        <select id="refund-reason" className={r.select} value={reason} onChange={(e) => setReason(e.target.value)}>
          {reasons.map((x) => <option key={x}>{x}</option>)}
        </select>
      </div>}
      <fieldset className={r.section} style={{ border: 0, padding: 0, margin: "0 0 20px" }}>
        <legend className={r.label}>Cuenta del cliente para la transferencia</legend>
        <div className={r.fields}>
          <label className={r.field}>Titular<input className={r.input} value={acc.holderName} autoComplete="off" onChange={(e) => setAcc({ ...acc, holderName: e.target.value })} /></label>
          <label className={r.field}>Carnet<input className={r.input} value={acc.holderDocument} autoComplete="off" onChange={(e) => setAcc({ ...acc, holderDocument: e.target.value })} /></label>
          <label className={r.field}>Banco
            <select className={r.select} value={acc.bank} onChange={(e) => setAcc({ ...acc, bank: e.target.value })}>{BANKS.map((b) => <option key={b}>{b}</option>)}</select>
          </label>
          <label className={r.field}>Número de cuenta<input className={r.input} value={acc.accountNumber} inputMode="numeric" autoComplete="off" onChange={(e) => setAcc({ ...acc, accountNumber: e.target.value })} /></label>
        </div>
      </fieldset>
      <div className={r.summary} aria-live="polite">
        <div className={r.line}><span>Le transferimos a {first}</span><span>{formatMoney(p.amount)}</span></div>
        <div className={r.line}><span>Te devolvemos la comisión{p.rate === null ? " completa" : `, ${String(p.rate).replace(".", ",")} %`}</span><span>+ {formatMoney(p.commission)}</span></div>
        <div className={`${r.line} ${r.summaryStrong}`}><span>Se descuenta de tu saldo</span><strong>{formatMoney(p.net)}</strong></div>
        <p className={r.help}>La transferencia sale en el próximo depósito de FastPay.</p>
      </div>
      {error && <p role="alert" className={r.error}>{error}</p>}
      {!ready && !error && <p className={r.help} style={{ marginBottom: 8 }}>{p.amount > 0 ? "Completa la cuenta del cliente para registrar la devolución." : "Elige qué devuelves."}</p>}
      <div className={r.actions}>
        <button type="button" className={r.btn} onClick={onCancel} disabled={busy}>Volver</button>
        <button type="button" className={r.btnPrimary} onClick={() => void submit()} disabled={busy || !ready}>{busy ? "Registrando…" : "Registrar devolución"}</button>
      </div>
    </>
  );
}
