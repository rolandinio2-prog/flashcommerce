"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  assistantAvailable, openConversation, readConversation, sendMessage,
  type AssistantCard, type AssistantConversation, type AssistantMessage, type AssistantState,
} from "../../../lib/assistant-api";
import { formatMoney } from "../../../lib/money";
import { Icon, type IconName } from "./fp-icons";
import { StoreLogo } from "./marketplace-shared";
import { ORDER_STATUS_LABEL, readSavedOrders } from "./saved-orders";
import s from "./assistant-chat.module.css";

/**
 * Buyer chat (design/chat/PLAN.md; design/app/fastpay-app.pen: Tienda, con asistente G7xTXa, Asistente, inicio FH3jl,
 * te recomienda mD0DH, agregado al pedido Edfnr, estado del pedido jZ6yS, reclamo U1dq4, con una persona KKmGJ,
 * Asistente FastPay G8GzO). A store's chat when `store` is given; FastPay help otherwise.
 */
export interface AssistantStore { tenant: string; branch: string; name: string; logoUrl: string | null; brandColor: string | null }

const OPTIONS_STORE: [IconName, string][] = [
  ["sparkles", "¿Qué me recomiendas?"],
  ["bike", "¿Por dónde viene mi pedido?"],
  ["alert", "Tuve un problema con mi pedido"],
  ["timer", "Horario y costo de envío"],
];
const OPTIONS_FASTPAY: [IconName, string][] = [
  ["qr", "¿Cómo pago con QR?"],
  ["bike", "¿Dónde está mi pedido?"],
  ["wallet", "Quiero una devolución"],
  ["user", "Hablar con una persona"],
];
const OFFLINE = "No pudimos enviar tu mensaje. Revisa tu conexión e inténtalo de nuevo.";
const POLL_MS = 5000;

const keyOf = (store: AssistantStore | null) =>
  `flashcommerce.assistant:v1:${store ? `${store.tenant}:${store.branch}` : "fastpay"}`;
function savedConversation(key: string): AssistantConversation | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
    return v && typeof v === "object" && typeof (v as AssistantConversation).id === "string" && typeof (v as AssistantConversation).token === "string"
      ? (v as AssistantConversation) : null;
  } catch {
    return null;
  }
}
const errorText = (e: unknown) => (e instanceof Error && !/^Flash API error/.test(e.message) ? e.message : OFFLINE);

export function AssistantLauncher({ store, raised = false, aboveNav = false, onProduct }: {
  store: AssistantStore | null;
  /** The store's «Ver mi pedido» bar is showing: the button sits above it. */
  raised?: boolean;
  /** Marketplace: sit above the phone tab bar (shown below 900 px). */
  aboveNav?: boolean;
  /** «Agregar» on a product card: the store opens that product. */
  onProduct?: (productId: string) => void;
}) {
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const fab = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    assistantAvailable(ctrl.signal).then((r) => setAvailable(r.available), () => undefined);
    return () => ctrl.abort();
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    window.setTimeout(() => fab.current?.focus(), 0);
  }, []);

  if (!available) return null;
  const name = store?.name ?? "FastPay";
  return (
    <>
      {!open && (
        <button ref={fab} type="button" className={`${s.fab} ${raised ? s.fabRaised : ""} ${aboveNav ? s.fabAboveNav : ""}`} onClick={() => setOpen(true)}
          aria-label={store ? `Escribir a ${name}` : "Ayuda de FastPay"} aria-haspopup="dialog">
          <Icon name="chat" size={24} />
        </button>
      )}
      {open && <AssistantDialog store={store} onClose={close} onProduct={(id) => { close(); onProduct?.(id); }} />}
    </>
  );
}

