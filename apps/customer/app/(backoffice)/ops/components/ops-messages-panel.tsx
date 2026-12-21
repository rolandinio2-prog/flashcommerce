"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { messagesOps, type AssistantMessage, type InboxConversation, type InboxThread } from "../../../../lib/assistant-api";
import { formatMoney } from "../../../../lib/money";
import w2 from "./ops-w2.module.css";
import s from "./ops-messages.module.css";

/** Ops «Mensajes» (design/chat/PLAN.md, stage C3): chats the assistant handed to a person of this branch. */
const POLL_MS = 8000;
const KIND: Record<string, string> = { COMPLAINT: "Reclamo", REFUND: "Devolución", QUESTION: "Consulta", OTHER: "Consulta" };
const message = (e: unknown) => (e instanceof Error && !/^Flash API error/.test(e.message) ? e.message : "No pudimos completar la acción. Revisa tu conexión e inténtalo de nuevo.");
const time = (iso: string) => new Date(iso).toLocaleString("es-BO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
function reasonOf(reason: string | null) {
  if (!reason) return { kind: "Consulta", text: "" };
  const [k, ...rest] = reason.split(": ");
  return KIND[k] ? { kind: KIND[k], text: rest.join(": ") } : { kind: "Consulta", text: reason };
}

export default function OpsMessagesPanel() {
  const [list, setList] = useState<InboxConversation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(() => messagesOps.list().then((r) => { setList(r.conversations); setError(null); }, (e: unknown) => setError(message(e))), []);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(t);
  }, [load]);

  const waiting = list?.filter((c) => c.status === "HANDOFF").length ?? 0;
  return (
    <section className={s.panel} aria-labelledby="messages-title">
      <div className={w2.head}>
        <div>
          <h1 id="messages-title" className={w2.title}>Mensajes</h1>
          <p className={w2.subtitle}>Conversaciones que el asistente virtual le pasó a la tienda. El comprador ve tu respuesta en el chat.</p>
        </div>
      </div>
      {error && !list && <p role="alert" className={s.error}>{error}</p>}
      {!list && !error && <p className={s.muted}>Cargando…</p>}
      {list && (
        <div className={s.body}>
          <div className={s.list} role="list" aria-label={`${waiting} conversaciones por atender`}>
            {list.length === 0 && <p className={s.empty}>Todavía no hay mensajes. Cuando un comprador pida hablar con una persona o haga un reclamo, aparece aquí.</p>}
            {list.map((c) => {
              const r = reasonOf(c.reason);
              return (
                <button key={c.id} type="button" role="listitem" className={s.item} aria-current={openId === c.id ? "true" : undefined} onClick={() => setOpenId(c.id)}>
                  <span className={s.itemTop}>
                    <span className={`${s.kind} ${c.status === "CLOSED" ? s.kindClosed : ""}`}>{c.status === "CLOSED" ? "Cerrada" : r.kind}</span>
                    {c.orderNumber && <span className={s.order}>Pedido #{c.orderNumber}</span>}
                    {c.unread && <span className={s.unread}>Nuevo</span>}
                    <time className={s.time} dateTime={c.lastMessageAt}>{time(c.lastMessageAt)}</time>
                  </span>
                  {c.lastMessage && <span className={s.preview}>{c.lastAuthor === "STAFF" ? "Tú: " : ""}{c.lastMessage}</span>}
                </button>
              );
            })}
          </div>
          {openId
            ? <Thread key={openId} id={openId} onChanged={load} />
            : <p className={`${s.thread} ${s.placeholder}`}>Elige una conversación para ver lo que escribió el comprador.</p>}
        </div>
      )}
    </section>
  );
}

function Thread({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [thread, setThread] = useState<InboxThread | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const read = () => messagesOps.get(id).then((t) => { if (alive) { setThread(t); setError(null); } }, (e: unknown) => { if (alive) setError(message(e)); });
    void read().then(onChanged);
    const t = window.setInterval(() => void read(), POLL_MS);
    return () => { alive = false; window.clearInterval(t); };
  }, [id, onChanged]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [thread?.messages.length]);

  const act = async (fn: () => Promise<InboxThread>) => {
    setBusy(true);
    setError(null);
    try {
      setThread(await fn());
      onChanged();
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const reply = async () => {
    const body = text.trim();
    if (!body) return;
    if (await act(() => messagesOps.reply(id, body))) setText("");
  };

  if (!thread) return <div className={s.thread}>{error ? <p role="alert" className={s.error}>{error}</p> : <p className={s.muted}>Cargando…</p>}</div>;
  const r = reasonOf(thread.reason);
  return (
    <div className={s.thread}>
      <header className={s.threadHead}>
        <div>
          <h2 className={s.threadTitle}>{r.kind}{thread.orderNumber ? `, pedido #${thread.orderNumber}` : ""}</h2>
          {r.text && <p className={s.reason}>{r.text}</p>}
        </div>
        <div className={s.headActions}>
          {thread.trackingToken && <a className={s.secondary} href={`/track/${thread.trackingToken}`} target="_blank" rel="noreferrer">Ver el pedido</a>}
          {thread.status !== "CLOSED" && <button type="button" className={s.secondary} disabled={busy} onClick={() => void act(() => messagesOps.close(id))}>Cerrar conversación</button>}
        </div>
      </header>
      <div className={s.messages} aria-live="polite">
        {thread.messages.map((m) => <Line key={m.id} m={m} />)}
        <div ref={end} />
      </div>
      <form className={s.composer} onSubmit={(e) => { e.preventDefault(); void reply(); }}>
        {error && <p role="alert" className={s.error}>{error}</p>}
        <label htmlFor="ops-reply" className={s.label}>Tu respuesta</label>
        <div className={s.inputRow}>
          <textarea id="ops-reply" className={s.field} rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Escríbele al comprador" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void reply(); } }} />
          <button type="submit" className={s.send} disabled={busy || !text.trim()} aria-busy={busy}>Enviar respuesta</button>
        </div>
        <p className={s.hint}>No prometas lo que la tienda no pueda cumplir. Las devoluciones se registran en el pedido, desde Pedidos.</p>
      </form>
    </div>
  );
}

function Line({ m }: { m: AssistantMessage }) {
  const who = m.author === "BUYER" ? "Comprador" : m.author === "ASSISTANT" ? "Asistente virtual" : m.author === "STAFF" ? (m.staffName ?? "Tienda") : "Aviso";
  const products = m.cards.filter((c) => c.type === "product");
  return (
    <div className={`${s.line} ${m.author === "BUYER" ? s.buyer : m.author === "STAFF" ? s.staff : m.author === "SYSTEM" ? s.system : s.bot}`}>
      <p className={s.who}>{who}<time dateTime={m.createdAt}>{time(m.createdAt)}</time></p>
      {m.body.trim() && <p className={s.text}>{m.body}</p>}
      {products.length > 0 && (
        <p className={s.cards}>Le mostró: {products.map((c) => (c.type === "product" ? `${c.name} (${c.fromPrice ? "desde " : ""}${formatMoney(c.price, "BOB")})` : "")).join(", ")}</p>
      )}
    </div>
  );
}
