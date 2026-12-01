"use client";

import { useEffect, useState } from "react";

import {
  type CommissionOverview,
  type CommissionStatement,
  type PaymentMethod,
  type PlatformProduct,
  type PriceList,
  type Subscription,
  type SubscriptionState,
  type VideoSettings,
  type CustomDomain,
  type DomainList,
  platformApi,
} from "../_lib/platform-api";
import { platformError } from "./platform-errors";

const input = "w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none";
const primary = "rounded-lg bg-zinc-950 px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const secondary = "rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-bold disabled:opacity-50";
const bs = (n: number) => `Bs ${n.toFixed(2)}`;
const fmtDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("es-BO", { day: "2-digit", month: "short", year: "numeric" });

export const STATE_LABEL: Record<SubscriptionState, string> = {
  ACTIVE: "Al día",
  DUE_SOON: "Por vencer",
  GRACE: "Vencida · en gracia",
  OVERDUE: "Vencida",
};
export const STATE_STYLE: Record<SubscriptionState, string> = {
  ACTIVE: "bg-emerald-100 text-emerald-800",
  DUE_SOON: "bg-amber-100 text-amber-800",
  GRACE: "bg-orange-100 text-orange-800",
  OVERDUE: "bg-red-100 text-red-800",
};
const METHOD_LABEL: Record<PaymentMethod, string> = { CASH: "Efectivo", TRANSFER: "Transferencia", QR: "QR", OTHER: "Otro" };
const PRODUCT_LABEL: Record<PlatformProduct, string> = { COMMERCE: "Comercio", DELIVERY: "Delivery", LIVE: "Live" };

function Field({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-bold uppercase tracking-wide text-zinc-500">{title}</span>
      {children}
    </label>
  );
}

/** Monthly price of each product; a business pays the sum of its active products. */
export function PriceEditor({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<PriceList | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [rates, setRates] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    platformApi.getPrices().then(
      (p) => {
        setList(p);
        setDraft(Object.fromEntries(Object.entries(p.prices).map(([k, v]) => [k, String(v)])));
        setRates(Object.fromEntries(Object.entries(p.commissionRates ?? {}).map(([k, v]) => [k, String(v)])));
      },
      (e: unknown) => setError(platformError(e)),
    );
  }, []);

  async function save() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await platformApi.setPrices(
        Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, Number(v)])) as Record<PlatformProduct, number>,
        { COMMERCE: Number(rates.COMMERCE ?? 0), LIVE: Number(rates.LIVE ?? 0) },
      );
      setList(saved);
      setNotice("Precios y comisiones guardados. Las comisiones se aplican a los meses que aún no se cerraron.");
    } catch (e) {
      setError(platformError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-black">Precios mensuales por producto</h2>
        <button type="button" className={secondary} onClick={onClose}>Cerrar</button>
      </div>
      {!list && !error && <p>Cargando…</p>}
      {list && (
        <div className="grid gap-3 sm:grid-cols-2">
          {(Object.keys(PRODUCT_LABEL) as PlatformProduct[]).map((p) => (
            <Field key={p} title={`${PRODUCT_LABEL[p]} (Bs por mes)`}>
              <input className={input} type="number" min={0} step="0.5" value={draft[p] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [p]: e.target.value }))} />
            </Field>
          ))}
        </div>
      )}
      {list && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field title="Comisión por ventas de tienda (%)">
            <input className={input} type="number" min={0} max={50} step="0.1" value={rates.COMMERCE ?? ""} onChange={(e) => setRates((d) => ({ ...d, COMMERCE: e.target.value }))} />
          </Field>
          <Field title="Comisión por ventas en vivo (%)">
            <input className={input} type="number" min={0} max={50} step="0.1" value={rates.LIVE ?? ""} onChange={(e) => setRates((d) => ({ ...d, LIVE: e.target.value }))} />
          </Field>
        </div>
      )}
      <p className="text-xs text-zinc-500">Cada negocio paga la suma de sus productos activos, salvo que tenga un precio especial, más la comisión sobre sus ventas en línea pagadas (sin envío).</p>
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="button" className={primary} disabled={busy || !list} onClick={() => void save()}>Guardar precios</button>
    </section>
  );
}

const COMMISSION_STATUS: Record<CommissionStatement["status"], [string, string]> = {
  OPEN: ["Mes en curso", "bg-zinc-100 text-zinc-700"],
  DUE: ["Por cobrar", "bg-amber-100 text-amber-800"],
  PAID: ["Pagada", "bg-emerald-100 text-emerald-800"],
  WAIVED: ["Condonada", "bg-zinc-100 text-zinc-600"],
};
const monthLabel = (period: string) => new Date(`${period}T12:00:00`).toLocaleDateString("es-BO", { month: "long", year: "numeric" });

