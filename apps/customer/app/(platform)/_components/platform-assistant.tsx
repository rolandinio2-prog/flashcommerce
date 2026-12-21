"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";

import { platformApi, type AssistantUsage, type HelpConversation, type HelpThread } from "../_lib/platform-api";
import { platformError } from "./platform-errors";
import { CATEGORY_LABEL, s } from "./platform-ui";
import a from "./platform-assistant.module.css";

/*
 * Chat stage C4 (design/platform/fastpay-platform.pen, page «C4 Asistente»):
 * `Plataforma, asistente` (N1P0L2) and `Plataforma, ayuda FastPay` (JBQTq).
 */

const usd = (n: number) => `US$ ${n.toFixed(2)}`;
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const monthName = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  const name = MONTHS[mm - 1];
  return `${name[0].toUpperCase()}${name.slice(1)} de ${y}`;
};
const todayInLaPaz = () => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/La_Paz", day: "numeric" }).format(new Date()));
function lastMonths(current: string, n: number) {
  const [y, m] = current.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

/** Design N1P0L2. */
export function AssistantUsagePage() {
  const [month, setMonth] = useState<string | undefined>(undefined);
  const [data, setData] = useState<AssistantUsage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    platformApi.getAssistantUsage(month).then(
      (d) => {
        if (!alive) return;
        setData(d);
        setError(null);
        setCurrent((c) => c ?? d.month);
      },
      (e: unknown) => alive && setError(platformError(e)),
    );
    return () => {
      alive = false;
    };
  }, [month]);

  const head = (subtitle: string) => (
    <div className={s.pageHead}>
      <div className={s.grow}>
        <h1 className={s.title}>Asistente de chat</h1>
        <p className={s.subtitle}>{subtitle}</p>
      </div>
      {current && (
        <label className={a.month}>
          <span className="sr-only">Mes</span>
          <select className={a.select} value={data?.month ?? current} onChange={(e) => setMonth(e.target.value)}>
            {lastMonths(current, 6).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>
        </label>
      )}
    </div>
  );

  if (!data) return <>{head("Uso y costo del chat de las tiendas.")}{error ? <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p> : <p role="status" className={s.help}>Cargando…</p>}</>;

  const t = data.totals;
  const share = t.conversations ? Math.round((t.handoffs / t.conversations) * 100) : 0;
  return (
    <>
      {head(`Prueba gratis: cada tienda tiene ${data.quota} conversaciones al mes. ${monthName(data.month)}${data.month === current ? `, del 1 al ${todayInLaPaz()}` : ""}.`)}
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      <div className={a.metrics}>
        <div className={a.metric}><p className={a.label}>Conversaciones</p><p className={a.value}>{t.conversations.toLocaleString("es-BO")}</p><p className={a.hint}>{[t.stores ? (t.stores === 1 ? "en 1 tienda" : `en ${t.stores} tiendas`) : "", data.fastpay.conversations ? `${data.fastpay.conversations} en la ayuda de FastPay` : ""].filter(Boolean).join(" y ") || "Ninguna todavía"}</p></div>
        <div className={a.metric}><p className={a.label}>Costo del mes</p><p className={a.value}>{usd(t.costUsd)}</p><p className={a.hint}>Lo que cobra Anthropic</p></div>
        <div className={a.metric}><p className={a.label}>Costo por conversación</p><p className={a.value}>{usd(t.conversations ? t.costUsd / t.conversations : 0)}</p><p className={a.hint}>Promedio del mes</p></div>
        <div className={a.metric}><p className={a.label}>Pasaron a una persona</p><p className={a.value}>{share} %</p><p className={a.hint}>{t.handoffs === 1 ? "1 conversación" : `${t.handoffs} conversaciones`}</p></div>
      </div>
      {data.stores.length === 0 ? (
        <div className={s.empty}><p className={s.help}>Ninguna tienda usó el chat en {monthName(data.month).toLowerCase()}.</p></div>
      ) : (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr><th>Tienda</th><th>Conversaciones del mes</th><th className={s.num}>Pasaron a una persona</th><th className={s.num}>Costo</th><th>Estado</th></tr>
            </thead>
            <tbody>
              {data.stores.map((r) => {
                const used = Math.min(r.conversations, data.quota);
                return (
                  <tr key={r.tenantId}>
                    <td><span className={s.rowName}>{r.name}</span>{CATEGORY_LABEL[r.category] && <span className={a.category}>{CATEGORY_LABEL[r.category]}</span>}</td>
                    <td>
                      <span className={a.count}>{r.conversations} de {data.quota}</span>
                      <span className={a.bar} role="img" aria-label={`${r.conversations} de ${data.quota} conversaciones`}><span className={r.quotaOut ? a.fillOut : a.fill} style={{ width: `${Math.max(2, (used / data.quota) * 100)}%` }} /></span>
                    </td>
                    <td className={s.num}>{r.handoffs}</td>
                    <td className={s.num}>{usd(r.costUsd)}</td>
                    <td><span className={`${s.chip} ${r.quotaOut ? s.chipBad : s.chipOk}`}>{r.quotaOut ? "Cupo agotado: atiende una persona" : "Con cupo"}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className={`${s.help} ${a.note}`}>El costo es lo que cobra Anthropic por las respuestas del asistente. Las conversaciones de la ayuda de FastPay no cuentan en el cupo de ninguna tienda. Con estos datos se decide el precio después de la prueba.</p>
    </>
  );
}

const KIND: Record<string, string> = { COMPLAINT: "reclamo", REFUND: "devolución", QUESTION: "consulta", OTHER: "consulta" };
function reasonText(c: { reason: string | null; orderNumber: string | null; storeName: string | null }) {
  const [k, ...rest] = (c.reason ?? "").split(": ");
  const kind = KIND[k];
  const text = kind ? rest.join(": ") : c.reason ?? "";
  const parts = [`Motivo: ${kind ?? "consulta"}${text ? `, ${text.charAt(0).toLowerCase()}${text.slice(1).replace(/\.$/, "")}` : ""}.`];
  if (c.orderNumber) parts.push(`Pedido #${c.orderNumber}${c.storeName ? ` de ${c.storeName}` : ""}.`);
  return parts.join(" ");
}
function ago(at: string) {
  const min = Math.round((Date.now() - Date.parse(at)) / 60_000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  if (min < 24 * 60) return `hace ${Math.round(min / 60)} h`;
  if (min < 48 * 60) return "ayer";
  return new Date(at).toLocaleDateString("es-BO", { day: "numeric", month: "short" }).replace(".", "");
}
const buyerName = (id: string) => `Comprador ${parseInt(id.replace(/-/g, "").slice(0, 6), 16) % 10000}`;

/** Design JBQTq. */
export function HelpInboxPage({ onUnread }: { onUnread: (n: number) => void }) {
  const [closed, setClosed] = useState(false);
  const [list, setList] = useState<HelpConversation[] | null>(null);
  const [open, setOpen] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [thread, setThread] = useState<HelpThread | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      platformApi.getHelpList(closed).then(
        (d) => {
          if (!alive) return;
          setList(d.conversations);
          setOpen(d.open);
          setError(null);
          onUnread(d.conversations.filter((c) => c.unread).length);
        },
        (e: unknown) => alive && setError(platformError(e)),
      );
    void load();
    const timer = window.setInterval(load, 15_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [closed, onUnread]);

  useEffect(() => {
    if (!selected) return;
    let alive = true;
    const load = () => platformApi.getHelp(selected).then((d) => alive && setThread(d), (e: unknown) => alive && setError(platformError(e)));
    void load();
    const timer = window.setInterval(load, 10_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [selected]);

  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [thread?.messages.length]);

  async function act(run: () => Promise<HelpThread>) {
    setBusy(true);
    try {
      const t = await run();
      setThread(t);
      setList((l) => l?.map((c) => (c.id === t.id ? { ...c, status: t.status, unread: false } : c)) ?? l);
      setError(null);
      return true;
    } catch (e) {
      setError(platformError(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!thread || !text.trim()) return;
    if (await act(() => platformApi.replyHelp(thread.id, text.trim()))) setText("");
  }

  return (
    <>
      <div className={s.pageHead}>
        <div className={s.grow}>
          <h1 className={s.title}>Ayuda FastPay</h1>
          <p className={s.subtitle}>Compradores que pidieron hablar con una persona desde la ayuda del marketplace.</p>
        </div>
      </div>
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      <div className={a.split}>
        <section className={a.listCard} aria-label="Conversaciones">
          <div className={a.filters} role="group" aria-label="Estado">
            <button type="button" className={a.filter} aria-pressed={!closed} onClick={() => { setClosed(false); setList(null); }}>Por responder{open ? ` (${open})` : ""}</button>
            <button type="button" className={a.filter} aria-pressed={closed} onClick={() => { setClosed(true); setList(null); }}>Cerradas</button>
          </div>
          {!list ? (
            <p role="status" className={a.pad}>Cargando…</p>
          ) : list.length === 0 ? (
            <p className={a.pad}>{closed ? "Todavía no hay conversaciones cerradas." : "Nadie está esperando. Cuando un comprador pida hablar con una persona en la ayuda, aparece aquí."}</p>
          ) : (
            <ul className={a.list}>
              {list.map((c) => (
                <li key={c.id}>
                  <button type="button" className={a.row} aria-current={c.id === selected ? "true" : undefined} onClick={() => { setSelected(c.id); setThread(null); }}>
                    <span className={a.rowTop}>
                      {c.unread && <span className={a.dot} aria-hidden="true" />}
                      <span className={c.unread ? a.buyerUnread : a.buyer}>{buyerName(c.id)}</span>
                      {c.unread && <span className="sr-only">, nuevo</span>}
                      <span className={a.time}>{ago(c.lastMessageAt)}</span>
                    </span>
                    <span className={a.preview}>{c.lastMessage ?? ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={a.thread} aria-label="Conversación">
          {!selected ? (
            <p className={a.pad}>Elige una conversación para leerla y responder.</p>
          ) : !thread ? (
            <p role="status" className={a.pad}>Cargando…</p>
          ) : (
            <>
              <div className={a.threadHead}>
                <div className={s.grow}>
                  <h2 className={a.threadTitle}>{buyerName(thread.id)}</h2>
                  <p className={a.reason}>{reasonText(thread)}</p>
                </div>
                {thread.trackingToken && <a className={s.btnOutline} href={`/track/${thread.trackingToken}`} target="_blank" rel="noreferrer">Ver el pedido</a>}
                {thread.status !== "CLOSED" && <button type="button" className={s.btnOutline} disabled={busy} aria-busy={busy} onClick={() => void act(() => platformApi.closeHelp(thread.id))}>Cerrar conversación</button>}
              </div>
              <div className={a.messages} aria-live="polite">
                {thread.messages.map((m) => (
                  <div key={m.id} className={m.author === "SYSTEM" ? a.sys : m.author === "STAFF" ? a.mine : a.theirs}>
                    {m.author !== "SYSTEM" && <p className={a.author}>{m.author === "BUYER" ? "Comprador" : m.author === "ASSISTANT" ? "Asistente virtual" : m.staffName ?? "Equipo FastPay"}</p>}
                    <p className={a.bubble}>{m.body}</p>
                  </div>
                ))}
                <div ref={end} />
              </div>
              <form className={a.composer} onSubmit={(e) => void send(e)}>
                <label htmlFor="help-reply" className={a.composerLabel}>Tu respuesta</label>
                <div className={a.inputRow}>
                  <textarea id="help-reply" className={a.field} rows={2} maxLength={1000} value={text} placeholder="Escríbele al comprador" onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
                  <button type="submit" className={s.btnPrimary} disabled={busy || !text.trim()} aria-busy={busy}>Enviar respuesta</button>
                </div>
                <p className={s.help}>Respondes como Equipo FastPay. Si el problema es de la tienda, pídele al comprador que escriba en el chat de esa tienda o llámala tú.</p>
              </form>
            </>
          )}
        </section>
      </div>
    </>
  );
}
