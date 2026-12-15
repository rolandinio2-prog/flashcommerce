"use client";
import { useEffect, useState } from "react";
import { getDriverEarnings, type DriverEarnings } from "../../lib/flash-api";
import { formatMoney } from "../../lib/money";

const TYPE = { SAVINGS: "caja de ahorro", CHECKING: "cuenta corriente" } as Record<string, string>;
const longDay = (iso: string) => {
  const s = new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-BO", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/La_Paz" });
const ruleText = (r: DriverEarnings["rule"]) => (r.mode === "FIXED_PER_DELIVERY" ? `${formatMoney(r.value)} por envío` : r.mode === "PERCENT_OF_FEE" ? `${r.value} % del costo de envío` : "Sin pago por envío");

/** LQ4b «Mis ganancias» (Pencil amX0o, with cash owed GoYFW). */
export default function DriverEarningsView({ token, onAccount }: { token: string; onAccount: () => void }) {
  const [data, setData] = useState<DriverEarnings | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    getDriverEarnings(token).then((d) => live && setData(d), () => live && setError(true));
    return () => { live = false; };
  }, [token, attempt]);

  if (!data) return <section className="fp-account">{error ? <><p className="fp-warning" role="alert">No pudimos cargar tus ganancias. Revisa tu conexión y vuelve a intentar.</p><button type="button" className="fp-secondary" onClick={() => { setError(false); setAttempt((n) => n + 1); }}>Reintentar</button></> : <p className="fp-info" role="status">Cargando tus ganancias…</p>}</section>;
  const owes = data.nextDeposit < 0;
  const a = data.account;
  const where = a ? `A tu ${TYPE[a.accountType] ?? "cuenta"} del ${a.bank.replace(/^Banco /, "")} terminada en ${a.lastDigits}, antes de las 10:00.` : "";

  return (
    <section className="fp-account" aria-label="Mis ganancias">
      <div className={"fp-earn-band" + (owes ? " owes" : "")}>
        {owes ? (
          <><span>Mañana no hay depósito</span><strong>Debes {formatMoney(-data.nextDeposit)}</strong><p>Rinde el efectivo en {data.store || "la tienda"} para que tus próximos envíos se depositen.</p></>
        ) : !a || a.status !== "CONFIRMED" ? (
          <><span>Por depositar</span><strong>{formatMoney(data.nextDeposit)}</strong><p>{a ? "Te depositamos cuando FastPay confirme tu cuenta." : "Registra tu cuenta para depósitos para recibirlo."}</p>{!a && <button type="button" className="fp-secondary" onClick={onAccount}>Registrar mi cuenta</button>}</>
        ) : (
          <><span>Te depositamos mañana</span><strong>{formatMoney(data.nextDeposit)}</strong><p>{where}</p></>
        )}
      </div>

      <div className="fp-card-list fp-earn-card">
        <h2>Hoy, {longDay(data.today.date).replace(/^./, (c) => c.toLowerCase())}</h2>
        <div><span><strong>{data.today.deliveries} {data.today.deliveries === 1 ? "envío entregado" : "envíos entregados"}</strong><small>{ruleText(data.rule)}</small></span><b>{formatMoney(data.today.earnings)}</b></div>
        {data.cash.map((c) => (
          <div key={c.orderNumber + c.collectedAt}><span><strong>Efectivo sin rendir</strong><small>Pedido #{c.orderNumber}, cobrado a las {hhmm(c.collectedAt)}</small></span><b className="minus">− {formatMoney(c.amount)}</b></div>
        ))}
        <div className="total"><span><strong>{owes ? "Queda por rendir" : "Te depositamos"}</strong></span><b className={owes ? "minus" : undefined}>{formatMoney(Math.abs(data.nextDeposit))}</b></div>
      </div>
      <p className="fp-muted fp-earn-help">{owes ? "Lo que debes se descuenta de tus próximos depósitos hasta que lo rindas." : `Si rindes el efectivo en ${data.store || "la tienda"} antes del corte de las 23:59, no se descuenta.`}</p>

      {data.deposits.length > 0 && (
        <div className="fp-card-list fp-earn-card plain">
          <h2>Depósitos anteriores</h2>
          {data.deposits.map((d) => (
            <div key={d.cutDate}><span><strong>{longDay(d.cutDate)}</strong><small>{d.deliveries} {d.deliveries === 1 ? "envío" : "envíos"}{d.cash ? `, efectivo descontado ${formatMoney(d.cash)}` : ""}{d.paid ? "" : ", en camino"}</small></span><b>{formatMoney(d.amount)}</b></div>
          ))}
        </div>
      )}
    </section>
  );
}