/** R4e: commission on online sales. Current month estimate, closed months to collect, and special rates. */
export function CommissionsSection({ tenantId, onChanged }: { tenantId: string; onChanged: () => void }) {
  const [data, setData] = useState<CommissionOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [commerce, setCommerce] = useState("");
  const [live, setLive] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("TRANSFER");
  const [reference, setReference] = useState("");

  useEffect(() => {
    let alive = true;
    platformApi.getCommissions(tenantId).then(
      (d) => {
        if (!alive) return;
        setData(d);
        setCommerce(d.overrides.commerce == null ? "" : String(d.overrides.commerce));
        setLive(d.overrides.live == null ? "" : String(d.overrides.live));
      },
      (e: unknown) => alive && setError(platformError(e)),
    );
    return () => {
      alive = false;
    };
  }, [tenantId]);

  async function run(action: () => Promise<CommissionOverview>) {
    setBusy(true);
    setError(null);
    try {
      setData(await action());
      onChanged();
    } catch (e) {
      setError(platformError(e));
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div>{error ? <p role="alert" className="text-sm text-red-700">{error}</p> : <p className="text-sm">Cargando comisiones…</p>}</div>;
  const rows = [data.current, ...data.statements];
  const billed = data.billed;

  return (
    <div className="space-y-3">
      <h3 className="font-black">Comisiones por ventas</h3>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!billed && <p className="text-sm text-zinc-600">Sin suscripción: se muestra lo que generaría, pero no se cierran meses ni se cobra.</p>}
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase text-zinc-500">
          <tr><th className="py-1">Mes</th><th>Tienda</th><th>En vivo</th><th>Comisión</th><th>Estado</th><th /></tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const [label, style] = COMMISSION_STATUS[s.status];
            return (
              <tr key={s.period} className="border-t border-zinc-100 align-top">
                <td className="py-2 capitalize">{monthLabel(s.period)}<br /><span className="text-xs text-zinc-500">{s.orderCount} pedidos</span></td>
                <td>{bs(s.storeSales)}<br /><span className="text-xs text-zinc-500">{s.storeRate}% = {bs(s.storeCommission)}</span></td>
                <td>{bs(s.liveSales)}<br /><span className="text-xs text-zinc-500">{s.liveRate}% = {bs(s.liveCommission)}</span></td>
                <td className="font-bold">{bs(s.totalCommission)}</td>
                <td>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${style}`}>{label}</span>
                  {s.status === "DUE" && s.dueDate && <span className="block text-xs text-zinc-500">vence {fmtDate(s.dueDate)}</span>}
                  {s.status === "PAID" && s.method && <span className="block text-xs text-zinc-500">{METHOD_LABEL[s.method]}{s.reference ? ` · ${s.reference}` : ""}</span>}
                  {s.status === "WAIVED" && <span className="block text-xs text-zinc-500">{s.waiveReason}</span>}
                </td>
                <td className="text-right">
                  {s.status === "DUE" && s.id && (
                    <div className="flex flex-col items-end gap-1">
                      <button type="button" className={primary} disabled={busy} onClick={() => void run(() => platformApi.resolveCommission(tenantId, s.id!, { action: "PAY", method, reference: reference || undefined })).then(() => setReference(""))}>Registrar pago</button>
                      <button type="button" className="text-xs font-bold underline" disabled={busy} onClick={() => { const reason = window.prompt("Motivo para condonar esta comisión:"); if (reason?.trim()) void run(() => platformApi.resolveCommission(tenantId, s.id!, { action: "WAIVE", reason })); }}>Condonar</button>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {data.statements.some((s) => s.status === "DUE") && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field title="Forma de pago de la comisión">
            <select className={input} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
            </select>
          </Field>
          <Field title="Referencia (opcional)"><input className={input} value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} placeholder="N.º de transferencia o recibo" /></Field>
        </div>
      )}
      <p className="text-xs text-zinc-500">Cuenta las ventas en línea pagadas, sin envío y sin ventas de Caja. Un mes cerrado vence 10 días después; impago {GRACE_HINT}, el negocio se suspende solo.</p>
      {billed && (
        <form
          className="grid gap-3 rounded-xl bg-zinc-50 p-4 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => platformApi.setCommissionOverrides(tenantId, { commerce: commerce === "" ? null : Number(commerce), live: live === "" ? null : Number(live) }));
          }}
        >
          <Field title="Comisión especial tienda (%)"><input className={input} type="number" min={0} max={50} step="0.1" value={commerce} placeholder="Normal" onChange={(e) => setCommerce(e.target.value)} /></Field>
          <Field title="Comisión especial en vivo (%)"><input className={input} type="number" min={0} max={50} step="0.1" value={live} placeholder="Normal" onChange={(e) => setLive(e.target.value)} /></Field>
          <div className="flex items-end"><button type="submit" className={secondary} disabled={busy}>Guardar comisión especial</button></div>
        </form>
      )}
    </div>
  );
}

const GRACE_HINT = "7 días después de vencer";

const DOMAIN_STATUS: Record<CustomDomain["status"], [string, string]> = {
  PENDING: ["Esperando DNS", "bg-amber-100 text-amber-800"],
  ACTIVE: ["Activo", "bg-emerald-100 text-emerald-800"],
  FAILED: ["Rechazado", "bg-red-100 text-red-800"],
};
const PURPOSE: Record<CustomDomain["dnsRecords"][number]["purpose"], string> = {
  routing: "Apunta el dominio a la plataforma",
  ownership: "Demuestra que el dominio es del negocio",
  certificate: "Permite emitir el certificado HTTPS",
};

/** The business's own domains: what to add in its DNS, and the state of each. */
export function DomainsSection({ tenantId }: { tenantId: string }) {
  const [data, setData] = useState<DomainList | null>(null);
  const [hostname, setHostname] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    platformApi.getDomains(tenantId).then((d) => alive && setData(d), (e: unknown) => alive && setError(platformError(e)));
    return () => {
      alive = false;
    };
  }, [tenantId]);

  async function run(action: () => Promise<DomainList>) {
    setBusy(true);
    setError(null);
    try {
      setData(await action());
    } catch (e) {
      setError(platformError(e));
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div>{error ? <p role="alert" className="text-sm text-red-700">{error}</p> : <p className="text-sm">Cargando dominios…</p>}</div>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-black">Dominio propio</h3>
        <span className="text-xs text-zinc-500">{data.provider === "CLOUDFLARE" ? "Cloudflare for SaaS" : data.provider === "SIMULATED" ? "Modo de pruebas" : "No disponible en la plataforma"}</span>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {data.domains.map((d) => {
        const [label, style] = DOMAIN_STATUS[d.status];
        return (
          <div key={d.id} className="space-y-2 rounded-xl border border-zinc-200 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <a className="font-mono font-bold underline" href={d.url} target="_blank" rel="noreferrer">{d.hostname}</a>
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${style}`}>{label}</span>
              {d.lastCheckedAt && <span className="text-xs text-zinc-500">revisado {new Date(d.lastCheckedAt).toLocaleString("es-BO")}</span>}
            </div>
            {d.status !== "ACTIVE" && (
              <>
                <p className="text-zinc-600">El negocio debe agregar en el DNS de su dominio:</p>
                <table className="w-full text-left text-xs">
                  <thead className="text-zinc-500"><tr><th className="py-1">Tipo</th><th>Nombre</th><th>Valor</th><th>Para qué</th></tr></thead>
                  <tbody>
                    {d.dnsRecords.map((r) => (
                      <tr key={`${r.type}${r.name}${r.value}`} className="border-t border-zinc-100 align-top">
                        <td className="py-1 font-bold">{r.type}</td>
                        <td className="break-all font-mono">{r.name}</td>
                        <td className="break-all font-mono">{r.value}</td>
                        <td>{PURPOSE[r.purpose]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {d.error && <p className="text-xs text-red-700">{d.error}</p>}
            <div className="flex gap-2">
              {d.status !== "ACTIVE" && <button type="button" className={secondary} disabled={busy} onClick={() => void run(() => platformApi.checkDomain(tenantId, d.id))}>Verificar ahora</button>}
              <button type="button" className={secondary} disabled={busy} onClick={() => { if (window.confirm(`¿Quitar ${d.hostname}? La tienda dejará de abrir en ese dominio.`)) void run(() => platformApi.removeDomain(tenantId, d.id)); }}>Quitar</button>
            </div>
          </div>
        );
      })}
      {data.provider && data.domains.length < data.max && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => platformApi.addDomain(tenantId, hostname)).then(() => setHostname(""));
          }}
        >
          <Field title="Dominio del negocio"><input className={input} value={hostname} required maxLength={253} placeholder="tienda.minegocio.com" onChange={(e) => setHostname(e.target.value)} /></Field>
          <button type="submit" className={secondary} disabled={busy || !hostname.trim()}>Agregar dominio</button>
        </form>
      )}
      <p className="text-xs text-zinc-500">Recomendado: un subdominio como <b>tienda.minegocio.com</b> (un CNAME). Para usar el dominio raíz (minegocio.com) su DNS debe aceptar CNAME en la raíz (por ejemplo, Cloudflare).</p>
    </div>
  );
}

