"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";

import {
  createPromotion,
  FlashApiError,
  getPromoAudiences,
  getPromotion,
  getPromotions,
  type PromoAudience,
  type PromoDetail,
  type PromoOverview,
  type PromoTemplate,
} from "../../../../lib/flash-api";
import { Icon } from "./admin-catalog-setup";
import s from "./admin.module.css";

const fail = (e: unknown, fallback: string) => (e instanceof Error && e.message && !e.message.startsWith("Flash API error") ? e.message : fallback);
const TZ = "America/La_Paz";
const fmtTime = (d: Date) => clean(dayShort.format(d)) + ", " + new Intl.DateTimeFormat("es-BO", { hour: "numeric", minute: "2-digit", hour12: false, timeZone: TZ }).format(d).replace(/^0(\d)/, "$1");
const dayShort = new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "short", timeZone: TZ });
const dayLong = new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "long", timeZone: "UTC" });
const dayLongTz = new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "long", timeZone: TZ });
const monthName = new Intl.DateTimeFormat("es-BO", { month: "long", timeZone: "UTC" });
const clean = (t: string) => t.replace(/\./g, "");
const phoneLabel = (p: string) => `+591 ${p[0]} ${p.slice(1, 4)} ${p.slice(4)}`;
const TEMPLATE: Record<PromoTemplate, string> = { TEXT_PROMO: "Promoción con texto libre", COME_BACK: "Volver a comprar" };
const title = (c: { template: PromoTemplate; body: string | null }) => (c.template === "TEXT_PROMO" ? c.body ?? "" : "Novedades desde tu última compra");
const audienceLabel = (a: PromoAudience, tag: string | null) => (a === "ALL" ? "Todos con permiso" : a === "INACTIVE_60" ? "Sin compras en 60 días" : `Etiqueta ${tag ?? ""}`);
const messages = (n: number) => (n === 1 ? "1 mensaje" : `${n} mensajes`);

/** WhatsApp bubble, same text the API sends (promo-sender.ts promoText). */
function Preview({ text }: { text: string }) {
  return (
    <div style={{ background: "var(--fondo)", borderRadius: 12, padding: 12, display: "flex", flexDirection: "column", gap: 6 }}>
      <p className={s.help} style={{ fontWeight: 600, color: "var(--tinta)" }}>FastPay</p>
      <p className={s.help} style={{ color: "var(--tinta)", background: "var(--blanco)", borderRadius: 12, padding: 12 }}>{text}</p>
    </div>
  );
}

function previewText(template: PromoTemplate, store: string, value: string, link: string) {
  const v = value.trim().replace(/\.$/, "");
  return template === "TEXT_PROMO"
    ? `${store} tiene una promoción para ti: ${v || "tu oferta"}. Míralo aquí: ${link}. Responde BAJA para no recibir más.`
    : `Hola Ana, en ${store} tenemos novedades desde tu última compra. Míralas aquí: ${link}. Responde BAJA para no recibir más.`;
}

