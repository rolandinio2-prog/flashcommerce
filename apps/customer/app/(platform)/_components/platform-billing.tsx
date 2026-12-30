"use client";

import { FlashApiError, type OfferedService } from "../../../lib/flash-api";
import { defaultOfferedFor, servicesFor } from "../../../lib/offered-services";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";

import {
  type CommissionOverview,
  type CommissionStatement,
  type DomainList,
  type PaymentMethod,
  type PlatformProduct,
  type PriceList,
  type Subscription,
  type TenantDetail,
  type VideoSettings,
  platformApi,
} from "../_lib/platform-api";
import { platformError } from "./platform-errors";
import { Field, Icon, PRODUCT_LABEL, Switch, longDate, money, s, shortDate } from "./platform-ui";

const METHOD_LABEL: Record<PaymentMethod, string> = { CASH: "Efectivo", TRANSFER: "Transferencia", QR: "QR", OTHER: "Otro" };
const METHODS = Object.keys(METHOD_LABEL) as PaymentMethod[];

/** Today in Bolivia, as the API counts it (billing-rules.ts todayIn). */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/La_Paz" }).format(new Date());
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => iso(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000);
export function addMonths(d: string, months: number) {
  const m = +d.slice(5, 7) - 1 + months;
  const year = +d.slice(0, 4) + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  const day = Math.min(+d.slice(8, 10), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  return iso(Date.UTC(year, month, day));
}
/** An upgrade pays the plan difference for the days left: no extra months. */
const paidFor = (months: number) => (months === 0 ? "Diferencia de plan" : `${months} ${months === 1 ? "mes" : "meses"}`);
/** Same rule as the API (extendPaidUntil): an expired business starts over from today. */
const extendPaidUntil = (paidUntil: string, months: number) =>
  paidUntil >= today() ? addMonths(paidUntil, months) : addDays(addMonths(today(), months), -1);

export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    load().then((d) => alive && setData(d), (e: unknown) => alive && setError(platformError(e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callers pass the ids the request depends on
  }, deps);
  return [data, setData, error, setError] as const;
}

export function Card({ title, help, children, id }: { title: string; help?: string; children: ReactNode; id?: string }) {
  const titleId = id ?? `card-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section className={s.card} aria-labelledby={titleId}>
      <div className={s.cardHead}>
        <h2 id={titleId} className={s.cardTitle}>{title}</h2>
        {help && <p className={s.help}>{help}</p>}
      </div>
      {children}
    </section>
  );
}

export const Loading = ({ error, what }: { error: string | null; what: string }) => (
  <div className={s.cardBody}>{error ? <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p> : <p role="status" className={s.help}>Cargando {what}…</p>}</div>
);

export function SidePanel({ title, help, onClose, children }: { title: string; help?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (e.key !== "Tab" || !ref.current) return;
      const f = ref.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select, textarea, a[href]");
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);
  return (
    <>
      <div className={s.scrim} onClick={onClose} aria-hidden="true" />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="panel-title" className={s.panel}>
        <div className={s.row} style={{ alignItems: "flex-start" }}>
          <div className={s.grow}>
            <h2 id="panel-title" className={s.title} style={{ fontSize: 22 }}>{title}</h2>
            {help && <p className={s.help} style={{ fontSize: 14 }}>{help}</p>}
          </div>
          <button type="button" className={s.iconBtn} aria-label="Cerrar" onClick={onClose} autoFocus><Icon name="x" /></button>
        </div>
        {children}
      </div>
    </>
  );
}

function Options<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className={s.field} role="group" aria-labelledby={`opt-${label.replace(/W+/g, "-")}`}>
      <span id={`opt-${label.replace(/W+/g, "-")}`}>{label}</span>
      <div className={s.segmented}>
        {options.map(([v, l]) => (
          <button key={v} type="button" className={s.option} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>
        ))}
      </div>
    </div>
  );
}

/** P2 «Registrar pago»: months, amount, method and reference, with the resulting paid-until date. */
function PaymentPanel({ tenantId, tenantName, sub, onClose, onSaved }: { tenantId: string; tenantName: string; sub: Subscription; onClose: (failed: boolean) => void; onSaved: (s: Subscription) => void }) {
  const [months, setMonths] = useState("1");
  const [other, setOther] = useState(false);
  const [amount, setAmount] = useState(String(sub.monthlyAmount));
  const [method, setMethod] = useState<PaymentMethod>("TRANSFER");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One per open panel: if the answer is lost, pressing again does not add the months twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const n = Number(months);
  const validMonths = Number.isInteger(n) && n >= 1 && n <= 24;
  const validAmount = amount.trim() !== "" && Number(amount) >= 0;
  // After a failed try the payment may be saved: closing reads the subscription again.
  const close = () => onClose(error !== null);
  const pickMonths = (m: string) => { setMonths(m); setAmount(String(Math.round(sub.monthlyAmount * Number(m) * 100) / 100)); };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!validMonths || !validAmount) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(await platformApi.recordPayment(tenantId, { months: n, amount: Number(amount), method, reference: reference.trim() || undefined, requestId }));
    } catch (err) {
      setError(err instanceof FlashApiError ? platformError(err) : "Se cortó la conexión y no sabemos si el pago se guardó. Vuelve a tocar «Registrar pago»: no se registrará dos veces.");
      setBusy(false);
    }
  }

  return (
    <SidePanel title="Registrar pago" help={`${tenantName}. Monto mensual ${money(sub.monthlyAmount)}.`} onClose={close}>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1 }}>
        <div className={s.field} role="group" aria-labelledby="months-label">
          <span id="months-label">Meses que paga</span>
          <div className={s.segmented}>
            {["1", "3", "6", "12"].map((m) => (
              <button key={m} type="button" className={s.option} aria-pressed={!other && months === m} onClick={() => { setOther(false); pickMonths(m); }}>{m}</button>
            ))}
            <button type="button" className={s.option} aria-pressed={other} onClick={() => setOther(true)}>Otro</button>
          </div>
          {other && (
            <input className={s.input} aria-label="Cantidad de meses" inputMode="numeric" value={months} aria-invalid={!validMonths} aria-describedby={validMonths ? undefined : "months-error"} onChange={(e) => pickMonths(e.target.value.replace(/\D/g, ""))} />
          )}
          {other && !validMonths && <span id="months-error" className={s.fieldError}>De 1 a 24 meses.</span>}
        </div>
        <Field label="Monto recibido (Bs)" error={validAmount ? null : "Escribe el monto que recibiste."} help="Puedes cambiarlo si cobraste otro monto. Queda registrado tal cual.">
          <input className={s.input} inputMode="decimal" value={amount} aria-invalid={!validAmount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
        </Field>
        <Options label="Forma de pago" value={method} options={METHODS.map((m) => [m, m === "OTHER" ? "Otra" : METHOD_LABEL[m]])} onChange={setMethod} />
        <Field label="Referencia (opcional)" help="Número de transferencia o recibo. No incluyas datos de tarjetas.">
          <input className={s.input} value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} />
        </Field>
        {validMonths && sub.paidUntil && (
          <div className={s.result} role="status">
            <p className={s.resultTitle}>Quedará pagado hasta el {longDate(extendPaidUntil(sub.paidUntil, n))}</p>
            <p>{sub.paidUntil < today() ? "Como ya venció, el mes se cuenta desde hoy. " : ""}{sub.state === "GRACE" || sub.state === "OVERDUE" ? "El negocio sale de gracia al guardar; si fue un error, puedes anular el pago." : "Si fue un error, puedes anular el pago."}</p>
          </div>
        )}
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        <div className={s.panelFoot}>
          <button type="button" className={s.btn} onClick={close}>Cancelar</button>
          <button type="submit" className={s.btnPrimary} disabled={busy || !validMonths || !validAmount}>
            {busy ? "Registrando…" : `Registrar pago de ${validAmount ? money(Number(amount)) : "Bs 0"}`}
          </button>
        </div>
      </form>
    </SidePanel>
  );
}

/** Asks a reason before an action (void a payment, waive a commission, suspend). */
export function ReasonPanel({ title, help, action, danger, fields, onClose, onConfirm }: { title: string; help: string; action: string; danger?: boolean; fields?: { value: string; label: string }[]; onClose: () => void; onConfirm: (reason: string, field: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [field, setField] = useState(fields?.[0]?.value ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <SidePanel title={title} help={help} onClose={onClose}>
      <form
        style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!reason.trim()) return;
          setBusy(true);
          setError(null);
          onConfirm(reason.trim(), field).catch((err: unknown) => { setError(platformError(err)); setBusy(false); });
        }}
      >
        {fields && (
          <Field label="Qué dato debe corregir">
            <select className={s.input} value={field} onChange={(e) => setField(e.target.value)}>
              {fields.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </Field>
        )}
        <Field label="Motivo" help="Queda en la actividad del negocio.">
          <input className={s.input} required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        <div className={s.panelFoot}>
          <button type="button" className={s.btn} onClick={onClose}>Cancelar</button>
          <button type="submit" className={danger ? s.btnPrimary : s.btnDark} disabled={busy || !reason.trim()}>{busy ? "Guardando…" : action}</button>
        </div>
      </form>
    </SidePanel>
  );
}

/** Starts billing (or edits it): paid-until date and an optional monthly amount of its own. */
function AssignPanel({ tenantId, sub, onClose, onSaved }: { tenantId: string; sub: Subscription; onClose: () => void; onSaved: (s: Subscription) => void }) {
  const [paidUntil, setPaidUntil] = useState(sub.paidUntil ?? addDays(addMonths(today(), 1), -1));
  const [own, setOwn] = useState(sub.monthlyPriceOverride == null ? "" : String(sub.monthlyPriceOverride));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <SidePanel title={sub.exempt ? "Empezar a cobrar" : "Cambiar fecha o monto"} help="El negocio se cobra desde la fecha que elijas." onClose={onClose}>
      <form
        style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1 }}
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          platformApi.assignSubscription(tenantId, { paidUntil, monthlyPriceOverride: own.trim() === "" ? null : Number(own) }).then(onSaved, (err: unknown) => { setError(platformError(err)); setBusy(false); });
        }}
      >
        <Field label="Pagado hasta (incluido)"><input className={s.input} type="date" required value={paidUntil} onChange={(e) => setPaidUntil(e.target.value)} /></Field>
        <Field label="Monto propio por mes (opcional)" help={`Si lo dejas vacío, paga la suma de sus productos: ${money(sub.monthlyAmount)}.`}>
          <input className={s.input} inputMode="decimal" value={own} onChange={(e) => setOwn(e.target.value.replace(",", "."))} />
        </Field>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        <div className={s.panelFoot}>
          <button type="button" className={s.btn} onClick={onClose}>Cancelar</button>
          <button type="submit" className={s.btnDark} disabled={busy}>{busy ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
    </SidePanel>
  );
}

export type SubscriptionPanel = "pay" | "assign" | null;

/** P2 «Suscripción»: state band, facts and payments (only the latest can be voided). */
export function SubscriptionCard({ tenant, prices, panel, setPanel, onChanged }: {
  tenant: TenantDetail;
  prices: PriceList | null;
  panel: SubscriptionPanel;
  setPanel: (p: SubscriptionPanel) => void;
  onChanged: (sub: Subscription) => void;
}) {
  const [check, setCheck] = useState(0);
  const [sub, setSub, error] = useLoad(() => platformApi.getSubscription(tenant.id), [tenant.id, check]);
  const [voiding, setVoiding] = useState<string | null>(null);
  const saved = (next: Subscription) => {
    setSub(next);
    setPanel(null);
    setVoiding(null);
    onChanged(next);
  };

  if (!sub) return <Card title="Suscripción"><Loading error={error} what="la suscripción" /></Card>;
  const active = (Object.keys(tenant.products) as PlatformProduct[]).filter((p) => tenant.products[p]);
  const breakdown = sub.monthlyPriceOverride != null
    ? "Monto propio del negocio"
    : prices ? active.map((p) => `${PRODUCT_LABEL[p]} ${money(prices.prices[p] ?? 0)}`).join(", ") : "";
  const latest = sub.payments.find((p) => !p.voidedAt);

  let band: ReactNode = null;
  if (sub.exempt) band = <div className={s.band} style={{ background: "var(--fondo)" }}><Icon name="alert" />Exento: no se cobra ni se suspende solo.</div>;
  else if (sub.state === "GRACE")
    band = <div className={`${s.band} ${s.bad}`}><Icon name="alert" />Venció el {longDate(sub.paidUntil!)}. Si no registras un pago, el negocio se suspende el {longDate(sub.suspendsOn!)} y su tienda deja de recibir pedidos.</div>;
  else if (sub.state === "OVERDUE")
    band = <div className={`${s.band} ${s.bad}`}><Icon name="alert" />Venció el {longDate(sub.paidUntil!)} y el negocio está suspendido. Al registrar un pago se reactiva.</div>;
  else if (sub.state === "DUE_SOON")
    band = <div className={s.band} style={{ background: "var(--fondo)" }}><Icon name="alert" />Vence en {sub.daysLeft} {sub.daysLeft === 1 ? "día" : "días"}, el {longDate(sub.paidUntil!)}.</div>;

  return (
    <Card title="Suscripción">
      {band}
      <div className={s.facts}>
        <div>
          <p className={s.factLabel}>Pagado hasta</p>
          <p className={s.factValue}>{sub.paidUntil ? longDate(sub.paidUntil) : "Sin fecha"}</p>
          <p className={s.help}>{sub.daysLeft == null ? "Exento" : sub.daysLeft >= 0 ? `Faltan ${sub.daysLeft} días` : `Hace ${-sub.daysLeft} días`}</p>
        </div>
        <div>
          <p className={s.factLabel}>Monto mensual</p>
          <p className={s.factValue}>{money(sub.monthlyAmount)}</p>
          <p className={s.help}>{breakdown}</p>
        </div>
        <div>
          <p className={s.factLabel}>Último pago</p>
          <p className={s.factValue}>{latest ? money(latest.amount) : "Ninguno"}</p>
          <p className={s.help}>{latest ? `${paidFor(latest.months)}, el ${longDate(latest.createdAt)}` : "Todavía no hay pagos"}</p>
        </div>
      </div>
      <div className={s.cardBody} style={{ paddingTop: 0 }}>
        <div className={s.row} style={{ flexWrap: "wrap" }}>
          <button type="button" className={s.btn} onClick={() => setPanel("assign")}>{sub.exempt ? "Empezar a cobrar" : "Cambiar fecha o monto"}</button>
        </div>
      </div>
      {sub.payments.length > 0 && (
        <>
          <h3 className={s.subHead}>Pagos</h3>
          <div style={{ overflowX: "auto" }}>
            <table className={s.innerTable}>
              <thead><tr><th>Fecha</th><th>Periodo</th><th>Forma de pago</th><th className={s.wideOnly}>Registró</th><th className={s.num}>Monto</th><th><span className="sr-only">Acciones</span></th></tr></thead>
              <tbody>
                {sub.payments.map((p) => (
                  <tr key={p.id} className={p.voidedAt ? s.voided : undefined}>
                    <td>{shortDate(p.createdAt)}</td>
                    <td>{p.voidedAt ? `Anulado: ${p.voidReason ?? "sin motivo"}` : `${paidFor(p.months)}, hasta el ${longDate(p.paidUntilAfter)}`}</td>
                    <td>{METHOD_LABEL[p.method]}{p.reference ? `, ${p.reference}` : ""}</td>
                    <td className={s.wideOnly}>{p.operator ?? "Sin dato"}</td>
                    <td className={s.num}>{money(p.amount)}</td>
                    <td className={s.num}>
                      {latest?.id === p.id && !sub.exempt && <button type="button" className={`${s.btnQuiet} ${s.btnDanger}`} onClick={() => setVoiding(p.id)}>Anular</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {panel === "pay" && !sub.exempt && <PaymentPanel tenantId={tenant.id} tenantName={tenant.name} sub={sub} onClose={(failed) => { setPanel(null); if (failed) { setSub(null); setCheck((n) => n + 1); } }} onSaved={saved} />}
      {panel === "pay" && sub.exempt && <AssignPanel tenantId={tenant.id} sub={sub} onClose={() => setPanel(null)} onSaved={saved} />}
      {panel === "assign" && <AssignPanel tenantId={tenant.id} sub={sub} onClose={() => setPanel(null)} onSaved={saved} />}
      {voiding && latest && (
        <ReasonPanel
          title={`Anular el pago de ${money(latest.amount)}`}
          help={`El negocio vuelve a quedar pagado hasta el ${longDate(latest.paidUntilBefore)}.`}
          action="Anular pago"
          danger
          onClose={() => setVoiding(null)}
          onConfirm={async (reason) => saved(await platformApi.voidPayment(tenant.id, voiding, reason))}
        />
      )}
    </Card>
  );
}

const COMMISSION_CHIP: Record<CommissionStatement["status"], [string, string]> = {
  OPEN: ["Mes en curso", ""],
  DUE: ["Por cobrar", s.chipBad],
  PAID: ["Cobrada", s.chipOk],
  WAIVED: ["No se cobra", s.chipMuted],
};
const monthName = (period: string) => {
  const m = new Date(`${period}T12:00:00`).toLocaleDateString("es-BO", { month: "long" });
  return m.charAt(0).toUpperCase() + m.slice(1);
};

/** Collects one closed month: method and reference. */
function CollectPanel({ statement, onClose, onConfirm }: { statement: CommissionStatement; onClose: () => void; onConfirm: (method: PaymentMethod, reference?: string) => Promise<void> }) {
  const [method, setMethod] = useState<PaymentMethod>("TRANSFER");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <SidePanel title={`Registrar cobro de ${monthName(statement.period).toLowerCase()}`} help={`Comisión de ${money(statement.totalCommission)} sobre ${money(statement.storeSales + statement.liveSales)} en ventas.`} onClose={onClose}>
      <form
        style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1 }}
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          onConfirm(method, reference.trim() || undefined).catch((err: unknown) => { setError(platformError(err)); setBusy(false); });
        }}
      >
        <Options label="Forma de pago" value={method} options={METHODS.map((m) => [m, m === "OTHER" ? "Otra" : METHOD_LABEL[m]])} onChange={setMethod} />
        <Field label="Referencia (opcional)" help="Número de transferencia o recibo."><input className={s.input} value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} /></Field>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        <div className={s.panelFoot}>
          <button type="button" className={s.btn} onClick={onClose}>Cancelar</button>
          <button type="submit" className={s.btnPrimary} disabled={busy}>{busy ? "Registrando…" : `Registrar cobro de ${money(statement.totalCommission)}`}</button>
        </div>
      </form>
    </SidePanel>
  );
}

/** P2 «Comisiones»: current month estimate and closed months to collect or waive. */
export function CommissionsCard({ tenantId, onChanged }: { tenantId: string; onChanged: () => void }) {
  const [data, setData, error] = useLoad(() => platformApi.getCommissions(tenantId), [tenantId]);
  const [collecting, setCollecting] = useState<CommissionStatement | null>(null);
  const [waiving, setWaiving] = useState<CommissionStatement | null>(null);
  const [rates, setRates] = useState(false);

  if (!data) return <Card title="Comisiones"><Loading error={error} what="las comisiones" /></Card>;
  const c = data.current;
  const done = (d: CommissionOverview) => { setData(d); setCollecting(null); setWaiving(null); onChanged(); };
  const help = `${c.storeRate} % de las ventas en línea pagadas${c.liveRate !== c.storeRate ? ` (${c.liveRate} % en vivo)` : ""}, sin el costo del envío. Las ventas en el local no pagan comisión.`;

  return (
    <Card title="Comisiones" help={help}>
      {!data.billed && <div className={s.band} style={{ background: "var(--fondo)" }}>Sin suscripción: se muestra lo que generaría, pero no se cierran meses ni se cobra.</div>}
      <div className={s.facts}>
        <div>
          <p className={s.factLabel}>{monthName(c.period)}, hasta hoy</p>
          <p className={s.factValue}>{money(c.totalCommission)}</p>
          <p className={s.help}>Estimado. Se cierra el 1 de {new Date(`${addMonths(c.period, 1)}T12:00:00`).toLocaleDateString("es-BO", { month: "long" })}.</p>
        </div>
        <div>
          <p className={s.factLabel}>Ventas en línea</p>
          <p className={s.factValue}>{money(c.storeSales + c.liveSales)}</p>
          <p className={s.help}>{c.orderCount} {c.orderCount === 1 ? "pedido pagado" : "pedidos pagados"}</p>
        </div>
      </div>
      {data.statements.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table className={s.innerTable}>
            <thead><tr><th>Mes</th><th className={s.num}>Pedidos</th><th className={s.num}>Ventas</th><th className={s.num}>Comisión</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {data.statements.map((st) => {
                const [label, chip] = COMMISSION_CHIP[st.status];
                return (
                  <tr key={st.period}>
                    <td>{monthName(st.period)}</td>
                    <td className={s.num}>{st.orderCount}</td>
                    <td className={s.num}>{money(st.storeSales + st.liveSales)}</td>
                    <td className={s.num}>{money(st.totalCommission)}</td>
                    <td><span className={`${s.chip} ${chip}`} title={st.status === "WAIVED" ? st.waiveReason ?? undefined : undefined}>{label}</span></td>
                    <td>
                      {st.status === "DUE" && st.id && (
                        <div className={s.actions}>
                          <button type="button" className={s.btnQuiet} onClick={() => setWaiving(st)}>No cobrar</button>
                          <button type="button" className={s.btnOutline} onClick={() => setCollecting(st)}>Registrar cobro</button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data.billed && (
        <div className={s.cardBody} style={{ paddingTop: 16 }}>
          <button type="button" className={s.btn} style={{ alignSelf: "flex-start" }} onClick={() => setRates(true)}>
            {data.overrides.commerce != null || data.overrides.live != null ? "Cambiar comisión propia" : "Poner una comisión propia"}
          </button>
        </div>
      )}
      {collecting?.id && (
        <CollectPanel statement={collecting} onClose={() => setCollecting(null)} onConfirm={async (method, reference) => done(await platformApi.resolveCommission(tenantId, collecting.id!, { action: "PAY", method, reference }))} />
      )}
      {waiving?.id && (
        <ReasonPanel
          title={`No cobrar ${monthName(waiving.period).toLowerCase()}`}
          help={`La comisión de ${money(waiving.totalCommission)} queda como «No se cobra».`}
          action="No cobrar"
          onClose={() => setWaiving(null)}
          onConfirm={async (reason) => done(await platformApi.resolveCommission(tenantId, waiving.id!, { action: "WAIVE", reason }))}
        />
      )}
      {rates && <RatesPanel data={data} tenantId={tenantId} onClose={() => setRates(false)} onSaved={done} />}
    </Card>
  );
}

function RatesPanel({ data, tenantId, onClose, onSaved }: { data: CommissionOverview; tenantId: string; onClose: () => void; onSaved: (d: CommissionOverview) => void }) {
  const [commerce, setCommerce] = useState(data.overrides.commerce == null ? "" : String(data.overrides.commerce));
  const [live, setLive] = useState(data.overrides.live == null ? "" : String(data.overrides.live));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <SidePanel title="Comisión propia" help="Vacío usa la comisión normal. Se aplica a los meses que aún no se cerraron." onClose={onClose}>
      <form
        style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1 }}
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          platformApi.setCommissionOverrides(tenantId, { commerce: commerce === "" ? null : Number(commerce), live: live === "" ? null : Number(live) })
            .then(onSaved, (err: unknown) => { setError(platformError(err)); setBusy(false); });
        }}
      >
        <Field label="Ventas de la tienda (%)"><input className={s.input} inputMode="decimal" value={commerce} placeholder={`Normal: ${data.current.storeRate}`} onChange={(e) => setCommerce(e.target.value.replace(",", "."))} /></Field>
        <Field label="Ventas en vivo (%)"><input className={s.input} inputMode="decimal" value={live} placeholder={`Normal: ${data.current.liveRate}`} onChange={(e) => setLive(e.target.value.replace(",", "."))} /></Field>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        <div className={s.panelFoot}>
          <button type="button" className={s.btn} onClick={onClose}>Cancelar</button>
          <button type="submit" className={s.btnDark} disabled={busy}>{busy ? "Guardando…" : "Guardar comisión"}</button>
        </div>
      </form>
    </SidePanel>
  );
}

/** P2 «Productos contratados»: one switch per product with its monthly price. */
export function ProductsCard({ tenant, prices, onSaved }: { tenant: TenantDetail; prices: PriceList | null; onSaved: (t: TenantDetail) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = (Object.keys(tenant.products) as PlatformProduct[]).filter((p) => tenant.products[p]);
  async function toggle(p: PlatformProduct, on: boolean) {
    const next = on ? [...active, p] : active.filter((x) => x !== p);
    if (!next.length) return setError("Un negocio necesita al menos un producto. Para cortarlo, suspéndelo.");
    setBusy(true);
    setError(null);
    try {
      onSaved(await platformApi.setProducts(tenant.id, next));
    } catch (e) {
      setError(platformError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Productos contratados" help="Cambia lo que el negocio puede usar y su monto mensual.">
      <div className={s.cardBody}>
        <div className={s.list}>
          {(Object.keys(PRODUCT_LABEL) as PlatformProduct[]).map((p) => (
            <div key={p} className={s.listRow}>
              <div className={s.grow}>
                <p className={s.rowName}>{PRODUCT_LABEL[p]}{prices ? `, ${money(prices.prices[p] ?? 0)} al mes` : ""}</p>
                <p className={s.help}>{{ COMMERCE: "Tienda, pedidos y caja", DELIVERY: "Envíos con repartidores propios", LIVE: "Transmisiones y videos en vivo" }[p]}</p>
              </div>
              <Switch checked={tenant.products[p]} label={PRODUCT_LABEL[p]} disabled={busy} onChange={(v) => void toggle(p, v)} />
            </div>
          ))}
        </div>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      </div>
    </Card>
  );
}

/** P5 «Servicios» (design cgXBO): what the business offers its customers; tables and reservations only for Comida. */
export function ServicesCard({ tenant, onSaved }: { tenant: TenantDetail; onSaved: (t: TenantDetail) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = tenant.services ?? defaultOfferedFor(tenant.businessCategory);
  async function toggle(k: OfferedService, on: boolean) {
    setBusy(true);
    setError(null);
    try {
      onSaved(await platformApi.setServices(tenant.id, on ? [...current, k] : current.filter((x) => x !== k)));
    } catch (e) {
      setError(platformError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Servicios" help="Lo que este negocio ofrece a sus clientes. Lo que se apaga no aparece en su tienda ni en su panel.">
      <div className={s.cardBody}>
        <div className={s.list}>
          {servicesFor(tenant.businessCategory).map((x) => (
            <div key={x.key} className={s.listRow}>
              <div className={s.grow}>
                <p className={s.rowName}>{x.name}</p>
                <p className={s.help}>{x.key === "DELIVERY" ? (tenant.products.DELIVERY ? "Con repartidores FastPay o con su propio delivery" : "Con su propio delivery, pagado con QR") : x.short}</p>
              </div>
              <Switch checked={current.includes(x.key)} label={x.name} disabled={busy} onChange={(v) => void toggle(x.key, v)} />
            </div>
          ))}
        </div>
        {tenant.businessCategory !== "COMIDA" && <p className={s.help}>«Comer en el local» y «Reservas» son solo para el rubro Comida.</p>}
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      </div>
    </Card>
  );
}

const storeUrl = (sub: string) => {
  const staging = typeof window !== "undefined" && window.location.hostname.startsWith("staging");
  return `${sub}${staging ? "-staging" : ""}.fastpay.com.bo`;
};

/** P2 «Tienda»: subdomain, own domain and product videos. */
export function StoreCard({ tenant, onSaved }: { tenant: TenantDetail; onSaved: (t: TenantDetail) => void }) {
  const [domains, setDomains] = useLoad(() => platformApi.getDomains(tenant.id), [tenant.id]);
  const [videos, setVideos] = useLoad(() => platformApi.getVideoSettings(tenant.id), [tenant.id]);
  const [panel, setPanel] = useState<"subdomain" | "domain" | "videos" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const domain = domains?.domains[0];
  const DOMAIN_STATE = { PENDING: "esperando el DNS", ACTIVE: "activo", FAILED: "rechazado" } as const;

  async function toggleVideos(v: VideoSettings) {
    setBusy(true);
    setError(null);
    try {
      setVideos(await platformApi.setVideoSettings(tenant.id, { enabled: !v.enabled }));
    } catch (e) {
      setError(platformError(e));
    } finally {
      setBusy(false);
    }
  }

  const rows: [string, string, ReactNode][] = [
    ["Subdominio", tenant.storeSubdomain ? storeUrl(tenant.storeSubdomain) : "Sin subdominio", <button key="s" type="button" className={s.btn} onClick={() => setPanel("subdomain")}>{tenant.storeSubdomain ? "Cambiar" : "Agregar"}</button>],
    ["Dominio propio", domains ? (domain ? `${domain.hostname}, ${domain.status === "ACTIVE" && domain.unreachableSince ? "no responde" : DOMAIN_STATE[domain.status]}` : domains.provider ? "Sin dominio propio" : "No disponible en la plataforma") : "Cargando…",
      domains?.provider ? <button key="d" type="button" className={s.btn} onClick={() => setPanel("domain")}>{domain ? "Revisar" : "Agregar"}</button> : null],
    ["Videos de productos", videos ? (videos.enabled ? `Activados, ${videos.used} de ${videos.limit}` : "Desactivados") : "Cargando…",
      videos ? <button key="v" type="button" className={s.btn} disabled={busy} onClick={() => void toggleVideos(videos)}>{videos.enabled ? "Desactivar" : "Activar"}</button> : null],
  ];

  return (
    <Card title="Tienda">
      <div className={s.cardBody}>
        <div className={s.list}>
          {rows.map(([label, value, action]) => (
            <div key={label} className={s.listRow}>
              <div className={s.grow}><p className={s.label}>{label}</p><p className={s.value}>{value}</p></div>
              {action}
            </div>
          ))}
        </div>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      </div>
      {panel === "subdomain" && <SubdomainPanel tenant={tenant} onClose={() => setPanel(null)} onSaved={(t) => { setPanel(null); onSaved(t); }} />}
      {panel === "domain" && domains && <DomainPanel tenantId={tenant.id} data={domains} onClose={() => setPanel(null)} onChange={setDomains} />}
    </Card>
  );
}

function SubdomainPanel({ tenant, onClose, onSaved }: { tenant: TenantDetail; onClose: () => void; onSaved: (t: TenantDetail) => void }) {
  const [value, setValue] = useState(tenant.storeSubdomain ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = (sub: string) => {
    setBusy(true);
    setError(null);
    platformApi.setSubdomain(tenant.id, sub).then(onSaved, (err: unknown) => { setError(platformError(err)); setBusy(false); });
  };
  return (
    <SidePanel title="Subdominio de la tienda" help="La dirección donde los clientes abren la tienda. Si la cambias, la anterior queda reservada y lleva a la nueva." onClose={onClose}>
      <form style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1 }} onSubmit={(e) => { e.preventDefault(); save(value.trim()); }}>
        <Field label="Subdominio" error={error} help={`Minúsculas, números y guion. Quedará ${storeUrl(value || "subdominio")}.`}>
          <input className={s.input} value={value} maxLength={40} aria-invalid={!!error} placeholder={tenant.code.toLowerCase()} onChange={(e) => setValue(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} />
        </Field>
        <div className={s.panelFoot}>
          <button type="button" className={s.btn} onClick={onClose}>Cancelar</button>
          <button type="submit" className={s.btnDark} disabled={busy || !value || value === tenant.storeSubdomain}>{busy ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
    </SidePanel>
  );
}

const PURPOSE = { routing: "Apunta el dominio a FastPay", ownership: "Demuestra que el dominio es del negocio", certificate: "Permite el certificado HTTPS" } as const;

function DomainPanel({ tenantId, data, onClose, onChange }: { tenantId: string; data: DomainList; onClose: () => void; onChange: (d: DomainList) => void }) {
  const [hostname, setHostname] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const run = (action: () => Promise<DomainList>) => {
    setBusy(true);
    setError(null);
    action().then((d) => { onChange(d); setBusy(false); }, (err: unknown) => { setError(platformError(err)); setBusy(false); });
  };
  return (
    <SidePanel title="Dominio propio" help="Recomendado: un subdominio como tienda.minegocio.com, con un registro CNAME." onClose={onClose}>
      {data.domains.map((d) => (
        <div key={d.id} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <p className={s.rowName}>{d.hostname}</p>
          <p className={s.help}>{d.status === "ACTIVE" ? (d.unreachableSince ? "El dominio no responde y los enlaces de la tienda usan su subdominio. El negocio debe revisar que esté pagado y que su DNS tenga estos registros:" : "Activo: la tienda ya abre en este dominio.") : d.status === "FAILED" ? d.error ?? "Rechazado." : "Esperando el DNS. El negocio debe agregar estos registros:"}</p>
          {(d.status !== "ACTIVE" || d.unreachableSince) && d.dnsRecords.map((r) => (
            <div key={`${r.type}${r.name}`} className={s.credRow} style={{ flexDirection: "column", alignItems: "stretch", gap: 2 }}>
              <p className={s.label}>{r.type}, {PURPOSE[r.purpose]}</p>
              <p className={s.value}>{r.name}</p>
              <p className={s.value}>{r.value}</p>
            </div>
          ))}
          {d.error && (d.status === "PENDING" || d.unreachableSince) && <p role="status" className={s.help}>Respuesta de Cloudflare: {d.error}</p>}
          <div className={s.row}>
            {(d.status !== "ACTIVE" || d.unreachableSince) && <button type="button" className={s.btn} disabled={busy} onClick={() => run(() => platformApi.checkDomain(tenantId, d.id))}>Verificar ahora</button>}
            <button type="button" className={`${s.btnQuiet} ${s.btnDanger}`} disabled={busy} onClick={() => setRemoving(d.id)}>Quitar</button>
          </div>
          {removing === d.id && (
            <div className={s.result} role="group" aria-label={`Quitar ${d.hostname}`}>
              <p className={s.resultTitle}>¿Quitar {d.hostname}?</p>
              <p>La tienda dejará de abrir en ese dominio.</p>
              <div className={s.row}>
                <button type="button" className={s.btn} onClick={() => setRemoving(null)}>Cancelar</button>
                <button type="button" className={s.btnPrimary} disabled={busy} autoFocus onClick={() => { setRemoving(null); run(() => platformApi.removeDomain(tenantId, d.id)); }}>Quitar dominio</button>
              </div>
            </div>
          )}
        </div>
      ))}
      {data.domains.length < data.max && (
        <form style={{ display: "flex", flexDirection: "column", gap: 12 }} onSubmit={(e) => { e.preventDefault(); run(() => platformApi.addDomain(tenantId, hostname)); setHostname(""); }}>
          <Field label="Dominio del negocio"><input className={s.input} value={hostname} required maxLength={253} placeholder="tienda.minegocio.com" onChange={(e) => setHostname(e.target.value)} /></Field>
          <button type="submit" className={s.btnDark} style={{ alignSelf: "flex-start" }} disabled={busy || !hostname.trim()}>Agregar dominio</button>
        </form>
      )}
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
    </SidePanel>
  );
}

/** «Precios»: monthly price per product and the normal commission rates. */
export function PricesPage() {
  const [list, setList, error, setError] = useLoad(() => platformApi.getPrices(), []);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const values = draft ?? (list ? {
    ...Object.fromEntries(Object.entries(list.prices).map(([k, v]) => [k, String(v)])),
    RATE_COMMERCE: String(list.commissionRates?.COMMERCE ?? 0),
    RATE_LIVE: String(list.commissionRates?.LIVE ?? 0),
  } : null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!values) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await platformApi.setPrices(
        { COMMERCE: Number(values.COMMERCE), DELIVERY: Number(values.DELIVERY), LIVE: Number(values.LIVE) },
        { COMMERCE: Number(values.RATE_COMMERCE), LIVE: Number(values.RATE_LIVE) },
      );
      setList(saved);
      setDraft(null);
      setNotice("Precios guardados. Las comisiones nuevas se aplican a los meses que aún no se cerraron.");
    } catch (err) {
      setError(platformError(err));
    } finally {
      setBusy(false);
    }
  }
  const set = (k: string) => (e: { target: { value: string } }) => setDraft({ ...values!, [k]: e.target.value.replace(",", ".") });

  return (
    <>
      <div className={s.pageHead}>
        <div className={s.grow}>
          <h1 className={s.title}>Precios</h1>
          <p className={s.subtitle}>Cada negocio paga la suma de sus productos, salvo que tenga un monto propio, más la comisión de sus ventas en línea.</p>
        </div>
      </div>
      {!values ? <Loading error={error} what="los precios" /> : (
        <form onSubmit={save} className={s.card} style={{ maxWidth: 720 }} aria-labelledby="prices-title">
          <div className={s.cardHead}><h2 id="prices-title" className={s.cardTitle}>Precios mensuales por producto</h2></div>
          <div className={s.cardBody}>
            <div className={s.grid2}>
              {(Object.keys(PRODUCT_LABEL) as PlatformProduct[]).map((p) => (
                <Field key={p} label={`${PRODUCT_LABEL[p]} (Bs por mes)`}><input className={s.input} inputMode="decimal" value={values[p] ?? ""} onChange={set(p)} /></Field>
              ))}
            </div>
            <div className={s.grid2}>
              <Field label="Comisión de la tienda (%)"><input className={s.input} inputMode="decimal" value={values.RATE_COMMERCE} onChange={set("RATE_COMMERCE")} /></Field>
              <Field label="Comisión en vivo (%)"><input className={s.input} inputMode="decimal" value={values.RATE_LIVE} onChange={set("RATE_LIVE")} /></Field>
            </div>
            {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}
            {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
            <div className={s.actions}><button type="submit" className={s.btnPrimary} disabled={busy || !draft}>{busy ? "Guardando…" : "Guardar precios"}</button></div>
          </div>
        </form>
      )}
      <PlansCard />
    </>
  );
}

/** V5 «Planes» (design/signup, node k5rOIg): plan prices and free trial days of «Crear mi tienda». */
function PlansCard() {
  const [list, setList, error, setError] = useLoad(() => platformApi.getPlans(), []);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const values = draft ?? (list ? { ...Object.fromEntries(list.plans.map((p) => [p.code, String(p.monthlyPrice)])), TRIAL: String(list.trialDays) } : null);
  const invalid = !!values && (list?.plans.some((p) => !(Number(values[p.code]) > 0)) || !/^\d{1,2}$/.test(values.TRIAL) || Number(values.TRIAL) > 90);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!values || !list || invalid) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      setList(await platformApi.setPlans(Object.fromEntries(list.plans.map((p) => [p.code, Number(values[p.code])])), Number(values.TRIAL)));
      setDraft(null);
      setNotice("Precios guardados. Se cobran desde el próximo pago de cada tienda.");
    } catch (err) { setError(platformError(err)); } finally { setBusy(false); }
  }
  const set = (k: string) => (e: { target: { value: string } }) => setDraft({ ...values!, [k]: e.target.value.replace(",", ".") });

  return !values || !list ? <Loading error={error} what="los planes" /> : (
    <form onSubmit={save} className={s.card} style={{ maxWidth: 720, marginTop: 24 }} aria-labelledby="plans-title">
      <div className={s.cardHead}>
        <h2 id="plans-title" className={s.cardTitle}>Planes de «Crear mi tienda»</h2>
        <p className={s.subtitle}>Lo que ve un vendedor al crear su tienda. Un precio nuevo se cobra desde el próximo pago de cada tienda.</p>
      </div>
      <div className={s.cardBody}>
        <div className={s.grid2}>
          {list.plans.map((p) => (
            <Field key={p.code} label={`${p.name} (Bs por mes, ${p.stores} ${p.stores === 1 ? "tienda" : "tiendas"})`}><input className={s.input} inputMode="decimal" aria-invalid={!(Number(values[p.code]) > 0)} value={values[p.code] ?? ""} onChange={set(p.code)} /></Field>
          ))}
          <Field label="Prueba gratis al crear la tienda (días)"><input className={s.input} inputMode="numeric" value={values.TRIAL} onChange={set("TRIAL")} /></Field>
        </div>
        {invalid && <p role="alert" className={`${s.notice} ${s.bad}`}>Cada plan necesita un precio mayor a 0, y la prueba va de 0 a 90 días.</p>}
        {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        <div className={s.actions}><button type="submit" className={s.btnPrimary} disabled={busy || !draft || invalid}>{busy ? "Guardando…" : "Guardar planes"}</button></div>
      </div>
    </form>
  );
}
