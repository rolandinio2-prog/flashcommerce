"use client";
import { useEffect, useState } from "react";
import { getDriverEarnings, type DriverEarnings } from "../../lib/flash-api";
import { bankName, ruleText } from "../../lib/delivery-steps";
import { formatMoney } from "../../lib/money";

const TYPE = { SAVINGS: "caja de ahorro", CHECKING: "cuenta corriente" } as Record<string, string>;
const longDay = (iso: string) => {
  const s = new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-BO", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).replace(",", "");
  return s.charAt(0).toUpperCase() + s.slice(1);
};
/** Cash can be from an earlier day: «a las 09:40» only for today. */
const when = (iso: string, today: string) => {
  const day = new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/La_Paz" });
  return day === today.slice(0, 10) ? `a las ${hhmm(iso)}` : `el ${longDay(day).replace(/^./, (c) => c.toLowerCase())}`;
};
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/La_Paz" });
/** «Ganancias» tab (Pencil JbZV3 with cash to hand in, KMg0S up to date). */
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
  const a = data.account;
  const confirmed = a?.status === "CONFIRMED";
  const store = data.store || "la tienda";
  const cashDue = data.owedCash > 0;
  const where = a ? `A tu ${TYPE[a.accountType] ?? "cuenta"} del ${bankName(a.bank)} terminada en ${a.lastDigits}, antes de las 10:00.` : "";
  // `earned` is the next deposit if the cash is handed in today; `nextDeposit`, if it is not.
  const otherwise = data.nextDeposit > 0 ? `mañana te depositamos ${formatMoney(data.nextDeposit)}` : data.nextDeposit < 0 ? `mañana no hay depósito y quedas debiendo ${formatMoney(-data.nextDeposit)}` : "mañana no hay depósito";
  const deadline = data.earned <= 0 ? "Entrégalos antes de las 23:59 para que no queden como deuda."
    : confirmed ? `Si los entregas antes de las 23:59, mañana te depositamos ${formatMoney(data.earned)}. Si no, ${otherwise}.`
    : "Entrégalos antes de las 23:59 para que no se descuenten de lo que ganaste.";

  return (
    <section className="fp-account" aria-label="Ganancias">
      {cashDue && <div className="fp-earn-band owes"><span>Rinde hoy en {store}</span><strong>{formatMoney(data.owedCash)}</strong><p>{deadline}</p></div>}
      {!cashDue && data.nextDeposit < 0 && <div className="fp-earn-band owes"><span>Mañana no hay depósito</span><strong>Debes {formatMoney(-data.nextDeposit)}</strong><p>Se descuenta de lo que ganes en tus próximos envíos. Después volvemos a depositarte.</p></div>}
      {!cashDue && data.nextDeposit >= 0 && confirmed && <div className="fp-earn-band"><span>Te depositamos mañana</span><strong>{formatMoney(data.nextDeposit)}</strong><p>{data.nextDeposit > 0 ? where : "Aquí verás lo que ganas con tus próximos envíos."}</p></div>}
      {!confirmed && (cashDue ? !a : data.nextDeposit >= 0) && (
        <div className="fp-earn-band"><span>Por depositar</span><strong>{formatMoney(Math.max(0, data.earned))}</strong><p>{a ? "Te depositamos cuando FastPay confirme tu cuenta." : "Registra tu cuenta para depósitos para recibirlo."}</p>{!a && <button type="button" className="fp-secondary" onClick={onAccount}>Registrar mi cuenta</button>}</div>
      )}

      <div className="fp-card-list fp-earn-card">
        <h2>Hoy, {longDay(data.today.date).replace(/^./, (c) => c.toLowerCase())}</h2>
        <div><span><strong>{data.today.deliveries} {data.today.deliveries === 1 ? "envío entregado" : "envíos entregados"}</strong><small>{ruleText(data.rule)}</small></span><b>{formatMoney(data.today.earnings)}</b></div>
        {data.cash.map((c) => (
          <div key={c.orderNumber + c.collectedAt}><span><strong>Efectivo sin rendir</strong><small>Pedido #{c.orderNumber}, cobrado {when(c.collectedAt, data.today.date)}</small></span><b className="minus">{formatMoney(c.amount)}</b></div>
        ))}
        {!cashDue && data.nextDeposit >= 0 && <div><span><strong>Efectivo</strong><small>No tienes efectivo por rendir</small></span><b className="ok">Al día</b></div>}
      </div>

      {data.deposits.length > 0 && (
        <div className="fp-card-list fp-earn-card">
          <h2>Depósitos anteriores</h2>
          {data.deposits.map((d) => (
            <div key={d.cutDate}><span><strong>{longDay(d.cutDate)}</strong><small>{d.deliveries} {d.deliveries === 1 ? "envío" : "envíos"}{d.cash ? `, efectivo descontado ${formatMoney(d.cash)}` : ""}{d.paid ? "" : ", en camino"}</small></span><b>{formatMoney(d.amount)}</b></div>
          ))}
        </div>
      )}
    </section>
  );
}