function NewPromotion({ data, onDone, onCancel }: { data: PromoOverview; onDone: (id: string) => void; onCancel: () => void }) {
  const [aud, setAud] = useState<{ all: number; inactive60: number; tags: { tag: string; count: number }[] } | null>(null);
  const [audience, setAudience] = useState<PromoAudience>("ALL");
  const [tag, setTag] = useState("");
  const [template, setTemplate] = useState<PromoTemplate>("TEXT_PROMO");
  const [body, setBody] = useState("");
  const [when, setWhen] = useState<"NOW" | "LATER">("NOW");
  const [at, setAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    getPromoAudiences(ctrl.signal).then(setAud, (e: unknown) => { if (!ctrl.signal.aborted) setError(fail(e, "No pudimos cargar tus contactos. Recarga la página.")); });
    return () => ctrl.abort();
  }, []);

  const count = !aud ? 0 : audience === "ALL" ? aud.all : audience === "INACTIVE_60" ? aud.inactive60 : aud.tags.find((t) => t.tag === tag)?.count ?? 0;
  const short = Math.max(0, count - data.left);
  const renew = dayLong.format(new Date(data.renewsOn));

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (template === "TEXT_PROMO" && !body.trim()) { setError("Escribe el texto de la promoción."); return; }
    if (audience === "TAG" && !tag) { setError("Elige la etiqueta."); return; }
    if (when === "LATER" && !at) { setError("Elige el día y la hora del envío."); return; }
    setBusy(true);
    try {
      const r = await createPromotion({
        template, audience,
        body: template === "TEXT_PROMO" ? body.trim() : undefined,
        tag: audience === "TAG" ? tag : undefined,
        scheduledFor: when === "LATER" ? new Date(at).toISOString() : undefined,
      });
      onDone(r.id);
    } catch (err) {
      setError(err instanceof FlashApiError && err.code === "QUOTA" ? err.message : fail(err, "No se pudo enviar. Revisa la conexión y vuelve a intentarlo."));
    } finally { setBusy(false); }
  }

  const option = (checked: boolean) => ({ display: "flex", alignItems: "center", gap: 10, minHeight: 44, padding: "8px 12px", borderRadius: 12, border: `1px solid ${checked ? "var(--primario)" : "var(--linea)"}`, cursor: "pointer" });

  return (
    <form className={`${s.grid} ${s.gridTeam}`} onSubmit={(e) => void submit(e)}>
      <div className={s.card} style={{ gap: 20 }}>
        <div className={s.row} style={{ justifyContent: "space-between" }}>
          <h2 className={s.cardTitle}>Nueva promoción</h2>
          <button type="button" className={s.btn} aria-label="Volver a promociones" onClick={onCancel} style={{ border: 0, padding: 0, width: 44 }}><Icon name="x" /></button>
        </div>
        <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          <legend className={s.help} style={{ fontWeight: 600, marginBottom: 8 }}>Destinatarios</legend>
          {([["ALL", "Todos con permiso", aud?.all], ["INACTIVE_60", "Sin compras en 60 días", aud?.inactive60]] as const).map(([v, label, n]) => (
            <label key={v} style={option(audience === v)}>
              <input type="radio" name="audience" checked={audience === v} onChange={() => setAudience(v)} />
              <span className={s.grow}>{label}</span>
              <span className={`${s.help} ${s.tabular}`}>{n === undefined ? "" : n === 1 ? "1 contacto" : `${n} contactos`}</span>
            </label>
          ))}
          <label style={option(audience === "TAG")}>
            <input type="radio" name="audience" checked={audience === "TAG"} onChange={() => setAudience("TAG")} disabled={!aud?.tags.length} />
            <span className={s.grow}>Con una etiqueta</span>
            <select className={s.input} aria-label="Etiqueta" value={tag} onChange={(e) => { setTag(e.target.value); setAudience("TAG"); }} disabled={!aud?.tags.length} style={{ width: 180 }}>
              <option value="">Elige la etiqueta</option>
              {aud?.tags.map((t) => <option key={t.tag} value={t.tag}>{t.tag}, {t.count}</option>)}
            </select>
          </label>
          <p className={s.help}>Solo salen mensajes a quienes te dieron permiso para promociones.</p>
        </fieldset>
        <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          <legend className={s.help} style={{ fontWeight: 600, marginBottom: 8 }}>Mensaje</legend>
          {(["TEXT_PROMO", "COME_BACK"] as const).map((v) => (
            <label key={v} style={option(template === v)}>
              <input type="radio" name="template" checked={template === v} onChange={() => setTemplate(v)} />
              <span className={s.grow}>{TEMPLATE[v]}</span>
              <span className={s.help}>{v === "TEXT_PROMO" ? "Escribes la oferta" : "Saluda por su nombre"}</span>
            </label>
          ))}
          {template === "TEXT_PROMO" && (
            <label className={s.label} style={{ marginTop: 8 }}>Texto de la promoción
              <input className={s.input} maxLength={120} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Ej.: 2x1 en pollo entero los martes" aria-describedby="promo-count" />
              <span id="promo-count" className={`${s.help} ${s.tabular}`} style={{ fontWeight: 400 }}>{body.length} de 120 caracteres. El enlace a tu tienda se agrega solo.</span>
            </label>
          )}
        </fieldset>
        <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          <legend className={s.help} style={{ fontWeight: 600, marginBottom: 8 }}>Cuándo</legend>
          <div className={s.filters} role="group" aria-label="Cuándo">
            <button type="button" className={s.filter} aria-pressed={when === "NOW"} onClick={() => setWhen("NOW")}>Enviar ahora</button>
            <button type="button" className={s.filter} aria-pressed={when === "LATER"} onClick={() => setWhen("LATER")}>Programar</button>
          </div>
          {when === "LATER" && <label className={s.label}>Día y hora<input className={s.input} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} style={{ maxWidth: 260 }} /></label>}
        </fieldset>
      </div>

      <div className={s.card} style={{ gap: 16, alignSelf: "start" }}>
        <h2 className={s.cardTitle}>Vista previa</h2>
        <Preview text={previewText(template, data.store, body, data.link)} />
        <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {([["Mensajes", String(count)], [`Cupo de ${monthName.format(new Date(data.month))}`, `quedan ${data.left}`], ["Costo", short ? "No disponible" : "Bs 0"]] as const).map(([k, v]) => (
            <div key={k} className={s.row} style={{ justifyContent: "space-between" }}>
              <dt className={s.help}>{k}</dt><dd className={s.tabular} style={{ margin: 0, fontWeight: 600 }}>{v}</dd>
            </div>
          ))}
        </dl>
        {short ? (
          <p role="alert" className={`${s.notice} ${s.bad}`}>Te faltan {messages(short)} de cupo. Elige menos destinatarios o espera al {renew}, cuando se renueva.</p>
        ) : (
          <p className={s.help}>Entran en tu cupo del mes. Meta puede no entregar algunos; esos no se descuentan.</p>
        )}
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        <button type="submit" className={s.btnPrimary} disabled={busy || !aud || count === 0 || short > 0} aria-busy={busy} style={{ width: "100%" }}>
          {busy ? "Enviando…" : when === "LATER" ? `Programar ${messages(count)}` : `Enviar ${messages(count)}`}
        </button>
      </div>
    </form>
  );
}

