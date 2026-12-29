"use client";

import { Fragment, type ReactNode, useEffect, useState } from "react";
import {
  FlashApiError,
  getSettlements,
  saveBankAccount,
  type BankAccount,
  type Settlements,
} from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import { AdminHead, AdminIcon, usePhone } from "./admin-shell";
import a from "./admin-shell.module.css";
import l from "./admin-settlements.module.css";
import s from "./admin.module.css";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** «10 de diciembre». */
export function dayName(date: string) {
  const [, m, d] = date.split("-").map(Number);
  return `${d} de ${MONTHS[m - 1]}`;
}
function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const SHORT_BANK: Record<string, string> = { "Banco Nacional de Bolivia": "BNB", "Banco Mercantil Santa Cruz": "Mercantil", "Banco de Crédito de Bolivia": "BCP", "Banco Unión": "Unión", "Banco BISA": "BISA", "Banco Económico": "Económico", "Banco Ganadero": "Ganadero" };
/** «7.5 %». */
const pct = (n: number) => `${n} %`;
const typeName = (t: BankAccount["accountType"]) => (t === "CHECKING" ? "Cuenta corriente" : "Caja de ahorro");

function message(cause: unknown, fallback: string) {
  if (cause instanceof FlashApiError) {
    if ([401, 403].includes(cause.status)) return "La sesión venció o no tienes permiso. Inicia sesión como administrador.";
    if ([400, 409].includes(cause.status) && cause.message) return cause.message;
  }
  return fallback;
}