/** R5c: whether the business can upload product videos, how many, and what they use. */
export function VideosSection({ tenantId }: { tenantId: string }) {
  const [v, setV] = useState<VideoSettings | null>(null);
  const [limit, setLimit] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    platformApi.getVideoSettings(tenantId).then(
      (s) => {
        if (!alive) return;
        setV(s);
        setLimit(String(s.limit));
      },
      (e: unknown) => alive && setError(platformError(e)),
    );
    return () => {
      alive = false;
    };
  }, [tenantId]);

  async function save(body: { enabled?: boolean; limit?: number }) {
    setBusy(true);
    setError(null);
    try {
      const s = await platformApi.setVideoSettings(tenantId, body);
      setV(s);
      setLimit(String(s.limit));
    } catch (e) {
      setError(platformError(e));
    } finally {
      setBusy(false);
    }
  }

  if (!v) return <div>{error ? <p role="alert" className="text-sm text-red-700">{error}</p> : <p className="text-sm">Cargando videos…</p>}</div>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-black">Videos de productos</h3>
        <span className="text-xs text-zinc-500">{v.provider === "CLOUDFLARE" ? "Cloudflare Stream" : v.provider === "SIMULATED" ? "Modo de pruebas" : "No disponible en la plataforma"}</span>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <dl className="grid grid-cols-[11rem_1fr] gap-y-1 text-sm">
        <dt className="font-bold">Videos</dt><dd>{v.used} de {v.limit}</dd>
        <dt className="font-bold">Minutos guardados</dt><dd>{v.storedMinutes}</dd>
        <dt className="font-bold">Vistas</dt><dd>{v.views} · {v.adds} clics en Comprar</dd>
      </dl>
      <div className="flex flex-wrap items-end gap-2">
        <button type="button" className={secondary} disabled={busy} onClick={() => void save({ enabled: !v.enabled })}>{v.enabled ? "Desactivar videos" : "Activar videos"}</button>
        <Field title="Límite de videos"><input className={input} type="number" min={0} max={500} value={limit} onChange={(e) => setLimit(e.target.value)} /></Field>
        <button type="button" className={secondary} disabled={busy || limit === String(v.limit)} onClick={() => void save({ limit: Number(limit) })}>Guardar límite</button>
      </div>
    </div>
  );
}

