"use client";

import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { errorText, getStoreProducts, type StoreProduct } from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import { type LiveAuction, type LiveChatMessage, type LiveHold, type LiveSession, liveOps, type YoutubeStatus } from "../../../../lib/live-api";
import { useLiveChanges } from "../../../../lib/live-realtime";
import s from "./ops-live.module.css";

/* W6 «En vivo» (design/web/fastpay-web.pen, page «W6 En vivo»): the Ops control room for live selling. */

const message = (e: unknown) => (e instanceof Error ? e.message : "No se pudo completar. Revisa tu conexión y vuelve a intentar.");
const PROVIDER: Record<LiveSession["videoProvider"], string> = { YOUTUBE: "YouTube", FACEBOOK: "Facebook", TIKTOK: "TikTok" };
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const hour = (iso: string) => new Date(iso).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false });
const day = (iso: string) => cap(new Date(iso).toLocaleDateString("es-BO", { weekday: "long", day: "numeric", month: "long" }));
const minutes = (ms: number) => Math.max(0, Math.round(ms / 60000));
function length(ms: number) {
  const m = minutes(ms);
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
}
function daysLeft(iso: string) {
  const d = Math.floor((new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  return d > 1 ? ` Faltan ${d} días.` : d === 1 ? " Es mañana." : d === 0 ? " Es hoy." : "";
}
/** The one-line summary under each live in «Tus vivos». */
function itemMeta(v: LiveSession) {
  if (v.status === "LIVE") return v.startedAt ? `Empezó a las ${hour(v.startedAt)}` : "En curso";
  if (v.status === "SCHEDULED") return v.scheduledFor ? `${day(v.scheduledFor)}, ${hour(v.scheduledFor)}` : "Sin fecha";
  const end = v.endedAt ?? v.createdAt;
  return v.startedAt ? `${day(end)}, ${length(Date.parse(end) - Date.parse(v.startedAt))}` : day(end);
}

/* Icons (stroke 2, 18 px like the design). */
const Icon = ({ d, size = 18 }: { d: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const IPlus = <Icon d={<path d="M12 5v14M5 12h14" />} />;
const IStop = <Icon d={<rect x="6" y="6" width="12" height="12" rx="2" />} />;
const IPlay = <Icon d={<path d="m7 4 13 8-13 8z" />} />;
const ILink = <Icon d={<><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></>} />;
const IQr = <Icon d={<><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" /></>} />;
const IPin = <Icon d={<><path d="M12 17v5" /><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z" /></>} />;
const IDots = <Icon size={20} d={<><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>} />;
const IEyeOff = <Icon d={<><path d="M3 3l18 18" /><path d="M10.6 5.1A10 10 0 0 1 22 12a17 17 0 0 1-3 3.9M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>} />;
const IBan = <Icon d={<><circle cx="12" cy="12" r="9" /><path d="m5.7 5.7 12.6 12.6" /></>} />;
const IVideo = <Icon size={40} d={<><rect x="2" y="6" width="14" height="12" rx="2" /><path d="m16 10 6-3v10l-6-3" /></>} />;
const IChat = <Icon size={24} d={<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />} />;
const IChatOff = <Icon d={<><path d="M3 3l18 18" /><path d="M8.5 4.6A8 8 0 0 1 20 15.5M18 18a8 8 0 0 1-8.6 1.1L4 20l1-4.6A8 8 0 0 1 6 6" /></>} />;
const IUsers = <Icon d={<><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /></>} />;
const IInfo = <Icon d={<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>} />;

/** One confirmation dialog for the whole panel: `ask` resolves true when the action button is pressed. */
type Confirm = { title: string; body: string; ok: string; cancel: string };
function useConfirm() {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<(Confirm & { done: (v: boolean) => void }) | null>(null);
  useEffect(() => {
    if (state && ref.current && !ref.current.open) ref.current.showModal();
  }, [state]);
  const close = (v: boolean) => {
    ref.current?.close();
    state?.done(v);
    setState(null);
  };
  const ask = useCallback((c: Confirm) => new Promise<boolean>((done) => setState({ ...c, done })), []);
  const node = (
    <dialog ref={ref} className={s.dialog} aria-labelledby="live-confirm-title" onCancel={(e) => { e.preventDefault(); close(false); }}>
      {state && (
        <>
          <h2 id="live-confirm-title" className={s.dialogTitle}>{state.title}</h2>
          <p className={s.help}>{state.body}</p>
          <div className={s.actions}>
            <button type="button" className={s.btn} autoFocus onClick={() => close(false)}>{state.cancel}</button>
            <button type="button" className={s.btnDanger} onClick={() => close(true)}>{state.ok}</button>
          </div>
        </>
      )}
    </dialog>
  );
  return { ask, node };
}
type Ask = ReturnType<typeof useConfirm>["ask"];

function Switch({ on, label, text, disabled, onChange }: { on: boolean; label?: string; text?: string; disabled?: boolean; onChange: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={s.switchRow} disabled={disabled} onClick={onChange}>
      <span className={s.switch} />
      {text}
    </button>
  );
}

/* ---------- New / edit form ---------- */

const VIDEO_HOST = /^https?:\/\/([\w-]+\.)*(youtube\.com|youtu\.be|facebook\.com|fb\.watch|tiktok\.com)\//i;
function linkHelp(url: string): { error?: string; help?: string } {
  const u = url.trim();
  if (!u) return {};
  if (!VIDEO_HOST.test(u))
    return { error: /instagram\./i.test(u) ? "Pega un enlace de YouTube, Facebook o TikTok. Instagram no deja mostrar sus vivos." : "Pega un enlace de YouTube, Facebook o TikTok." };
  if (/tiktok\.com/i.test(u)) return { help: "Es un vivo de TikTok: tus clientes verán un botón para abrirlo, porque TikTok no deja mostrarlo en la tienda." };
  return { help: `Es un vivo de ${/facebook\.com|fb\.watch/i.test(u) ? "Facebook" : "YouTube"}: tus clientes lo verán dentro de la tienda.` };
}
const pad = (n: number) => String(n).padStart(2, "0");
const toDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function SessionForm({ editing, onDone, onCancel }: { editing: LiveSession | null; onDone: (v: LiveSession) => void; onCancel: () => void }) {
  const when = editing?.scheduledFor ? new Date(editing.scheduledFor) : null;
  const [title, setTitle] = useState(editing?.title ?? "");
  const [videoUrl, setVideoUrl] = useState(editing?.videoUrl ?? "");
  const [later, setLater] = useState(Boolean(when));
  const [date, setDate] = useState(when ? toDay(when) : "");
  const [time, setTime] = useState(when ? toTime(when) : "19:00");
  const [touched, setTouched] = useState(false);
  const [past, setPast] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const link = linkHelp(videoUrl);
  const errors = {
    title: !title.trim() ? "Escribe un título." : undefined,
    link: !videoUrl.trim() ? "Pega el enlace del vivo." : link.error,
    date: later && !date ? "Elige el día." : later && past ? "Elige un día y hora que todavía no pasó." : undefined,
  };
  const show = (k: keyof typeof errors) => (touched || (k === "link" && link.error) ? errors[k] : undefined);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    const isPast = later && Boolean(date) && new Date(`${date}T${time || "00:00"}`).getTime() < Date.now();
    setPast(isPast);
    if (errors.title || errors.link || (later && !date) || isPast) return;
    setBusy(true);
    setError(null);
    const scheduledFor = later ? new Date(`${date}T${time || "00:00"}`).toISOString() : null;
    try {
      onDone(editing
        ? await liveOps.update(editing.id, { title: title.trim(), videoUrl: videoUrl.trim(), scheduledFor })
        : await liveOps.create({ title: title.trim(), videoUrl: videoUrl.trim(), ...(scheduledFor ? { scheduledFor } : {}) }));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  const field = (id: string, label: string, k: keyof typeof errors | null, control: ReactNode, help?: string) => (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      {control}
      {k && show(k) ? <span id={`${id}-msg`} className={s.fieldError}>{show(k)}</span> : help ? <span id={`${id}-msg`} className={s.fieldHelp}>{help}</span> : null}
    </div>
  );
  const aria = (id: string, k: keyof typeof errors, help?: string) => ({ id, "aria-invalid": Boolean(show(k)), "aria-describedby": show(k) || help ? `${id}-msg` : undefined });
  return (
    <form className={`${s.card} ${s.form}`} onSubmit={submit} noValidate aria-labelledby="live-form-title">
      <div className={s.cardHead}>
        <h2 id="live-form-title" className={s.cardTitle}>{editing ? `Editar ${editing.title}` : "Nuevo vivo"}</h2>
        <p className={s.help}>Transmite desde YouTube, Facebook o TikTok y pega aquí el enlace.</p>
      </div>
      {field("live-title", "Título", "title", <input {...aria("live-title", "title")} className={s.input} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej.: Liquidación de invierno" />)}
      {field("live-url", "Enlace del vivo", "link", <input {...aria("live-url", "link", link.help)} className={s.input} type="url" inputMode="url" maxLength={500} value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://www.youtube.com/live/…" />, link.help)}
      <div className={s.field} role="group" aria-labelledby="live-when">
        <span id="live-when">¿Cuándo empieza?</span>
        <div className={s.segmented}>
          <button type="button" className={s.segment} aria-pressed={!later} onClick={() => setLater(false)}>Ahora</button>
          <button type="button" className={s.segment} aria-pressed={later} onClick={() => setLater(true)}>Programar</button>
        </div>
      </div>
      {later && (
        <>
          <div className={s.pair}>
            {field("live-day", "Día", "date", <input {...aria("live-day", "date")} className={s.input} type="date" value={date} min={toDay(new Date())} onChange={(e) => { setDate(e.target.value); setPast(false); }} />)}
            {field("live-hour", "Hora", null, <input id="live-hour" className={s.input} type="time" value={time} onChange={(e) => { setTime(e.target.value); setPast(false); }} />)}
          </div>
          <p className={s.help}>Tus clientes verán «Próximo vivo» con el día y la hora en tu tienda.</p>
        </>
      )}
      {error && <p role="alert" className={s.alert}>{error}</p>}
      <div className={s.actions}>
        <button type="button" className={s.btn} onClick={onCancel}>Cancelar</button>
        <button type="submit" className={s.btnPrimary} disabled={busy}>{editing ? "Guardar cambios" : "Crear vivo"}</button>
      </div>
    </form>
  );
}

/* ---------- Chat ---------- */

function MessageMenu({ m, onHide, onBlock }: { m: LiveChatMessage; onHide: () => void; onBlock: () => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const canHide = !m.hidden, canBlock = Boolean(m.customerId) && !m.blocked;
  if (!canHide && !canBlock) return null;
  const pick = (fn: () => void) => { setOpen(false); fn(); };
  return (
    <div
      className={s.menuWrap}
      ref={wrap}
      onBlur={(e) => { if (!wrap.current?.contains(e.relatedTarget as Node)) setOpen(false); }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { setOpen(false); wrap.current?.querySelector<HTMLButtonElement>("button")?.focus(); return; }
        const items = [...(wrap.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
        if (!items.length) return;
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        const to = e.key === "ArrowDown" ? (i + 1) % items.length : e.key === "ArrowUp" ? (i - 1 + items.length) % items.length : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -1;
        if (to >= 0) { e.preventDefault(); items[to].focus(); }
      }}
    >
      <button type="button" className={s.iconBtn} aria-label={`Acciones del mensaje de ${m.author}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{IDots}</button>
      {open && (
        <div className={s.menu} role="menu">
          {canHide && <button type="button" role="menuitem" tabIndex={-1} className={s.menuItem} onClick={() => pick(onHide)}>{IEyeOff}Ocultar mensaje</button>}
          {canBlock && <button type="button" role="menuitem" tabIndex={-1} className={`${s.menuItem} ${s.menuDanger}`} onClick={() => pick(onBlock)}>{IBan}Bloquear a {m.author}</button>}
        </div>
      )}
    </div>
  );
}

function Chat({ session, ask }: { session: LiveSession; ask: Ask }) {
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => liveOps.chat(session.id, "0").then((r) => alive && setMessages(r.messages), (e: unknown) => alive && setError(message(e)));
    void load();
    return () => {
      alive = false;
    };
  }, [session.id, session.status, tick]);
  // L4: new messages arrive as soon as they are written (every 3 s only while realtime is down).
  useLiveChanges(session.status === "LIVE" ? session.id : null, "chat", useCallback(() => setTick((n) => n + 1), []));
  const act = (fn: () => Promise<unknown>) => { setError(null); void fn().then(() => setTick((n) => n + 1), (e: unknown) => setError(message(e))); };
  const closed = !session.chatEnabled || session.status === "ENDED";
  const last = session.status === "LIVE" ? messages[messages.length - 1] : undefined;
  return (
    <section className={s.card} aria-labelledby="live-chat-title">
      <div className={s.cardHead}>
        <h2 id="live-chat-title" className={s.cardTitle}>Chat</h2>
        {messages.length > 0 && <p className={s.help}>{session.status === "LIVE" ? "Se actualiza solo. " : ""}Toca «…» para ocultar un mensaje o bloquear a alguien.</p>}
      </div>
      <p className={s.sr} aria-live="polite">{last && !last.hidden ? `${last.author}: ${last.body}` : ""}</p>
      {error && <p role="alert" className={s.alert}>{error}</p>}
      {closed && session.status === "LIVE" && <p className={s.notice}>{IChatOff}<span>Cerraste el chat: tus clientes ven el vivo pero no pueden escribir. Ábrelo con «Chat abierto».</span></p>}
      {messages.length === 0 ? (
        !closed && <div className={s.empty}>{IChat}<span>Sin comentarios todavía. Invita a tus seguidores a preguntar por los productos.</span></div>
      ) : (
        <ul className={s.chat}>
          {messages.map((m) => (
            <li key={m.id} className={s.msg}>
              <div className={s.grow}>
                <span className={s.author}>{m.author}</span>
                <span className={s.at}>{hour(m.at)}</span>
                {m.hidden ? <p className={s.hiddenMsg}>{m.blocked ? "Mensaje oculto: bloqueaste a esta persona" : "Mensaje oculto"}</p> : <p className={s.body1}>{m.body}</p>}
              </div>
              <MessageMenu
                m={m}
                onHide={() => act(() => liveOps.hide(session.id, m.id))}
                onBlock={() => void ask({ title: `¿Bloquear a ${m.author}?`, body: "No podrá escribir en tus vivos y se ocultan sus mensajes.", ok: "Bloquear", cancel: "Volver" }).then((ok) => { if (ok) act(() => liveOps.block(session.id, m.customerId!)); })}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- Auctions ---------- */

function useAuctions(sessionId: string) {
  const [list, setList] = useState<LiveAuction[]>([]);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () =>
      liveOps.auctions(sessionId).then(
        (r) => {
          if (!alive) return;
          setList(r.auctions);
          const now = r.auctions[0]?.serverNow;
          if (now) setOffset(Date.parse(now) - Date.now());
        },
        (e: unknown) => alive && setError(message(e)),
      );
    void load();
    return () => {
      alive = false;
    };
  }, [sessionId, tick]);
  useLiveChanges(sessionId, "auction", useCallback(() => setTick((n) => n + 1), []));
  const act = (fn: () => Promise<unknown>) => { setError(null); return fn().then(() => { setTick((n) => n + 1); return true; }, (e: unknown) => { setError(message(e)); return false; }); };
  return { list, offset, error, act };
}

function Countdown({ endsAt, offset }: { endsAt: string; offset: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((Date.parse(endsAt) - now - offset) / 1000));
  return <span className={s.time}>{left > 0 ? `Quedan ${Math.floor(left / 60)}:${pad(left % 60)}` : "Cerrando…"}</span>;
}

const terms = (a: LiveAuction) => `Base ${formatMoney(a.startPrice)}, sube de a ${formatMoney(a.minIncrement)}`;
function outcome(a: LiveAuction): [string, string, string] {
  const won = a.winnerName && a.currentPrice != null ? `Ganó ${a.winnerName} con ${formatMoney(a.currentPrice)}.` : "";
  if (a.status === "DRAFT") return [`${terms(a)}, ${a.durationSeconds} segundos.`, "", ""];
  if (a.status === "RUNNING") return [`${terms(a)}.`, "En curso", s.tagLive];
  if (a.status === "CANCELLED") return ["La cancelaste. No hubo ganador.", "Cancelada", ""];
  switch (a.outcome) {
    case "PENDING_PAYMENT": return [`${won} Tiene hasta las ${a.paymentDeadline ? hour(a.paymentDeadline) : "—"} para pagar.`, "Esperando pago", ""];
    case "PAID": return [`${won} Ya pagó${a.orderNumber ? `: pedido #${a.orderNumber}` : ""}.`, "Pagada", s.tagOk];
    case "UNPAID": return [`${won} No pagó a tiempo.`, "No pagada", s.tagBad];
    default: return ["Nadie ofertó.", "Sin ofertas", ""];
  }
}

const AUCTION_DEFAULTS = { productId: "", startPrice: "", minIncrement: "5", durationSeconds: "90", paymentMinutes: "30" };
function AuctionForm({ session, onCreate, onCancel }: { session: LiveSession; onCreate: (b: Parameters<typeof liveOps.createAuction>[1]) => Promise<boolean>; onCancel: () => void }) {
  const products = session.products ?? [];
  const [f, setF] = useState({ ...AUCTION_DEFAULTS, productId: session.pinnedProductId ?? "" });
  const [touched, setTouched] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const num = (v: string) => Number(v.replace(",", "."));
  const errors: Partial<Record<keyof typeof f, string>> = {
    productId: !f.productId ? "Elige un producto." : undefined,
    startPrice: !(num(f.startPrice) >= 1) ? "Desde Bs 1." : undefined,
    minIncrement: !(num(f.minIncrement) >= 0.5) ? "Desde Bs 0.50." : undefined,
    durationSeconds: !(num(f.durationSeconds) >= 30 && num(f.durationSeconds) <= 3600) ? "Entre 30 y 3600." : undefined,
    paymentMinutes: !(num(f.paymentMinutes) >= 5 && num(f.paymentMinutes) <= 1440) ? "Entre 5 y 1440." : undefined,
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (Object.values(errors).some(Boolean)) return;
    if (await onCreate({ productId: f.productId, startPrice: num(f.startPrice), minIncrement: num(f.minIncrement), durationSeconds: num(f.durationSeconds), paymentMinutes: num(f.paymentMinutes) })) onCancel();
  }
  const input = (k: keyof typeof f, label: string, help?: string) => {
    const id = `auction-${k}`, err = touched ? errors[k] : undefined;
    return (
      <div className={s.field}>
        <label htmlFor={id}>{label}</label>
        <input id={id} className={s.input} inputMode="decimal" value={f[k]} onChange={set(k)} aria-invalid={Boolean(err)} aria-describedby={err || help ? `${id}-msg` : undefined} />
        {err ? <span id={`${id}-msg`} className={s.fieldError}>{err}</span> : help ? <span id={`${id}-msg`} className={s.fieldHelp}>{help}</span> : null}
      </div>
    );
  };
  return (
    <form className={s.form} onSubmit={submit} noValidate aria-labelledby="auction-form-title">
      <div className={s.cardHead}>
        <h3 id="auction-form-title" className={s.cardTitle}>Preparar subasta</h3>
        <p className={s.help}>Elige un producto del vivo. La inicias cuando lo muestres en cámara.</p>
      </div>
      <div className={s.field}>
        <label htmlFor="auction-productId">Producto</label>
        <select id="auction-productId" className={s.input} value={f.productId} onChange={set("productId")} aria-invalid={Boolean(touched && errors.productId)} aria-describedby={(touched && errors.productId) || !products.length ? "auction-productId-msg" : undefined}>
          <option value="">Elige un producto del vivo</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {touched && errors.productId ? <span id="auction-productId-msg" className={s.fieldError}>{errors.productId}</span> : !products.length ? <span id="auction-productId-msg" className={s.fieldHelp}>Primero enciende productos en «Productos del vivo».</span> : null}
      </div>
      <div className={s.pair}>{input("startPrice", "Precio base (Bs)")}{input("minIncrement", "Sube de a (Bs)")}</div>
      <div className={s.pair}>{input("durationSeconds", "Dura (segundos)")}{input("paymentMinutes", "Plazo de pago (min)", "Si no paga a tiempo, la subasta queda como no pagada.")}</div>
      <p className={s.help}>Si alguien ofrece en los últimos 15 segundos, la subasta se alarga 15 segundos más.</p>
      <div className={s.actions}>
        <button type="button" className={s.btn} onClick={onCancel}>Cancelar</button>
        <button type="submit" className={s.btnPrimary}>Preparar subasta</button>
      </div>
    </form>
  );
}

function Auctions({ session, ask }: { session: LiveSession; ask: Ask }) {
  const { list, offset, error, act } = useAuctions(session.id);
  const [preparing, setPreparing] = useState(false);
  const running = list.find((a) => a.status === "RUNNING");
  const rest = list.filter((a) => a !== running);
  const cancel = (a: LiveAuction) =>
    void ask({ title: "¿Cancelar la subasta?", body: "No habrá ganador y las ofertas de esta subasta se descartan.", ok: "Cancelar subasta", cancel: "Volver" }).then((ok) => { if (ok) void act(() => liveOps.cancelAuction(a.id)); });
  const open = session.status !== "ENDED";
  if (!open && list.length === 0) return null;
  return (
    <>
      {running && (
        <section className={`${s.card} ${s.cardAuction}`} aria-labelledby="auction-running">
          <div className={s.auctionHead}>
            <h2 id="auction-running" className={`${s.cardTitle} ${s.grow}`}>Subasta en curso</h2>
            {running.endsAt && <Countdown endsAt={running.endsAt} offset={offset} />}
          </div>
          <p className={s.help}>{running.product.name}. {terms(running)}.</p>
          <div className={s.bid}>
            <span className={s.bidLabel}>Oferta más alta</span>
            <span className={s.bidValue}>{running.currentPrice != null ? formatMoney(running.currentPrice) : "Sin ofertas"}</span>
            <span className={s.meta}>{running.bidCount ? `${running.winnerName ? `${running.winnerName}, ` : ""}${running.bidCount} ${running.bidCount === 1 ? "oferta" : "ofertas"}` : `Nadie ofertó todavía. Empieza en ${formatMoney(running.startPrice)}.`}</span>
          </div>
          <div className={s.row}><button type="button" className={s.btn} onClick={() => cancel(running)}>Cancelar subasta</button></div>
        </section>
      )}
      <section className={s.card} aria-labelledby="auctions-title">
        {preparing ? (
          <AuctionForm session={session} onCreate={(b) => act(() => liveOps.createAuction(session.id, b))} onCancel={() => setPreparing(false)} />
        ) : (
          <div className={s.liveHead}>
            <div className={`${s.cardHead} ${s.grow}`}>
              <h2 id="auctions-title" className={s.cardTitle}>Subastas del vivo</h2>
              <p className={s.help}>{rest.some((a) => a.status === "DRAFT") ? "Las preparadas esperan a que las inicies." : "Prepara una subasta y iníciala cuando muestres el producto."}</p>
            </div>
            {open && <button type="button" className={s.btn} onClick={() => setPreparing(true)}>{IPlus}Preparar</button>}
          </div>
        )}
        {error && <p role="alert" className={s.alert}>{error}</p>}
        {rest.length > 0 && (
          <ul className={s.auctions}>
            {rest.map((a) => {
              const [text, tag, tone] = outcome(a);
              return (
                <li key={a.id} className={s.auction}>
                  <div className={s.grow}>
                    <div className={s.productName}>{a.product.name}</div>
                    <div className={s.meta}>{text}</div>
                  </div>
                  {a.status === "DRAFT" ? (
                    <span className={s.row}>
                      <button type="button" className={s.btnPrimary} disabled={session.status !== "LIVE" || Boolean(running)} title={session.status !== "LIVE" ? "Inicia el vivo primero" : running ? "Ya hay una subasta en curso" : undefined} onClick={() => void act(() => liveOps.startAuction(a.id))}>Iniciar</button>
                      <button type="button" className={s.btn} onClick={() => cancel(a)}>Cancelar</button>
                    </span>
                  ) : tag ? <span className={`${s.tag} ${tone}`}>{tag}</span> : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

/* ---------- V3: «Lo quiero» holds (design `Ops, en vivo apartados` eOgYP) ---------- */

const HOLD_MINUTES = [5, 10, 15, 20, 30];
function holdState(h: LiveHold, now: number): [string, string] {
  if (h.status === "PAID") return [`Pagado, ${formatMoney(h.total)}`, s.holdPaid];
  if (h.status === "CONFIRMED") return ["Confirmado sin pago", s.holdPaid];
  if (h.status === "EXPIRED") return ["Venció, liberada", ""];
  const left = Date.parse(h.deadline) - now;
  if (left < 60_000) return ["Menos de 1 min", s.holdUrgent];
  return [`${Math.floor(left / 60_000)} min para pagar`, ""];
}

function Holds({ session, ask }: { session: LiveSession; ask: Ask }) {
  const [holds, setHolds] = useState<LiveHold[]>([]);
  const [mins, setMins] = useState(10);
  const [error, setError] = useState<string | null>(null);
  /** The hold being saved, or "minutes": a second tap on «Dar 5 min más» would add 5 more. */
  const [saving, setSaving] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let alive = true;
    liveOps.holds(session.id).then(
      (r) => {
        if (!alive) return;
        setHolds(r.holds);
        setMins(r.holdMinutes);
        if (r.holds[0]) setOffset(Date.parse(r.holds[0].serverNow) - Date.now());
      },
      (e: unknown) => alive && setError(message(e)),
    );
    return () => {
      alive = false;
    };
  }, [session.id, tick]);
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 2_000);
    const reload = setInterval(() => setTick((n) => n + 1), 10_000);
    return () => {
      clearInterval(clock);
      clearInterval(reload);
    };
  }, []);
  const act = (what: string, fn: () => Promise<unknown>) => {
    setError(null);
    setSaving(what);
    return fn().then(() => setTick((n) => n + 1), (e: unknown) => setError(message(e))).finally(() => setSaving(null));
  };
  if (session.status === "SCHEDULED" || (session.status === "ENDED" && holds.length === 0)) return null;
  const paid = holds.filter((h) => h.status === "PAID" || h.status === "CONFIRMED").length;
  const rows = holds.flatMap((h) => h.items.map((i, k) => ({ h, i, first: k === 0 })));
  const confirm = (h: LiveHold) =>
    void ask({ title: `¿Confirmar el pedido de ${h.customerName}?`, body: "La prenda queda separada para ella aunque todavía no pagó. Cobra por tu cuenta, por ejemplo al entregar.", ok: "Confirmar sin pago", cancel: "Volver" })
      .then((ok) => { if (ok) void act(h.orderId, () => liveOps.confirmHold(h.orderId)); });
  return (
    <section className={s.card} aria-labelledby="holds-title">
      <div className={s.liveHead}>
        <h2 id="holds-title" className={`${s.cardTitle} ${s.grow}`}>Apartados</h2>
        <span className={s.meta}>{rows.length === 1 ? "1 apartado" : `${rows.length} apartados`}, {paid === 1 ? "1 pagado" : `${paid} pagados`}</span>
      </div>
      <div className={s.liveHead}>
        <label htmlFor="hold-minutes" className={`${s.help} ${s.grow}`}>Tiempo para pagar</label>
        <select id="hold-minutes" className={`${s.input} ${s.holdSelect}`} value={mins} disabled={session.status !== "LIVE" || saving !== null} aria-busy={saving === "minutes"}
          onChange={(e) => { const m = Number(e.target.value); setMins(m); void act("minutes", () => liveOps.holdMinutes(session.id, m)); }}>
          {HOLD_MINUTES.map((m) => <option key={m} value={m}>{m} min</option>)}
        </select>
      </div>
      {error && <p role="alert" className={s.alert}>{error}</p>}
      {rows.length === 0 ? (
        <p className={s.help}>Cuando una clienta toque «Lo quiero» en la prenda fijada, aparece aquí con su talla y el tiempo que le queda para pagar.</p>
      ) : (
        <ul className={s.holds}>
          {rows.map(({ h, i, first }) => {
            const [state, tone] = holdState(h, now + offset);
            return (
              <li key={`${h.orderId}-${i.productId}`} className={`${s.holdRow} ${h.status === "PAID" || h.status === "CONFIRMED" ? s.holdRowPaid : ""}`}>
                <div className={s.holdTop}>
                  <b className={s.grow}>{h.customerName}</b>
                  <span className={`${s.holdState} ${tone}`}>{state}</span>
                </div>
                <span className={s.meta}>{i.name}{h.status === "EXPIRED" ? ". Volvió a estar disponible en la tienda." : ""}</span>
                {h.status === "HELD" && first && (
                  <div className={s.holdActions}>
                    <button type="button" className={s.btn} disabled={saving !== null} aria-busy={saving === h.orderId} onClick={() => void act(h.orderId, () => liveOps.extendHold(h.orderId))}>Dar 5 min más</button>
                    <button type="button" className={s.btn} disabled={saving !== null} aria-busy={saving === h.orderId} onClick={() => confirm(h)}>Confirmar sin pago</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className={s.help}>Si no pagan a tiempo, la prenda vuelve a estar disponible sola.</p>
    </section>
  );
}

/* ---------- Selected live ---------- */

function SessionView({ id, tenantCode, branchCode, ask, onChanged, onEdit }: { id: string; tenantCode: string; branchCode: string; ask: Ask; onChanged: () => void; onEdit: (v: LiveSession) => void }) {
  const [v, setV] = useState<LiveSession | null>(null);
  const [catalog, setCatalog] = useState<StoreProduct[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogTry, setCatalogTry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    liveOps.get(id).then((x) => alive && setV(x), (e: unknown) => alive && setError(message(e)));
    return () => {
      alive = false;
    };
  }, [id]);
  useEffect(() => {
    const ctrl = new AbortController();
    getStoreProducts(tenantCode, branchCode, ctrl.signal).then(
      (items) => { setCatalog(items); setCatalogError(null); },
      (e: unknown) => { if (!ctrl.signal.aborted) setCatalogError(errorText(e, "Inténtalo de nuevo.")); });
    return () => ctrl.abort();
  }, [tenantCode, branchCode, catalogTry]);
  async function run(fn: () => Promise<LiveSession>) {
    setBusy(true);
    setError(null);
    try {
      setV(await fn());
      onChanged();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (!v) return <div className={s.col}><section className={s.card}>{error ? <p role="alert" className={s.alert}>{error}</p> : <p className={s.help}>Cargando…</p>}</section></div>;
  const featured = (v.products ?? []).map((p) => p.id);
  const toggle = (pid: string) => run(() => liveOps.update(v.id, { productIds: featured.includes(pid) ? featured.filter((x) => x !== pid) : [...featured, pid] }));
  const pin = (pid: string | null) => run(() => liveOps.update(v.id, { pinnedProductId: pid }));
  const publicUrl = typeof window === "undefined" ? "" : `${window.location.origin.replace("//ops.", "//app.").replace("//admin.", "//app.")}/live/${tenantCode}/${branchCode}`;
  const provider = PROVIDER[v.videoProvider];
  const end = () => void ask({ title: "¿Terminar el vivo?", body: `Tu tienda deja de mostrarlo y el chat se cierra. Recuerda cortar también la transmisión en ${provider}.`, ok: "Terminar vivo", cancel: "Seguir en vivo" }).then((ok) => { if (ok) void run(() => liveOps.end(v.id)); });
  const copy = () => void navigator.clipboard.writeText(publicUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => setError("No se pudo copiar. Copia el enlace a mano: " + publicUrl));
  const meta =
    v.status === "LIVE" ? `En ${provider}. ${v.startedAt ? `Empezó a las ${hour(v.startedAt)}, hace ${length(now - Date.parse(v.startedAt))}.` : ""}`
    : v.status === "SCHEDULED" ? (v.scheduledFor ? `${day(v.scheduledFor)}, ${hour(v.scheduledFor)}.${daysLeft(v.scheduledFor)}` : "Sin fecha. Inícialo cuando empieces a transmitir.")
    : `${day(v.endedAt ?? v.createdAt)}${v.startedAt && v.endedAt ? `, de ${hour(v.startedAt)} a ${hour(v.endedAt)}` : ""}. El chat está cerrado.`;
  const tag = v.status === "LIVE" ? <span className={`${s.tag} ${s.tagLive}`}>En vivo</span> : <span className={s.tag}>{v.status === "SCHEDULED" ? "Programado" : "Terminado"}</span>;
  const shown = v.status === "ENDED" ? (catalog ?? []).filter((p) => featured.includes(p.id)) : catalog ?? [];
  return (
    <>
      <div className={s.col}>
        <section className={s.card} aria-labelledby="live-title">
          <div className={s.liveHead}>
            <div className={`${s.cardHead} ${s.grow}`} style={{ gap: 4 }}>
              {tag}
              <h2 id="live-title" className={s.liveTitle}>{v.title}</h2>
              <p className={s.help}>{meta}</p>
            </div>
            {v.status === "LIVE" && <button type="button" className={s.btnDanger} disabled={busy} onClick={end}>{IStop}Terminar vivo</button>}
          </div>
          {error && <p role="alert" className={s.alert}>{error}</p>}
          {v.status === "SCHEDULED" && (
            <>
              <p className={s.help}>Cuando empieces a transmitir en {provider}, toca «Iniciar vivo»: tu tienda lo muestra al instante.</p>
              <div className={s.row}>
                <button type="button" className={s.btnDanger} disabled={busy} onClick={() => void run(() => liveOps.start(v.id))}>{IPlay}Iniciar vivo</button>
                <button type="button" className={s.btn} disabled={busy} onClick={() => onEdit(v)}>Editar</button>
              </div>
            </>
          )}
          {v.status === "LIVE" && (
            <>
              <div className={s.preview}>
                {v.embedUrl ? <iframe src={v.embedUrl} title={`Vista previa: ${v.title}`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen /> : <>{IVideo}<a href={v.videoUrl} target="_blank" rel="noreferrer" style={{ color: "inherit" }}>Abrir el vivo en {provider}</a></>}
              </div>
              <Switch on={v.chatEnabled} text="Chat abierto" disabled={busy} onChange={() => void run(() => liveOps.update(v.id, { chatEnabled: !v.chatEnabled }))} />
            </>
          )}
          {v.status !== "ENDED" && (
            <>
              <div className={s.row}>
                <button type="button" className={s.btn} onClick={copy} aria-live="polite">{ILink}{copied ? "Enlace copiado" : "Copiar enlace"}</button>
                <a className={s.btn} href={`${publicUrl}/qr`} target="_blank" rel="noreferrer">{IQr}QR en pantalla</a>
              </div>
              <p className={s.help}>Abre el QR en otra pantalla o agrégalo en OBS o StreamYard: tus seguidores lo escanean y compran.</p>
            </>
          )}
          {v.status === "ENDED" && <p className={s.notice}>{IInfo}<span>Un vivo terminado ya no aparece en tu tienda. Para volver a transmitir, crea uno nuevo.</span></p>}
        </section>

        <section className={s.card} aria-labelledby="live-products">
          <div className={s.cardHead}>
            <h2 id="live-products" className={s.cardTitle}>Productos del vivo</h2>
            <p className={s.help}>{v.status === "ENDED" ? `${featured.length} ${featured.length === 1 ? "producto estuvo" : "productos estuvieron"} en este vivo.` : "Los encendidos aparecen bajo el video. El fijado sale primero, en grande."}</p>
          </div>
          {catalogError ? (
            <>
              <p role="alert" className={s.alert}>No se cargaron tus productos. {catalogError}</p>
              <div className={s.row}><button type="button" className={s.btn} onClick={() => { setCatalogError(null); setCatalogTry((n) => n + 1); }}>Reintentar</button></div>
            </>
          ) : !catalog ? <p className={s.help}>Cargando productos…</p>
            : catalog.length === 0 && v.status !== "ENDED" && <p className={s.help}>Tu tienda todavía no tiene productos. Agrégalos en Administración para mostrarlos aquí.</p>}
          {shown.length > 0 && (
            <ul className={s.products}>
              {shown.map((p) => {
                const on = featured.includes(p.id), pinned = v.pinnedProductId === p.id;
                return (
                  <li key={p.id} className={s.product}>
                    {p.imageUrl ? <img className={s.photo} src={p.imageUrl} alt="" /> : <span className={s.photo} />}
                    <div className={s.grow}>
                      <div className={s.productName}>{p.name}</div>
                      {p.price != null && <div className={s.meta}>{formatMoney(p.price)}</div>}
                    </div>
                    {v.status !== "ENDED" && (
                      <>
                        {on && (pinned
                          ? <button type="button" className={s.btn} aria-pressed="true" disabled={busy} onClick={() => void pin(null)} title="Quitar el fijado">{IPin}Fijado</button>
                          : <button type="button" className={s.btn} aria-pressed="false" disabled={busy} onClick={() => void pin(p.id)}>{IPin}Fijar</button>)}
                        <Switch on={on} label={`Mostrar ${p.name} en el vivo`} disabled={busy} onChange={() => void toggle(p.id)} />
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <div className={`${s.col} ${s.side}`}>
        <Holds session={v} ask={ask} />
        <Auctions session={v} ask={ask} />
        {v.status !== "SCHEDULED" && <Chat session={v} ask={ask} />}
      </div>
    </>
  );
}

/* ---------- V4: YouTube connection ---------- */

const IYoutube = <Icon d={<><path d="M2.5 17a24.1 24.1 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.6 49.6 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.1 24.1 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.6 49.6 0 0 1-16.2 0A2 2 0 0 1 2.5 17"/><path d="m10 15 5-3-5-3z"/></>} />;
const IShield = <Icon d={<><path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></>} />;
const IHourglass = <Icon d={<><path d="M5 22h14M5 2h14M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2"/></>} />;
const IUnlink = <Icon d={<><path d="m18.8 12.7 1.7-1.7a5 5 0 0 0-7.1-7.1l-1.7 1.7M5.2 11.3 3.5 13a5 5 0 0 0 7.1 7.1l1.7-1.7M8 2v3M2 8h3M16 22v-3M22 16h-3"/></>} />;
const IAlert = <Icon d={<><path d="m21.7 18-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3"/><path d="M12 9v4M12 17h.01"/></>} />;
const ISliders = <Icon d={<><path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/></>} />;
const ICheck = <Icon d={<path d="M20 6 9 17l-5-5"/>} />;

const YOUTUBE_RESULT: Record<string, string> = {
  connected: "Listo, tu canal de YouTube quedó conectado.",
  denied: "No se conectó: en Google hay que permitir que FastPay vea tu canal.",
  nochannel: "Esa cuenta de Google no tiene un canal de YouTube. Elige la cuenta del canal de tu tienda.",
  session: "No se pudo conectar YouTube. Ingresa a tu tienda en este mismo navegador y vuelve a conectar el canal.",
  error: "No se pudo conectar YouTube. Vuelve a intentarlo.",
};

function startedAt(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function YoutubeCard({ ask, onPasteLink, onOpenLive, revision }: { ask: Ask; onPasteLink: () => void; onOpenLive: (id: string) => void; revision: number }) {
  const [st, setSt] = useState<YoutubeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const r = new URLSearchParams(window.location.search).get("youtube");
    return r ? YOUTUBE_RESULT[r] ?? null : null;
  });
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => liveOps.youtube().then(setSt, (e: unknown) => setError(message(e))), []);
  useEffect(() => {
    // Google sends the browser back with ?youtube=…: show it once and clean the address.
    const u = new URL(window.location.href);
    if (u.searchParams.has("youtube")) {
      u.searchParams.delete("youtube");
      window.history.replaceState(null, "", u.toString());
    }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load, revision]);
  if (!st || !st.available) return null;
  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const { url } = await liveOps.youtubeConnect();
      window.location.assign(url);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };
  const disconnect = async () => {
    if (!(await ask({ title: "¿Desconectar YouTube?", body: "Tu tienda ya no mostrará tus vivos sola. Podrás pegar el enlace o conectar de nuevo.", ok: "Desconectar", cancel: "Cancelar" }))) return;
    setBusy(true);
    try {
      await liveOps.youtubeDisconnect();
      setNote(null);
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const c = st.connection;
  const feedback = (
    <>
      {note && <p role="status" className={c?.status === "CONNECTED" && note === YOUTUBE_RESULT.connected ? s.notice : s.alert}>{note}</p>}
      {error && <p role="alert" className={s.alert}>{error}</p>}
    </>
  );
  if (!c)
    return (
      <section className={`${s.card} ${s.ytCard}`} aria-labelledby="yt-title">
        <span className={s.tag}>{IYoutube}YouTube</span>
        <h2 id="yt-title" className={s.ytTitle}>Conecta tu canal de YouTube</h2>
        <p className={s.help}>Cuando transmitas en vivo desde YouTube, tu tienda muestra el vivo sola. Ya no tienes que pegar el enlace.</p>
        <p className={s.notice}>{IShield}<span>FastPay solo ve tu canal y tus vivos. No publica ni cambia nada.</span></p>
        {feedback}
        <div className={s.row}><button type="button" className={s.btnDanger} disabled={busy} onClick={() => void connect()}>{IYoutube}{busy ? "Abriendo Google…" : "Conectar YouTube"}</button></div>
      </section>
    );
  if (c.status === "NEEDS_RECONNECT")
    return (
      <section className={`${s.card} ${s.ytCard}`} aria-labelledby="yt-title">
        <span className={s.tag}>{IUnlink}Desconectado</span>
        <h2 id="yt-title" className={s.ytTitle}>Vuelve a conectar YouTube</h2>
        <p className={`${s.alert} ${s.ytAlert}`}>{IAlert}<span>Ya no podemos ver tu canal. Esto pasa si quitaste el permiso en Google o cambiaste de cuenta. Mientras tanto puedes pegar el enlace del vivo.</span></p>
        {feedback}
        <div className={s.ytStack}>
          <button type="button" className={s.btnDanger} disabled={busy} onClick={() => void connect()}>{IYoutube}{busy ? "Abriendo Google…" : "Conectar de nuevo"}</button>
          <button type="button" className={s.btn} onClick={onPasteLink}>{ILink}Pegar enlace</button>
        </div>
      </section>
    );
  const channel = (
    <div className={s.ytChannel}>
      {c.thumbnailUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- YouTube channel photo, already small
        <img src={c.thumbnailUrl} alt="" width={44} height={44} className={s.ytAvatar} referrerPolicy="no-referrer" />
      ) : (
        <span className={s.ytAvatar} aria-hidden="true">{c.channelTitle.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}</span>
      )}
      <span className={s.grow}>
        <strong className={s.ytChannelName}>{c.channelTitle}</strong>
        {c.channelHandle && <span className={s.help}>{c.channelHandle} en YouTube</span>}
      </span>
    </div>
  );
  if (c.live)
    return (
      <section className={`${s.card} ${s.ytCard}`} aria-labelledby="yt-title">
        <span className={`${s.tag} ${s.tagBad}`}>En vivo en YouTube</span>
        {c.live.videoId && (
          // eslint-disable-next-line @next/next/no-img-element -- YouTube live thumbnail
          <img src={`https://i.ytimg.com/vi/${c.live.videoId}/hqdefault_live.jpg`} alt="" className={s.ytThumb} />
        )}
        <h2 id="yt-title" className={s.ytTitle}>{c.live.title}</h2>
        <p className={s.help}>Empezó a las {startedAt(c.live.startedAt)} en tu canal. Ya se ve en tu tienda.</p>
        {feedback}
        <div className={s.row}><button type="button" className={s.btnDanger} onClick={() => onOpenLive(c.live!.sessionId)}>{ISliders}Abrir sala de control</button></div>
      </section>
    );
  return (
    <section className={`${s.card} ${s.ytCard}`} aria-labelledby="yt-title">
      <span className={`${s.tag} ${s.tagOk}`}>{ICheck}Conectado</span>
      <h2 id="yt-title" className={s.sr}>YouTube conectado</h2>
      {channel}
      {c.problem === "LIVE_NOT_ENABLED" ? (
        <p className={s.notice} role="status">{IHourglass}<span>Tu canal todavía no puede transmitir en vivo. Actívalo en YouTube Studio, en Crear, Transmitir en vivo; YouTube puede tardar hasta 24 horas. Después tu vivo aparecerá aquí solo.</span></p>
      ) : c.problem === "CHECK_FAILED" ? (
        <p className={s.notice} role="status">{IHourglass}<span>No pudimos revisar tu canal en YouTube. Lo intentamos de nuevo cada minuto; si sigue así, desconecta y vuelve a conectar.</span></p>
      ) : (
        <p className={s.notice}>{IHourglass}<span>Esperando tu vivo. Empieza a transmitir en YouTube y aparecerá aquí en menos de un minuto.</span></p>
      )}
      {feedback}
      <div className={s.row}><button type="button" className={s.btn} disabled={busy} onClick={() => void disconnect()}>{IUnlink}Desconectar</button></div>
    </section>
  );
}

/* ---------- Panel ---------- */

/** R5a: live selling from Ops (ADMIN and MANAGER). */
export default function OpsLivePanel({ tenantCode, branchCode }: { tenantCode: string; branchCode: string }) {
  const [sessions, setSessions] = useState<LiveSession[] | null>(null);
  const [followers, setFollowers] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState<{ editing: LiveSession | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState(0);
  const { ask, node: dialog } = useConfirm();
  useEffect(() => {
    let alive = true;
    liveOps.list().then(
      (r) => {
        if (!alive) return;
        setSessions(r.sessions);
        setFollowers(r.followers ?? null);
        setSelected((cur) => cur ?? (r.sessions.find((x) => x.status === "LIVE") ?? r.sessions.find((x) => x.status === "SCHEDULED") ?? r.sessions[0])?.id ?? null);
      },
      (e: unknown) => alive && setError(message(e)),
    );
    return () => {
      alive = false;
    };
  }, [revision]);
  const groups: [string, LiveSession[]][] = [
    ["Ahora", (sessions ?? []).filter((x) => x.status === "LIVE")],
    ["Programados", (sessions ?? []).filter((x) => x.status === "SCHEDULED")],
    ["Terminados", (sessions ?? []).filter((x) => x.status === "ENDED")],
  ];
  const done = (v: LiveSession) => { setForm(null); setSelected(v.id); setSaved((n) => n + 1); setRevision((r) => r + 1); };
  const formView = form && <div className={s.col}><SessionForm key={form.editing?.id ?? "new"} editing={form.editing} onDone={done} onCancel={() => setForm(null)} /></div>;
  return (
    <div>
      <div className={s.head}>
        <div>
          <h1 className={s.title}>En vivo</h1>
          <p className={s.subtitle}>Lo que tus clientes ven en la tienda mientras transmites.</p>
          {followers !== null && <p className={s.subtitle}>Cuando inicias tu primer vivo del día, les llega un aviso al celular a quienes te siguen.</p>}
        </div>
        {followers !== null && <span className={s.followers}>{IUsers}{followers === 1 ? "Te sigue 1 cliente" : `Te siguen ${followers} clientes`}</span>}
        {sessions && sessions.length > 0 && !form && <button type="button" className={s.btn} onClick={() => setForm({ editing: null })}>{IPlus}Nuevo vivo</button>}
      </div>
      {error && <p role="alert" className={s.alert}>{error}</p>}
      <YoutubeCard
        ask={ask}
        revision={revision}
        onPasteLink={() => setForm({ editing: null })}
        onOpenLive={(id) => { setForm(null); setSelected(id); setRevision((r) => r + 1); }}
      />
      {sessions && sessions.length === 0 ? (
        formView ?? (
          <section className={s.card} style={{ alignItems: "center", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
            {IVideo}
            <h2 className={s.cardTitle}>Todavía no hiciste vivos</h2>
            <p className={s.help}>Transmite desde YouTube, Facebook o TikTok y tus clientes compran mientras te ven.</p>
            <button type="button" className={s.btnPrimary} onClick={() => setForm({ editing: null })}>{IPlus}Nuevo vivo</button>
          </section>
        )
      ) : sessions ? (
        <div className={s.body}>
          <nav className={s.card} aria-labelledby="live-list-title">
            <h2 id="live-list-title" className={s.cardTitle}>Tus vivos</h2>
            {groups.map(([label, items]) => items.length > 0 && (
              <div key={label} className={s.col} style={{ gap: 8 }}>
                <h3 className={s.group}>{label}</h3>
                <ul className={s.list}>
                  {items.map((x) => (
                    <li key={x.id}>
                      <button type="button" className={s.item} aria-current={!form && selected === x.id} onClick={() => { setForm(null); setSelected(x.id); }}>
                        <span className={s.row} style={{ flexWrap: "nowrap" }}>
                          <span className={`${s.itemName} ${s.grow}`}>{x.title}</span>
                          {x.status === "LIVE" && <span className={`${s.tag} ${s.tagLive}`}>En vivo</span>}
                        </span>
                        <span className={s.meta}>{itemMeta(x)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          {formView ?? (selected && <SessionView key={`${selected}:${saved}`} id={selected} tenantCode={tenantCode} branchCode={branchCode} ask={ask} onChanged={() => setRevision((r) => r + 1)} onEdit={(v) => setForm({ editing: v })} />)}
        </div>
      ) : (
        <p className={s.help}>Cargando…</p>
      )}
      {dialog}
    </div>
  );
}