const STATUS: Record<string, { label: string; tone: string }> = {
  READ: { label: "Leído", tone: "chipOk" }, DELIVERED: { label: "Entregado", tone: "chipMuted" }, SENT: { label: "Enviado", tone: "chipMuted" },
  QUEUED: { label: "En cola", tone: "chipMuted" }, FAILED: { label: "Falló", tone: "chipBad" }, SKIPPED: { label: "No se envió", tone: "chipMuted" },
};

function Sent({ id, onBack }: { id: string; onBack: () => void }) {
  const [d, setD] = useState<PromoDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    getPromotion(id, ctrl.signal).then(setD, (e: unknown) => { if (!ctrl.signal.aborted) setError(fail(e, "No pudimos abrir la promoción. Recarga la página.")); });
    return () => ctrl.abort();
  }, [id]);
  if (error) return <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>;
  if (!d) return <p role="status" className={s.help}>Cargando promoción…</p>;
  const n = (st: string[]) => d.messages.filter((m) => st.includes(m.status)).length;
  const when = new Date(d.at);
  const done = d.status === "SENT";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className={s.row} style={{ flexWrap: "nowrap" }}>
        <button type="button" className={s.btn} aria-label="Volver a promociones" onClick={onBack} style={{ border: 0, padding: 0, width: 44 }}><Icon name="left" /></button>
        <div className={s.grow}>
          <h2 className={s.cardTitle}>{title(d)}</h2>
          <p className={s.help}>
            {d.status === "SCHEDULED" ? "Programada para el " : done ? "Enviada el " : "Enviándose desde el "}
            {dayLongTz.format(when)} a las {fmtTime(when).split(", ")[1]} a «{audienceLabel(d.audience, d.tag)}»
          </p>
        </div>
      </div>
      <div className={s.row} style={{ gap: 12 }}>
        {([["Enviados", d.recipients], ["Entregados", n(["DELIVERED", "READ"])], ["Leídos", n(["READ"])], ["Fallaron", n(["FAILED"])]] as const).map(([k, v]) => (
          <div key={k} className={s.card} style={{ flex: "1 1 120px", gap: 4 }}>
            <p className={s.help}>{k}</p><p className={`${s.cardTitle} ${s.tabular}`}>{v}</p>
          </div>
        ))}
      </div>
      <div className={`${s.grid} ${s.gridTeam}`}>
        <div className={`${s.tableWrap} ${s.phoneCards}`}>
          <table className={s.table}>
            <thead><tr><th>Contacto</th><th>Estado</th><th>Detalle</th></tr></thead>
            <tbody>
              {d.messages.map((m, i) => {
                const st = m.unsubscribedAt ? { label: "Se dio de baja", tone: "chipMuted" } : STATUS[m.status] ?? STATUS.SENT;
                const detail = m.unsubscribedAt
                  ? `Recibió el mensaje y respondió BAJA el ${clean(dayShort.format(new Date(m.unsubscribedAt)))}. Ya no recibe promociones.`
                  : m.status === "FAILED" ? "El número no tiene WhatsApp. No se descontó del cupo."
                    : m.status === "SKIPPED" ? "Ya no tenía permiso. No se descontó del cupo."
                      : m.status === "QUEUED" ? "Sale en unos minutos." : fmtTime(new Date(m.at));
                return (
                  <tr key={i}>
                    <td><span className={s.itemName} style={{ display: "block" }}>{m.name}</span>{m.phone !== "00000000" && <span className={s.help} style={{ display: "block" }}>{phoneLabel(m.phone)}</span>}</td>
                    <td data-label="Estado"><span className={`${s.chip} ${s[st.tone] ?? s.chipMuted}`}>{st.label}</span></td>
                    <td data-label="Detalle" className={s.help}>{detail}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className={s.card} style={{ gap: 12, alignSelf: "start" }}>
          <h3 className={s.cardTitle}>Mensaje</h3>
          <Preview text={d.preview} />
          <p className={`${s.help} ${s.tabular}`}>Costo: {messages(d.charged)} de tu cupo, Bs 0.</p>
        </div>
      </div>
    </div>
  );
}

/** CRM stage 2 «Promociones» (design fastpay-web.pen: Ctrtz, YB0MX, R0xLg, hQDSd, okn1F). */
export default function AdminPromotions({ onPlan }: { onPlan?: () => void }) {
  const [data, setData] = useState<PromoOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<{ kind: "list" } | { kind: "new" } | { kind: "detail"; id: string }>({ kind: "list" });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    const ctrl = new AbortController();
    getPromotions(ctrl.signal).then((r) => { setData(r); setError(null); }, (e: unknown) => { if (!ctrl.signal.aborted) setError(fail(e, "No pudimos cargar tus promociones. Verifica tu sesión y recarga la página.")); });
    return () => ctrl.abort();
  }, [version]);

  if (error && !data) return <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>;
  if (!data) return <p role="status" className={s.help}>Cargando promociones…</p>;

  if (data.state !== "ACTIVE") {
    return (
      <div className={s.card} style={{ gap: 12, maxWidth: 640 }}>
        <h2 className={s.cardTitle}>Las promociones se activan cuando pagues tu plan</h2>
        <p className={s.help}>Con tu plan, envías por WhatsApp a tus contactos que te dieron permiso: 100 mensajes al mes en Tienda, 250 en Tienda + Envíos y 500 en Completo.</p>
        <p className={s.help}>Mientras tanto, tus contactos y su permiso se siguen guardando en Contactos.</p>
        {onPlan ? <button type="button" className={s.btnPrimary} onClick={onPlan} style={{ alignSelf: "flex-start" }}>Ver mi plan</button> : <p className={s.help}>Quien administra la tienda puede pagar el plan en Mi plan.</p>}
      </div>
    );
  }

  if (view.kind === "new") return <NewPromotion data={data} onCancel={() => setView({ kind: "list" })} onDone={(id) => { reload(); setView({ kind: "detail", id }); }} />;
  if (view.kind === "detail") return <Sent id={view.id} onBack={() => { reload(); setView({ kind: "list" }); }} />;

  const month = monthName.format(new Date(data.month));
  const scheduled = data.campaigns.find((c) => c.status === "SCHEDULED");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className={s.card} style={{ gap: 8 }}>
        <div className={s.row} style={{ justifyContent: "space-between" }}>
          <h2 className={s.cardTitle}>Mensajes de {month}</h2>
          <span className={`${s.chip} ${data.left ? s.chipOk : s.chipMuted} ${s.tabular}`}>Quedan {data.left}</span>
        </div>
        <p className={`${s.itemName} ${s.tabular}`}>{data.used} de {data.quota} usados</p>
        <div aria-hidden="true" style={{ height: 8, borderRadius: 8, background: "var(--fondo)", overflow: "hidden", display: "flex" }}>
          <span style={{ width: `${(100 * data.used) / Math.max(1, data.quota)}%`, background: "var(--primario)" }} />
          <span style={{ width: `${(100 * data.reserved) / Math.max(1, data.quota)}%`, background: "var(--primario-suave)" }} />
        </div>
        <p className={s.help}>Plan {data.plan}. El cupo se renueva el {dayLong.format(new Date(data.renewsOn))} y lo que no uses no pasa al mes siguiente.</p>
        {data.reserved > 0 && <p className={`${s.help} ${s.tabular}`}>{data.reserved} reservados para {scheduled?.scheduledFor ? `el envío programado del ${clean(dayShort.format(new Date(scheduled.scheduledFor)))}` : "los envíos en curso"}.</p>}
      </div>
      <div className={s.row} style={{ justifyContent: "space-between" }}>
        <p className={s.help}>Envía una promoción por WhatsApp a tus contactos que te dieron permiso.</p>
        <button type="button" className={s.btnPrimary} onClick={() => setView({ kind: "new" })}><Icon name="plus" />Nueva promoción</button>
      </div>
      <h2 className={s.cardTitle} id="promo-sends">Envíos</h2>
      {data.campaigns.length === 0 ? (
        <div className={s.card}><p className={s.help}>Todavía no enviaste promociones. Tus envíos aparecerán aquí con cuántos se entregaron y leyeron.</p></div>
      ) : (
        <div className={`${s.tableWrap} ${s.phoneCards}`}>
          <table className={s.table} aria-labelledby="promo-sends">
            <thead><tr><th>Promoción</th><th>Fecha</th><th>Destinatarios</th><th>Entregados</th><th>Leídos</th><th>Fallaron</th></tr></thead>
            <tbody>
              {data.campaigns.map((c) => (
                <tr key={c.id}>
                  <td>
                    <button type="button" className={s.rowPick} onClick={() => setView({ kind: "detail", id: c.id })}>
                      <span><span className={s.itemName} style={{ display: "block" }}>{title(c)}</span><span className={s.help} style={{ display: "block" }}>{TEMPLATE[c.template]}</span></span>
                    </button>
                  </td>
                  <td data-label="Fecha">{c.status === "SCHEDULED" && c.scheduledFor ? <span><span className={`${s.chip} ${s.chipMuted}`}>Programada</span><span className={s.help} style={{ display: "block" }}>{fmtTime(new Date(c.scheduledFor))}</span></span> : clean(dayShort.format(new Date(c.at)))}</td>
                  <td data-label="Destinatarios" className={s.tabular}>{c.recipients}</td>
                  <td data-label="Entregados" className={s.tabular}>{c.status === "SCHEDULED" ? "—" : c.delivered}</td>
                  <td data-label="Leídos" className={s.tabular}>{c.status === "SCHEDULED" ? "—" : c.read}</td>
                  <td data-label="Fallaron" className={s.tabular}>{c.status === "SCHEDULED" ? "—" : c.failed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