/** The business's subscription: start/edit, record payments, void the last one, or make it exempt. */
export function SubscriptionSection({ tenantId, onChanged }: { tenantId: string; onChanged: () => void }) {
  const [sub, setSub] = useState<Subscription | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paidUntil, setPaidUntil] = useState("");
  const [override, setOverride] = useState("");
  const [months, setMonths] = useState("1");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("TRANSFER");
  const [reference, setReference] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let alive = true;
    platformApi.getSubscription(tenantId).then(
      (s) => {
        if (!alive) return;
        setSub(s);
        setPaidUntil(s.paidUntil ?? "");
        setOverride(s.monthlyPriceOverride == null ? "" : String(s.monthlyPriceOverride));
        setAmount(String(s.monthlyAmount));
      },
      (e: unknown) => alive && setError(platformError(e)),
    );
    return () => {
      alive = false;
    };
  }, [tenantId]);

  async function run(action: () => Promise<Subscription>) {
    setBusy(true);
    setError(null);
    try {
      const next = await action();
      setSub(next);
      setPaidUntil(next.paidUntil ?? "");
      setAmount(String(next.monthlyAmount * Number(months || 1)));
      setEditing(false);
      onChanged();
    } catch (e) {
      setError(platformError(e));
    } finally {
      setBusy(false);
    }
  }

  if (!sub) return <div>{error ? <p role="alert" className="text-sm text-red-700">{error}</p> : <p className="text-sm">Cargando suscripción…</p>}</div>;
  const latest = sub.payments.find((p) => !p.voidedAt);
  const assignForm = (
    <form
      className="grid gap-3 rounded-xl bg-zinc-50 p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => platformApi.assignSubscription(tenantId, { paidUntil, monthlyPriceOverride: override === "" ? null : Number(override) }));
      }}
    >
      <Field title="Pagado hasta (incluido)"><input className={input} type="date" required value={paidUntil} onChange={(e) => setPaidUntil(e.target.value)} /></Field>
      <Field title="Precio especial por mes (opcional)"><input className={input} type="number" min={0} step="0.5" value={override} placeholder={`Normal: ${bs(sub.monthlyAmount)}`} onChange={(e) => setOverride(e.target.value)} /></Field>
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" className={primary} disabled={busy}>{sub.exempt ? "Empezar a cobrar" : "Guardar"}</button>
        {!sub.exempt && <button type="button" className={secondary} onClick={() => setEditing(false)}>Cancelar</button>}
      </div>
    </form>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-black">Suscripción</h3>
        {sub.state && <span className={`rounded-full px-3 py-1 text-xs font-bold ${STATE_STYLE[sub.state]}`}>{STATE_LABEL[sub.state]}</span>}
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {sub.exempt ? (
        <>
          <p className="text-sm text-zinc-600">Sin suscripción: este negocio no se cobra ni se suspende solo. Asigna hasta qué fecha está pagado para empezar a cobrarle ({bs(sub.monthlyAmount)} por mes).</p>
          {assignForm}
        </>
      ) : (
        <>
          <dl className="grid grid-cols-[11rem_1fr] gap-y-1 text-sm">
            <dt className="font-bold">Pagado hasta</dt>
            <dd>{fmtDate(sub.paidUntil!)} {sub.daysLeft! >= 0 ? `(faltan ${sub.daysLeft} días)` : `(venció hace ${-sub.daysLeft!} días)`}</dd>
            <dt className="font-bold">Se suspende el</dt>
            <dd>{fmtDate(sub.suspendsOn!)} si no paga ({sub.graceDays} días de gracia)</dd>
            <dt className="font-bold">Cuota mensual</dt>
            <dd>{bs(sub.monthlyAmount)}{sub.monthlyPriceOverride != null ? " · precio especial" : ""}</dd>
          </dl>
          {editing ? assignForm : (
            <div className="flex gap-2">
              <button type="button" className={secondary} onClick={() => setEditing(true)}>Editar fecha o precio</button>
              <button type="button" className={secondary} disabled={busy} onClick={() => { if (window.confirm("¿Dejar este negocio sin suscripción? No se le cobrará ni suspenderá.")) void run(() => platformApi.exemptSubscription(tenantId)); }}>Quitar suscripción</button>
            </div>
          )}

          <form
            className="grid gap-3 rounded-xl border border-zinc-200 p-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => platformApi.recordPayment(tenantId, { months: Number(months), amount: Number(amount), method, reference: reference || undefined })).then(() => setReference(""));
            }}
          >
            <h4 className="font-black sm:col-span-2">Registrar pago</h4>
            <Field title="Meses que paga">
              <input className={input} type="number" min={1} max={24} required value={months} onChange={(e) => { setMonths(e.target.value); setAmount(String(sub.monthlyAmount * Number(e.target.value || 0))); }} />
            </Field>
            <Field title="Monto recibido (Bs)"><input className={input} type="number" min={0} step="0.5" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Field title="Forma de pago">
              <select className={input} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
              </select>
            </Field>
            <Field title="Referencia (opcional)"><input className={input} value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} placeholder="N.º de transferencia o recibo" /></Field>
            <div className="sm:col-span-2"><button type="submit" className={primary} disabled={busy}>Registrar pago</button></div>
          </form>
        </>
      )}

      {sub.payments.length > 0 && (
        <div>
          <h4 className="mb-1 font-black">Pagos</h4>
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-zinc-500"><tr><th className="py-1">Fecha</th><th>Monto</th><th>Meses</th><th>Forma</th><th>Cubre hasta</th><th /></tr></thead>
            <tbody>
              {sub.payments.map((p) => (
                <tr key={p.id} className={`border-t border-zinc-100 ${p.voidedAt ? "text-zinc-400 line-through" : ""}`}>
                  <td className="py-1">{new Date(p.createdAt).toLocaleDateString("es-BO")}</td>
                  <td>{bs(p.amount)}</td>
                  <td>{p.months}</td>
                  <td>{METHOD_LABEL[p.method]}{p.reference ? ` · ${p.reference}` : ""}</td>
                  <td>{fmtDate(p.paidUntilAfter)}</td>
                  <td className="no-underline">{p.voidedAt ? `Anulado: ${p.voidReason ?? ""}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {latest && !sub.exempt && (
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <Field title="Anular el último pago (motivo)"><input className={input} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} maxLength={300} placeholder="Ej.: monto equivocado" /></Field>
              <button type="button" className={secondary} disabled={busy || !voidReason.trim()} onClick={() => void run(() => platformApi.voidPayment(tenantId, latest.id, voidReason)).then(() => setVoidReason(""))}>Anular</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