function csvCell(v: string | number) {
  const t = String(v);
  return `"${(typeof v === "string" && /^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
}

/** T8 «Liquidaciones» (O2iCY0, jXhto). Designs LQ1 `Administración, liquidaciones` (zUbzL, yMfxZ) and LQ2 `Administración, cuenta bancaria` (ugskz). */
export default function AdminSettlements() {
  const [data, setData] = useState<Settlements | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const phone = usePhone();

  useEffect(() => {
    const controller = new AbortController();
    getSettlements(controller.signal)
      .then((v) => { setData(v); setOpen(v.days[0]?.date ?? null); })
      .catch((cause) => { if (!controller.signal.aborted) setError(message(cause, "No pudimos cargar tus liquidaciones. Vuelve a cargar la página.")); });
    return () => controller.abort();
  }, []);

  const head = (actions?: ReactNode, fleet = false) => <AdminHead title="Liquidaciones" detail={fleet ? "Lo que ganas por tus envíos y lo que depositamos en tu cuenta." : "Lo que vendes con QR, la comisión de FastPay y lo que depositamos en tu cuenta."} phone={fleet ? "Tarifas de tus envíos" : "Ventas con QR"} actions={actions} />;
  if (!data) return <>{head()}<section className={s.card}>{error ? <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p> : <p role="status" className={s.help}>Cargando liquidaciones…</p>}</section></>;

  const account = data.account;
  const confirmed = account?.status === "CONFIRMED";
  const since = data.owedSince;
  const range = since && since < data.today
    ? `Ventas del ${since.slice(5, 7) === data.today.slice(5, 7) ? Number(since.slice(8)) : dayName(since)} al ${dayName(data.today)}`
    : `Ventas de hoy${data.fleet?.fleets.length ? "" : `, ${dayName(data.today)}`}`;
  const next = data.balance <= 0
    ? { value: "Nada por depositar", detail: data.fleet?.isFleet ? "Aparece aquí lo que ganes por tus envíos." : "Aparece aquí lo que vendas con QR." }
    : confirmed
      ? { value: "Mañana temprano", detail: `${dayName(addDays(data.today, 1))}, en tu cuenta del ${SHORT_BANK[account!.bank] ?? account!.bank}` }
      : account?.status === "PENDING"
        ? { value: "Cuenta en revisión", detail: "Depositamos todo cuando la confirmemos." }
        : { value: "Falta tu cuenta", detail: "Regístrala y depositamos al día siguiente." };

  const signed = (v: number) => (v < 0 ? `− ${formatMoney(-v)}` : formatMoney(v));
  const plus = (v: number) => (v < 0 ? `− ${formatMoney(-v)}` : `+ ${formatMoney(v)}`);
  // E5 (Pencil A1AQc2, t2Ad7): a fleet without sales of its own sees its deliveries instead of sales.
  const fleet = data.fleet;
  const fleetView = !!fleet?.isFleet && data.days.every((d) => d.orders === 0);
  const driverTotal = Math.max(data.driverPayments?.total ?? 0, 0);
  const storeCash = fleet?.stores.reduce((t, x) => t + x.cash, 0) ?? 0;
  const days = fleetView && fleet && fleet.deliveries > 0 && !data.days.some((d) => d.date === data.today)
    ? [{ date: data.today, orders: 0, sales: 0, commission: 0, net: Math.round((fleet.fees - driverTotal - storeCash) * 100) / 100, fleetFees: fleet.fees, fleetDeliveries: fleet.deliveries, status: "PENDING" as const, paidAt: null }, ...data.days]
    : data.days;
  const carried = fleet?.fleets ?? [];
  const carriedFee = carried.reduce((t, x) => t + x.fee, 0);
  const carriedCash = carried.reduce((t, x) => t + x.cash, 0);
  const fleetNote = carried.length
    ? ` menos ${formatMoney(carriedFee)} de envíos${carriedCash > 0 ? `, más ${formatMoney(carriedCash)} que cobró ${carried.length === 1 ? carried[0].name : "la empresa de envíos"} por ti` : ""}`
    : "";
  const owedRefunds = data.orders.filter((o) => o.refund && (!since || o.date >= since) && data.days.find((d) => d.date === o.date)?.status !== "PAID").length;
  const rangeText = fleetView
    ? `${since && since < data.today ? `Tarifas del ${dayName(since)} al ${dayName(data.today)}` : "Tarifas de hoy"} menos efectivo de tiendas y pagos a repartidores`
    : (owedRefunds ? `${range} menos ${owedRefunds === 1 ? "una devolución" : `${owedRefunds} devoluciones`}` : range) + fleetNote;

  function downloadCsv() {
    const rows: (string | number)[][] = [["Día", "Pedido", "Productos", "Canal", "Ventas", "Comisión", "Neto", "Estado"]];
    for (const o of data!.orders) {
      const day = data!.days.find((d) => d.date === o.date);
      rows.push([o.date, `#${o.orderNumber}`, o.summary, o.refund ? "Devolución" : o.live ? "En vivo" : "Tienda", o.sales.toFixed(2), o.commission.toFixed(2), o.net.toFixed(2), day?.status === "PAID" ? "Depositado" : "Por depositar"]);
    }
    const blob = new Blob(["﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `liquidaciones-${data!.today}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  const commission = fleetView ? "Sin comisión" : `${pct(data.rates.store)} en la tienda`;
  const dayOrders = (date: string) => data.orders.filter((o) => o.date === date);
  const orderKey = (o: Settlements["orders"][number]) => o.orderNumber + (o.refund ? "-refund" : "");
  const chip = (status: string) => <span className={`${s.chip} ${status === "PAID" ? s.chipOk : s.chipMuted}`}>{status === "PAID" ? "Depositado" : "Por depositar"}</span>;
  const payoutText = data.balance <= 0 ? next.detail : confirmed
    ? `Lo depositamos mañana temprano en tu cuenta del ${SHORT_BANK[account!.bank] ?? account!.bank} terminada en ${account!.lastDigits}.`
    : account?.status === "PENDING" ? "Lo depositamos todo cuando confirmemos tu cuenta." : "Registra tu cuenta y depositamos al día siguiente.";

  return (
    <>
      {head(<button type="button" className={a.button} aria-label="Descargar CSV" onClick={downloadCsv} disabled={!data.orders.length}><AdminIcon name="download" /><span className={a.long}>Descargar CSV</span></button>, fleetView)}
      <div className={a.stack}>
        {/* Without an account the money waits: it goes first. */}
        {!editing && !account && (
          <section className={`${s.card} ${s.cardAlert}`} aria-labelledby="settle-register">
            <h2 id="settle-register" className={s.cardTitle}>Registra tu cuenta bancaria</h2>
            <p className={s.bodyText}>Tus ventas con QR están guardadas. Para depositarte necesitamos una cuenta a tu nombre o al de tu negocio, en cualquier banco.</p>
            <div><button type="button" className={s.btnRed} onClick={() => setEditing(true)}>Registrar cuenta</button></div>
          </section>
        )}
        <section className={s.card} aria-label="Resumen">
          {phone ? (
            <div className={l.summary}>
              <p className={s.help}>Saldo por depositar</p>
              <p className={s.factBig}>{formatMoney(data.balance)}</p>
              <p className={l.payout}>{payoutText}</p>
              {data.balance > 0 && <p className={s.help}>{rangeText}</p>}
              <p className={l.rates}><span>Comisión FastPay</span><strong>{fleetView ? "Sin comisión" : `${pct(data.rates.store)} tienda, ${pct(data.rates.live)} en vivo`}</strong></p>
            </div>
          ) : (
            <div className={s.facts}>
              <div><p className={s.help}>Saldo por depositar</p><p className={s.factBig}>{formatMoney(data.balance)}</p><p className={s.help}>{data.balance > 0 ? rangeText : fleetView ? "Sin tarifas por depositar" : "Sin ventas por depositar"}</p></div>
              <div><p className={s.help}>Próximo depósito</p><p className={s.factValue}>{next.value}</p><p className={s.help}>{next.detail}</p></div>
              <div><p className={s.help}>Comisión FastPay</p><p className={s.factValue}>{commission}</p><p className={s.help}>{fleetView ? "No cobramos por envío: pagas solo tu plan" : `${pct(data.rates.live)} en vivo. El envío no paga comisión.`}</p></div>
            </div>
          )}
        </section>

        <section className={`${s.card} ${s.cardFlush}`} aria-labelledby="settle-days">
          <div className={s.cardHeadRow}>
            <div className={s.cardHead}>
              <h2 id="settle-days" className={s.cardTitle}>{fleetView ? "Envíos por día" : "Ventas por día"}</h2>
              <p className={s.help}>{fleetView
                ? "Tarifas de las tiendas que te contratan, menos lo que pagas a tus repartidores y el efectivo de las tiendas, que ya tienes porque te lo rinden. Si una tienda devuelve un pedido, tu tarifa no cambia. Si un día el neto queda en negativo, se descuenta de los días siguientes."
                : carried.length
                  ? "Solo ventas pagadas con QR. El efectivo que cobras en tu tienda ya lo tienes en caja; el que cobra una empresa de envíos por ti aparece más abajo."
                  : `Solo ventas pagadas con QR. El efectivo ya lo tienes en caja y no pasa por aquí.${phone ? " El envío no paga comisión." : ""}`}</p>
            </div>
          </div>
          {days.length === 0 ? (
            <p className={s.help} style={{ padding: "0 24px 24px" }}>{fleetView ? "Todavía no hay envíos para tiendas. Cuando lleves uno, verás aquí cada día." : "Todavía no hay ventas con QR. Cuando cobres con QR, verás aquí cada día."}</p>
          ) : phone ? (
            <ul className={l.days}>
              {days.map((d) => {
                const expanded = open === d.date, orders = dayOrders(d.date);
                const n = fleetView ? d.fleetDeliveries ?? 0 : d.orders;
                return (
                  <li key={d.date}>
                    <button type="button" className={l.day} aria-expanded={expanded} onClick={() => setOpen(expanded ? null : d.date)}>
                      <span aria-hidden="true" className={s.chevron} data-open={expanded} />
                      <span className={l.dayText}><strong>{d.date === data.today ? "Hoy" : dayName(d.date)}</strong><small>{fleetView ? `${n} ${n === 1 ? "envío" : "envíos"}, tarifas ${formatMoney(d.fleetFees ?? 0)}` : `${n} ${n === 1 ? "pedido" : "pedidos"}, vendiste ${formatMoney(d.sales)}`}</small></span>
                      <span className={l.dayNet}><strong>{signed(d.net)}</strong>{chip(d.status)}</span>
                    </button>
                    {expanded && orders.length > 0 && (
                      <ul className={l.orders}>
                        {orders.map((o) => <li key={orderKey(o)}><div><p>{o.refund ? `Devolución #${o.orderNumber}` : `#${o.orderNumber}`}, {o.summary}{o.live && !o.refund ? ", en vivo" : ""}</p><small>{o.refund ? `Sale de tu saldo ${formatMoney(Math.abs(o.sales))}; vuelve la comisión de ${formatMoney(Math.abs(o.commission))}` : `${formatMoney(o.sales)} menos ${formatMoney(o.commission)} de comisión`}</small></div><strong>{signed(o.net)}</strong></li>)}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className={s.tableWrap}>
              <table className={s.table}>
                <thead><tr><th scope="col">Día</th>{(fleetView ? ["Envíos", "Tarifas", "Salidas", "Neto"] : ["Pedidos", "Ventas", "Comisión", "Neto"]).map((x) => <th key={x} scope="col" className={s.num}>{x}</th>)}<th scope="col">Estado</th></tr></thead>
                <tbody>
                  {days.map((d) => {
                    const expanded = open === d.date;
                    return (
                      <Fragment key={d.date}>
                        <tr className={l.dayRow} onClick={() => setOpen(expanded ? null : d.date)}>
                          <td>
                            <button type="button" className={s.dayToggle} aria-expanded={expanded}>
                              <span aria-hidden="true" className={s.chevron} data-open={expanded} />
                              {d.date === data.today ? "Hoy" : dayName(d.date)}
                            </button>
                          </td>
                          <td className={s.num}>{fleetView ? (d.fleetDeliveries ?? 0) : d.orders}</td>
                          <td className={s.num}>{formatMoney(fleetView ? (d.fleetFees ?? 0) : d.sales)}</td>
                          <td className={s.num}>{formatMoney(fleetView ? Math.round(((d.fleetFees ?? 0) - d.net) * 100) / 100 : d.commission)}</td>
                          <td className={`${s.num} ${l.net}`}>{signed(d.net)}</td>
                          <td>{chip(d.status)}</td>
                        </tr>
                        {expanded && dayOrders(d.date).map((o) => (
                          <tr key={orderKey(o)} className={s.subRow}>
                            {/* LQ5 (Pencil dF1yC): a return, taken from the balance with its commission given back. */}
                            <td>{o.refund ? `Devolución #${o.orderNumber}, ${o.summary}` : `#${o.orderNumber}, ${o.summary}, ${o.live ? "en vivo" : "tienda"}`}</td>
                            <td />
                            <td className={s.num}>{signed(o.sales)}</td>
                            <td className={s.num}>{signed(o.commission)}</td>
                            <td className={`${s.num} ${l.net}`}>{signed(o.net)}</td>
                            <td />
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className={l.columns}>
        {editing ? (
          <BankAccountForm banks={data.banks ?? []} initial={account} onCancel={() => setEditing(false)} onSaved={(x) => { setData({ ...data, account: x }); setEditing(false); }} />
        ) : !account ? null : account.status === "REJECTED" ? (
          <section className={s.card} aria-labelledby="settle-rejected">
            <h2 id="settle-rejected" className={s.cardTitle}>Revisa tu cuenta bancaria</h2>
            <div className={`${s.notice} ${s.bad}`} role="alert"><strong>No pudimos confirmar la cuenta</strong><br />{account.rejectReason}</div>
            <p className={s.bodyText}>Tus ventas siguen guardadas. Corrige los datos y la revisamos de nuevo.</p>
            <div><button type="button" className={a.dark} onClick={() => setEditing(true)}>Corregir cuenta</button></div>
          </section>
        ) : (
          <section className={s.card} aria-labelledby="settle-account">
            <div className={l.accountHead}>
              <div className={s.cardHead}>
                <h2 id="settle-account" className={s.cardTitle}>{confirmed ? "Cuenta para depósitos" : "Cuenta en revisión"}</h2>
                <p className={s.help}>{confirmed ? (fleetView ? "De lunes a domingo, lo del día anterior." : "De lunes a domingo, lo vendido el día anterior.") : "FastPay confirma que la cuenta es tuya. Suele tardar menos de un día hábil."}</p>
              </div>
              <button type="button" className={a.button} aria-label="Cambiar cuenta" onClick={() => setEditing(true)}><span className={a.long}>Cambiar cuenta</span><span className={a.short}>Cambiar</span></button>
            </div>
            <dl className={l.account}>
              <div><dt>Banco</dt><dd>{account.bank}</dd></div>
              <div><dt>Cuenta</dt><dd>{typeName(account.accountType)} terminada en {account.lastDigits}</dd></div>
              <div><dt>Titular</dt><dd>{account.holderName}</dd></div>
            </dl>
            {!confirmed && <p className={s.bodyText}>Tus ventas siguen guardadas y se depositan juntas cuando la cuenta quede confirmada.</p>}
          </section>
        )}

        {data.deposits.length > 0 && (
          <section className={`${s.card} ${s.cardFlush}`} aria-labelledby="settle-deposits">
            <div className={s.cardHeadRow}><h2 id="settle-deposits" className={s.cardTitle}>Últimos depósitos</h2></div>
            <ul className={s.depositList}>
              {data.deposits.map((d) => (
                <li key={d.cutDate}>
                  <div><p>{dayName(d.paidAt.slice(0, 10))}</p><p className={s.help}>Ventas del {dayName(d.cutDate)}</p></div>
                  <strong>{formatMoney(d.amount)}</strong>
                </li>
              ))}
            </ul>
          </section>
        )}
        {!!data.driverPayments?.drivers.length && (
          <section className={`${s.card} ${s.cardFlush}`} aria-labelledby="settle-drivers">
            <div className={s.cardHead} style={{ padding: "24px 24px 0" }}>
              <h2 id="settle-drivers" className={s.cardTitle}>Pagos a repartidores</h2>
              <p className={s.help}>{fleetView ? "Hoy, por envíos entregados. Sale de tu saldo y FastPay lo deposita a cada repartidor." : "Hoy, por envíos entregados de pedidos con QR. Sale de tu saldo y FastPay lo deposita a cada repartidor."}</p>
            </div>
            <ul className={s.depositList}>
              {data.driverPayments.drivers.map((d) => {
                const rate = d.rule.mode === "FIXED_PER_DELIVERY" ? ` a ${formatMoney(d.rule.value)}` : d.rule.mode === "PERCENT_OF_FEE" ? `, ${d.rule.value} % del envío` : "";
                const trips = `${d.deliveries} ${d.deliveries === 1 ? "envío" : "envíos"}${rate}`;
                return (
                  <li key={d.driverId}>
                    <div>
                      <p>{d.name}</p>
                      <p className={d.cash ? s.minusText : s.help}>{d.cash ? `${trips}, menos ${formatMoney(d.cash)} de efectivo sin rendir que vuelve a tu saldo` : trips}</p>
                    </div>
                    <strong>{formatMoney(Math.max(d.amount, 0))}</strong>
                  </li>
                );
              })}
              <li><p style={{ fontWeight: 600 }}>Total que sale de tu saldo</p><strong>{fleetView ? signed(-driverTotal) : formatMoney(driverTotal)}</strong></li>
            </ul>
          </section>
        )}

        {/* E5 (Pencil A1AQc2): each fleet that carried this store's deliveries today. */}
        {carried.map((f) => {
          const net = Math.round((f.cash - f.fee) * 100) / 100;
          const orders = f.cashOrders.map((o) => `#${o}`);
          return (
            <section key={f.id} className={`${s.card} ${s.cardFlush}`} aria-labelledby={`settle-fleet-${f.id}`}>
              <div className={s.cardHead} style={{ padding: "24px 24px 0" }}>
                <h2 id={`settle-fleet-${f.id}`} className={s.cardTitle}>Envíos por {f.name}</h2>
                <p className={s.help}>Hoy, por envíos entregados. La tarifa sale de tu saldo y FastPay la deposita a la empresa. El efectivo que cobró por ti vuelve a tu saldo.</p>
              </div>
              <ul className={s.depositList}>
                <li>
                  <div>
                    <p>Tarifa de {f.deliveries} {f.deliveries === 1 ? "envío" : "envíos"}</p>
                    <p className={s.help}>{f.zones.map((z) => `${z.count} en la zona ${z.name || "sin nombre"} a ${formatMoney(z.fee)}`).join(" y ")}</p>
                  </div>
                  <strong>{signed(-f.fee)}</strong>
                </li>
                {f.cash > 0 && (
                  <li>
                    <div>
                      <p>Efectivo que cobró por ti</p>
                      <p className={s.help}>{orders.length === 1 ? `Pedido ${orders[0]}` : `Pedidos ${orders.slice(0, -1).join(", ")} y ${orders[orders.length - 1]}`}, contra entrega</p>
                    </div>
                    <strong>{plus(f.cash)}</strong>
                  </li>
                )}
                <li><p style={{ fontWeight: 600 }}>{net < 0 ? "Resta de tu saldo" : "Suma a tu saldo"}</p><strong>{plus(net)}</strong></li>
              </ul>
            </section>
          );
        })}

        {/* E5 (Pencil t2Ad7): cash the fleet's drivers collected for its stores, which leaves its balance. */}
        {fleetView && storeCash > 0 && (
          <section className={`${s.card} ${s.cardFlush}`} aria-labelledby="settle-store-cash">
            <div className={s.cardHead} style={{ padding: "24px 24px 0" }}>
              <h2 id="settle-store-cash" className={s.cardTitle}>Efectivo de tiendas</h2>
              <p className={s.help}>Hoy, lo que tus repartidores cobraron contra entrega para tus tiendas. Te lo rinden a ti y se descuenta de tu saldo.</p>
            </div>
            <ul className={s.depositList}>
              {fleet!.stores.filter((x) => x.cash > 0).map((x) => {
                const orders = x.cashOrders.map((o) => `#${o}`);
                return (
                  <li key={x.id}>
                    <div><p>{x.name}</p><p className={s.help}>{orders.length === 1 ? `Pedido ${orders[0]}` : `Pedidos ${orders.slice(0, -1).join(", ")} y ${orders[orders.length - 1]}`}</p></div>
                    <strong>{formatMoney(x.cash)}</strong>
                  </li>
                );
              })}
              <li><p style={{ fontWeight: 600 }}>Total que sale de tu saldo</p><strong>{signed(-storeCash)}</strong></li>
            </ul>
          </section>
        )}
        </div>
      </div>
    </>
  );
}

function BankAccountForm({ banks, initial, onCancel, onSaved }: { banks: string[]; initial: BankAccount | null; onCancel: () => void; onSaved: (a: BankAccount) => void }) {
  const [bank, setBank] = useState(initial?.bank ?? "");
  const [accountType, setAccountType] = useState<BankAccount["accountType"]>(initial?.accountType ?? "SAVINGS");
  const [accountNumber, setAccountNumber] = useState(initial?.accountNumber ?? "");
  const [holderName, setHolderName] = useState(initial?.holderName ?? "");
  const [holderDocument, setHolderDocument] = useState(initial?.holderDocument ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await saveBankAccount({ bank, accountType, accountNumber, holderName, holderDocument });
      onSaved(r.account);
    } catch (cause) {
      setError(message(cause, "No pudimos guardar la cuenta. Inténtalo otra vez."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={s.card} onSubmit={submit} aria-labelledby="bank-form">
      <div className={s.cardHead}>
        <h2 id="bank-form" className={s.cardTitle}>Cuenta bancaria</h2>
        <p className={s.help}>Aquí depositamos tus ventas con QR. Puede ser de cualquier banco, a tu nombre o al de tu negocio.</p>
      </div>
      <label className={s.label}>Banco
        <select className={s.input} required value={bank} onChange={(e) => setBank(e.target.value)}>
          <option value="" disabled>Elige el banco</option>
          {banks.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      </label>
      <fieldset className={s.fieldsetPlain}>
        <legend className={s.labelText}>Tipo de cuenta</legend>
        <div className={s.segments}>
          {(["SAVINGS", "CHECKING"] as const).map((t) => (
            <label key={t} className={s.segOption}><input type="radio" name="account-type" value={t} checked={accountType === t} onChange={() => setAccountType(t)} />{typeName(t)}</label>
          ))}
        </div>
      </fieldset>
      <label className={s.label}>Número de cuenta<input className={s.input} required inputMode="numeric" autoComplete="off" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} /></label>
      <label className={s.label}>Titular<input className={s.input} required autoComplete="name" value={holderName} onChange={(e) => setHolderName(e.target.value)} /></label>
      <label className={s.label}>CI o NIT del titular<input className={s.input} required autoComplete="off" value={holderDocument} onChange={(e) => setHolderDocument(e.target.value)} /></label>
      <p className={s.help}>Revisamos la cuenta antes del primer depósito. Si la cambias, el depósito de ese día espera la revisión.</p>
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      <div className={s.row} style={{ justifyContent: "flex-end" }}>
        <button type="button" className={s.btn} onClick={onCancel}>Cancelar</button>
        <button type="submit" className={s.btnPrimary} disabled={busy}>{busy ? "Guardando…" : "Guardar cuenta"}</button>
      </div>
    </form>
  );
}