function AssistantDialog({ store, onClose, onProduct }: { store: AssistantStore | null; onClose: () => void; onProduct: (id: string) => void }) {
  const key = keyOf(store);
  const [conv, setConv] = useState<AssistantConversation | null>(null);
  const [state, setState] = useState<AssistantState>({ status: "BOT", assistant: true, messages: [] });
  const [pending, setPending] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const lastId = state.messages.at(-1)?.id ?? 0;

  const merge = useCallback((next: AssistantState) => {
    setState((prev) => {
      const seen = new Set(prev.messages.map((m) => m.id));
      return { status: next.status, assistant: next.assistant, messages: [...prev.messages, ...next.messages.filter((m) => !seen.has(m.id))] };
    });
  }, []);

  // A chat started earlier on this phone opens where it was (a person of the store may have answered).
  useEffect(() => {
    const saved = savedConversation(key);
    if (!saved) { setLoading(false); return; } // eslint-disable-line react-hooks/set-state-in-effect -- reads localStorage after mount
    const ctrl = new AbortController();
    readConversation(saved, 0, ctrl.signal)
      .then((r) => { setConv(saved); merge(r); })
      .catch(() => { if (!ctrl.signal.aborted) localStorage.removeItem(key); })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [key, merge]);

  // While a person attends, their answers arrive without reloading.
  useEffect(() => {
    if (!conv || state.status !== "HANDOFF") return;
    const t = window.setInterval(() => {
      readConversation(conv, lastId).then(merge, () => undefined);
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [conv, state.status, lastId, merge]);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.messages.length, pending]);

  const send = async (raw: string) => {
    const body = raw.trim();
    if (!body || pending) return;
    setError(null);
    setPending(body);
    setText("");
    try {
      let c = conv;
      if (!c) {
        const opened = await openConversation(store?.tenant ?? null, store?.branch ?? null);
        c = { id: opened.id, token: opened.token };
        try { localStorage.setItem(key, JSON.stringify(c)); } catch { /* the chat still works for this visit */ }
        setConv(c);
      }
      const orders = readSavedOrders().filter((o) => !store || o.tenant === store.tenant).slice(0, 10).map((o) => o.trackingToken);
      merge(await sendMessage(c, body, orders, lastId));
    } catch (e) {
      setError(errorText(e));
      setText(body);
    } finally {
      setPending(null);
    }
  };

  const name = store?.name ?? "Ayuda de FastPay";
  const person = state.status === "HANDOFF";
  const statusLine = person
    ? store ? "Te atiende una persona de la tienda" : "Te atiende el equipo de FastPay"
    : state.assistant ? "Asistente virtual, en línea" : store ? "Te responde la tienda" : "Te responde el equipo de FastPay";
  const empty = !loading && state.messages.length === 0 && !pending;
  const last = state.messages.at(-1);
  const replies = !pending && last?.author === "ASSISTANT" ? last.cards.find((c) => c.type === "replies") : undefined;

  return (
    <div className={s.root}>
      <div className={s.backdrop} onClick={onClose} aria-hidden="true" />
      <section className={s.sheet} role="dialog" aria-modal="true" aria-labelledby="assistant-title">
        <header className={s.head}>
          <button type="button" className={s.iconButton} onClick={onClose} aria-label="Cerrar el chat"><Icon name="close" size={22} /></button>
          {store
            ? <StoreLogo name={store.name} logoUrl={store.logoUrl} color={store.brandColor} size={40} />
            : <span className={s.fpLogo} aria-hidden="true">FP</span>}
          <div className={s.titleBlock}>
            <h2 id="assistant-title" className={s.title}>{name}</h2>
            <p className={s.status}><span className={s.dot} aria-hidden="true" />{statusLine}</p>
          </div>
        </header>

        <div ref={list} className={s.messages} aria-live="polite" aria-busy={loading || Boolean(pending)}>
          {loading && <p className={s.muted}>Cargando la conversación…</p>}
          {empty && (
            <>
              <div className={s.bot}>
                {state.assistant
                  ? <><p>¡Hola! Soy el asistente virtual de {store ? store.name : "FastPay"}.</p>
                      <p>{store ? "Te ayudo a elegir, armar tu pedido, ver por dónde viene o resolver un problema. ¿En qué te ayudo?" : "Te ayudo con pagos, pedidos, envíos y devoluciones. ¿En qué te ayudo?"}</p></>
                  : <p>{store ? `¡Hola! Escríbenos y una persona de ${store.name} te responde aquí.` : "¡Hola! Para hablar con una persona de FastPay, escríbenos a soporte@fastpay.com.bo con tu número de pedido."}</p>}
              </div>
              <div className={s.options}>
                {(store ? OPTIONS_STORE : OPTIONS_FASTPAY).map(([icon, label]) => (
                  <button key={label} type="button" className={s.option} onClick={() => void send(label)}>
                    <Icon name={icon} size={20} className={s.optionIcon} />{label}
                  </button>
                ))}
              </div>
              {state.assistant && (
                <p className={s.notice}><Icon name="sparkles" size={16} />Respuestas generadas con IA. Puede equivocarse: revisa tu pedido antes de pagar. Si lo necesitas, te pasamos con una persona{store ? " de la tienda" : ""}.</p>
              )}
            </>
          )}
          {state.messages.map((m, i) => <Bubble key={m.id} message={m} previous={state.messages[i - 1]} onProduct={onProduct} />)}
          {pending && <div className={s.userRow}><p className={s.user}>{pending}</p></div>}
          {pending && state.status === "BOT" && state.assistant && (
            <p className={s.typing}><span className={s.typingDots} aria-hidden="true"><i /><i /><i /></span>Escribiendo…</p>
          )}
        </div>

        <form className={s.composer} onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          {error && <p role="alert" className={s.error}>{error}</p>}
          {replies && replies.type === "replies" && (
            <div className={s.suggestions}>
              {replies.options.map((o) => <button key={o} type="button" className={s.chip} onClick={() => void send(o)}>{o}</button>)}
            </div>
          )}
          <div className={s.inputRow}>
            <label htmlFor="assistant-input" className={s.sr}>Tu mensaje</label>
            <textarea id="assistant-input" ref={input} className={s.field} rows={1} maxLength={1000} value={text}
              placeholder={person ? (store ? "Escríbele a la tienda" : "Escríbenos") : "Escribe tu pregunta"}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(text); } }} />
            <button type="submit" className={s.send} disabled={!text.trim() || Boolean(pending)} aria-busy={Boolean(pending)} aria-label="Enviar mensaje">
              <Icon name="send" size={22} />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function Bubble({ message: m, previous, onProduct }: { message: AssistantMessage; previous?: AssistantMessage; onProduct: (id: string) => void }) {
  if (m.author === "BUYER") return <div className={s.userRow}><p className={s.user}>{m.body}</p></div>;
  if (m.author === "SYSTEM") return <p className={s.system}><Icon name="info" size={16} />{m.body}</p>;
  const staff = m.author === "STAFF";
  const joined = staff && previous?.author !== "STAFF";
  return (
    <>
      {joined && <p className={s.divider}><span>{m.staffName ?? "Una persona"} se unió a la conversación</span></p>}
      <div className={s.botGroup}>
        {staff && <p className={s.staffName}>{m.staffName ?? "La tienda"}</p>}
        {m.body.trim() && (
          <div className={staff ? s.staff : s.bot}>
            {m.body.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
          </div>
        )}
        {m.cards.map((c, i) => <Card key={i} card={c} onProduct={onProduct} />)}
      </div>
    </>
  );
}

function Card({ card: c, onProduct }: { card: AssistantCard; onProduct: (id: string) => void }) {
  if (c.type === "product")
    return (
      <article className={s.product}>
        {c.imageUrl
          // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
          ? <img src={c.imageUrl} alt="" width={64} height={64} className={s.photo} />
          : <span className={`${s.photo} ${s.noPhoto}`}>Sin foto</span>}
        <div className={s.productInfo}>
          <h3 className={s.productName}>{c.name}</h3>
          {c.description && <p className={s.productDesc}>{c.description}</p>}
          <p className={s.price}>{c.fromPrice ? "desde " : ""}{formatMoney(c.price, "BOB")}</p>
          {c.available
            ? <button type="button" className={s.add} onClick={() => onProduct(c.productId)} aria-label={`Agregar ${c.name}`}><Icon name="plus" size={18} />Agregar</button>
            : <p className={s.soldOut}>No disponible</p>}
        </div>
      </article>
    );
  if (c.type === "order")
    return (
      <article className={s.order}>
        <p className={s.orderRef}>Pedido #{c.orderNumber} de {c.tenantName}</p>
        <p className={s.orderState}>{ORDER_STATUS_LABEL[c.status as keyof typeof ORDER_STATUS_LABEL] ?? "En curso"}</p>
        {c.total > 0 && <p className={s.orderTotal}>{formatMoney(c.total, "BOB")}</p>}
        <a className={s.track} href={`/track/${c.trackingToken}`}>Ver seguimiento<Icon name="chevron" size={18} /></a>
      </article>
    );
  return null;
}
