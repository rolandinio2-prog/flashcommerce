"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { FlashApiError } from "../../../lib/flash-api";
import { type LiveChatMessage, type LiveProduct, type PublicLive, liveDate, liveDay, livePublic } from "../../../lib/live-api";
import { formatMoney } from "../../../lib/money";
import { Icon } from "./fp-icons";
import LiveSignIn from "./live-sign-in";
import LiveAuctionBox, { type AuctionView, BidList } from "./live-auction";
import LiveHoldBox from "./live-hold";
import { RemindButton } from "./live-follow";
import { canNotify } from "../../../lib/customer-push";
import { useLiveChanges } from "../../../lib/live-realtime";
import styles from "./live.module.css";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]!.toUpperCase()).join("");

/** Design v3 "Product Card Live" (AeA89): photo, name, price and "+" that opens the store at the product. */
function ProductCard({ p, href, pinned }: { p: LiveProduct; href: string; /** «En pantalla ahora» while live, «Ahora en el vivo» no longer applies before or after. */ pinned?: string }) {
  // Opens the store at this product (?producto=) and keeps the live tag (?live=).
  const productHref = `${href}${href.includes("?") ? "&" : "?"}producto=${encodeURIComponent(p.id)}`;
  return (
    <a href={p.available ? productHref : href} target="_blank" rel="noreferrer" className={styles.product}
      aria-label={`${p.name}${p.price != null ? `, ${formatMoney(p.price, p.currency)}` : ""}${p.available ? ", comprar" : ", no disponible"}`}>
      <span className={styles.productPhoto}>
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
          <img src={p.imageUrl} alt="" />
        ) : <span>Sin foto</span>}
      </span>
      <span className={styles.productText}>
        {pinned && <small>{pinned}</small>}
        <strong>{p.name}</strong>
        <b>{p.available ? (p.price != null ? formatMoney(p.price, p.currency) : "") : "No disponible"}</b>
      </span>
      {p.available && <span className={styles.productAdd} aria-hidden="true"><Icon name="plus" /></span>}
    </a>
  );
}

/** Live chat: messages over the video (read again when the live says the chat changed) and the input bar. */
function useLiveChat(tenant: string, sessionId: string | null) {
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const last = useRef("0");
  // Total received, not capped like the list: the «mensajes nuevos» counter needs it.
  const [received, setReceived] = useState(0);
  const poll = useCallback(async () => {
    if (!sessionId) return;
    try {
      const r = await livePublic.messages(sessionId, last.current);
      // Two reads can overlap (the first one and the one on connecting): keep only what is not on screen yet.
      const fresh = r.messages.filter((m) => BigInt(m.id) > BigInt(last.current));
      if (fresh.length) {
        last.current = fresh.at(-1)!.id;
        setMessages((m) => [...m, ...fresh].slice(-200));
        setReceived((n) => n + fresh.length);
      }
    } catch {
      // Keep the chat as it is; the next signal or safety refresh retries.
    }
  }, [sessionId]);
  useEffect(() => {
    void poll();
  }, [poll]);
  useLiveChanges(sessionId, "chat", () => void poll());
  async function send(text: string) {
    setNotice(null);
    try {
      await livePublic.send(tenant, sessionId!, text);
      await poll();
      return true;
    } catch (err) {
      if (err instanceof FlashApiError && err.status === 401) setNeedLogin(true);
      else setNotice(err instanceof Error ? err.message : "No se pudo enviar.");
      return false;
    }
  }
  return { messages, received, notice, needLogin, signedIn: () => setNeedLogin(false), send };
}

/** L2: heartbeat while the live page is open and visible; returns how many are watching. */
function useWatching(sessionId: string | null, initial = 0) {
  const [count, setCount] = useState(initial);
  useEffect(() => {
    if (!sessionId) return;
    let viewer = sessionStorage.getItem("fp-live-viewer");
    if (!viewer) {
      viewer = crypto.randomUUID();
      sessionStorage.setItem("fp-live-viewer", viewer);
    }
    let alive = true;
    const beat = () => {
      if (document.visibilityState !== "visible") return;
      livePublic.watch(sessionId, viewer!).then((r) => alive && setCount(r.viewers), () => undefined);
    };
    beat();
    const t = setInterval(beat, 20_000);
    document.addEventListener("visibilitychange", beat);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", beat);
    };
  }, [sessionId]);
  return count;
}

const people = (n: number) => (n === 1 ? "1 persona mirando" : `${n} personas mirando`);
const garments = (n: number) => (n === 1 ? "1 producto" : `${n} productos`);
const newMessages = (n: number) => (n === 1 ? "1 mensaje nuevo" : `${n} mensajes nuevos`);

function daysLeft(iso: string) {
  const d = Math.round((new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  return d > 1 ? `Faltan ${d} días.` : d === 1 ? "Es mañana." : d === 0 ? "Es hoy." : "Empieza en cualquier momento.";
}
const longDay = (iso: string) => new Date(iso).toLocaleDateString("es-BO", { weekday: "long", day: "numeric", month: "long" }).replace(",", "");

const NO_AUCTION: AuctionView = { first: false, bids: [], leading: false };

/** T6 (H545Uz, yYaJN, tQYyZ, oSzo5): the video, one card at a time, the chat, and the products behind a button on a phone. */
export default function LiveClient({ tenant, branch }: { tenant: string; branch: string }) {
  const [data, setData] = useState<PublicLive | null | undefined>(undefined);
  const [text, setText] = useState("");
  const box = useRef<HTMLUListElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const [auction, setAuction] = useState<AuctionView>(NO_AUCTION);
  const load = useCallback(() => {
    livePublic.current(tenant, branch).then(setData, () => setData(null));
  }, [tenant, branch]);
  const s = data?.session ?? null;
  const hasSession = Boolean(s);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    // Without a live there is nothing to listen to: look for a new one now and then.
    if (hasSession) return;
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load, hasSession]);
  // L4: status, pinned product and featured list arrive as soon as they change.
  useLiveChanges(s?.id ?? null, "session", load, { fallbackMs: 10_000 });
  const chat = useLiveChat(tenant, s?.status === "LIVE" ? s.id : null);
  const viewers = useWatching(s?.status === "LIVE" ? s.id : null, s?.viewers ?? 0);
  // L4 (CsRKV): stay at the newest message unless the customer scrolled up to read; then count the new ones.
  const [unread, setUnread] = useState(0);
  const atEnd = useRef(true);
  const seen = useRef(0);
  useEffect(() => {
    const added = chat.received - seen.current;
    seen.current = chat.received;
    if (added <= 0) return;
    if (atEnd.current) box.current?.scrollTo({ top: box.current.scrollHeight });
    else setUnread((n) => n + added);
  }, [chat.received]);
  function onChatScroll() {
    const el = box.current;
    if (!el) return;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    if (atEnd.current) setUnread(0);
  }
  function toEnd() {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    atEnd.current = true;
    setUnread(0);
  }
  const menuHref = `/menu/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`;
  // R4e: a purchase started here is counted as a live sale.
  const buyHref = s?.status === "LIVE" ? `${menuHref}?live=${encodeURIComponent(s.id)}` : menuHref;

  if (data === undefined) return <main className={styles.plain}><p role="status">Cargando…</p></main>;
  if (data === null) return <main className={styles.plain}><p>Este negocio no tiene vivos disponibles.</p><a className={styles.plainButton} href="/tiendas">Ver tiendas</a></main>;

  const pinned = s?.pinnedProductId ? data.products.find((p) => p.id === s.pinnedProductId) : undefined;
  // While its card is on screen the garment is not repeated in the row; the sheet always has them all.
  const inCard = s?.status === "LIVE" && !auction.first ? pinned?.id : undefined;
  const all = pinned ? [pinned, ...data.products.filter((p) => p.id !== pinned.id)] : data.products;
  const row = all.filter((p) => p.id !== inCard);
  const live = s?.status === "LIVE";
  const scheduled = s?.status === "SCHEDULED";
  const ended = s?.status === "ENDED";
  const next = data.upcoming?.[0];
  const chatOpen = live && Boolean(s?.chatEnabled);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await chat.send(text)) setText("");
  }

  return (
    <main className={`${styles.screen} ${live ? styles.screenLive : ""}`}>
      <div className={styles.video}>
        {live && s?.embedUrl ? (
          <iframe src={s.embedUrl} title={s.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        ) : (
          <div className={styles.videoEmpty} style={!live && s?.thumbnailUrl ? { backgroundImage: `url(${s.thumbnailUrl})` } : undefined}>
            {live && s ? <>
              <p>El vivo es en TikTok</p>
              <a href={s.externalUrl} target="_blank" rel="noreferrer">Ver en TikTok</a>
            </> : !s && <p>No hay ningún vivo en este momento</p>}
          </div>
        )}
      </div>

      <header className={styles.top}>
        <a className={styles.round} href={menuHref} aria-label={`Volver a ${data.tenant.name}`}><Icon name="back" size={22} /></a>
        <div className={styles.store}>
          {data.tenant.logoUrl
            // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
            ? <img src={data.tenant.logoUrl} alt="" />
            : <span aria-hidden="true">{initials(data.tenant.name)}</span>}
          <div>
            <h1>{data.tenant.name}</h1>
            <p className={live && viewers > 0 ? styles.liveName : undefined}>{s ? s.title : data.branch.name}</p>
            {live && viewers > 0 && <p className={styles.viewers}><Icon name="eye" size={16} />{people(viewers)}</p>}
          </div>
        </div>
        {live ? <span className={styles.tag}>En vivo</span> : s && <span className={styles.tagLight}>{scheduled ? "Programado" : "Terminado"}</span>}
        {live && <a className={styles.topStore} href={buyHref} target="_blank" rel="noreferrer"><Icon name="store" size={18} />Ver la tienda</a>}
      </header>

      <div className={styles.bottom}>
        <div className={styles.side}>
        {scheduled && s && (
          <section className={styles.card} aria-labelledby="live-next-title">
            <p className={styles.overline}>Próximo vivo</p>
            <h2 id="live-next-title" className={styles.cardTitle}>{s.title}</h2>
            {s.scheduledFor ? <>
              <p className={styles.when}><Icon name="calendar" size={18} />{liveDay(s.scheduledFor)}</p>
              <p className={styles.cardHelp}>{daysLeft(s.scheduledFor)} Vuelve a esta página a esa hora: el video aparece aquí solo.</p>
            </> : <p className={styles.cardHelp}>Vuelve pronto: el video aparece aquí solo cuando empiece.</p>}
            <RemindButton tenant={tenant} sessionId={s.id} className={styles.cardButton} />
            <a className={canNotify() ? styles.cardButtonLine : styles.cardButton} href={menuHref}>Ver la tienda</a>
          </section>
        )}
        {ended && s && (
          <section className={styles.card} aria-labelledby="live-ended-title">
            <h2 id="live-ended-title" className={styles.cardTitle}>El vivo terminó</h2>
            <p className={styles.cardHelp}>{s.endedAt ?? s.startedAt ? `${s.title} fue el ${longDay((s.endedAt ?? s.startedAt)!)}. ` : ""}Los productos siguen en la tienda.</p>
            {next && <div className={styles.nextBox}><Icon name="calendar" size={18} /><div><small>Próximo vivo</small><b>{liveDay(next.scheduledFor)}</b></div></div>}
            <a className={styles.cardButton} href={menuHref}>Ver la tienda</a>
          </section>
        )}
        {live && (
          <section className={styles.chatBox} aria-label="Chat">
            {auction.bids.length > 0 && <div className={styles.historyWide}><h2 className={styles.chatTitle}>Últimas pujas</h2><BidList bids={auction.bids} leading={auction.leading} /></div>}
            <h2 className={styles.chatTitle}>Chat</h2>
            <ul ref={box} className={styles.chat} aria-live="polite" aria-label="Chat del vivo" onScroll={onChatScroll}>
              {chat.messages.slice(-30).map((m) => <li key={m.id}><b>{m.author}</b> {m.body}</li>)}
            </ul>
            {unread > 0 && (
              <button type="button" className={styles.newMessages} onClick={toEnd} aria-label={`Ver ${newMessages(unread)}`}>
                <Icon name="arrowDown" size={18} />{newMessages(unread)}
              </button>
            )}
          </section>
        )}
        {!s && (data.upcoming?.length ?? 0) > 0 && (
          <section className={styles.card} aria-labelledby="upcoming-title">
            <h2 id="upcoming-title">Próximos vivos</h2>
            <ul className={styles.upcoming}>
              {data.upcoming!.map((u) => <li key={u.id}><b>{liveDate(u.scheduledFor)}</b><span>{u.title}</span></li>)}
            </ul>
          </section>
        )}
        {live && s && (
          <div className={styles.offers}>
            <LiveAuctionBox tenant={tenant} sessionId={s.id} menuHref={menuHref} store={data.tenant.name} brandColor={data.tenant.brandColor} onView={setAuction} />
            <LiveHoldBox sessionId={s.id} pinned={pinned} tenant={tenant} branch={branch} store={data.tenant.name} auctionFirst={auction.first} />
          </div>
        )}
        {live && s && <div className={styles.inputBar}>
          <div className={styles.inputRow}>
            {!chatOpen ? <p>El chat está cerrado.</p> : chat.needLogin ? (
              <LiveSignIn action="comentar" menuHref={menuHref} onDone={chat.signedIn} />
            ) : (
              <form onSubmit={submit}>
                <input data-after-sign-in="comentar" aria-label="Escribe una pregunta" autoComplete="off" maxLength={280} required value={text} onChange={(e) => setText(e.target.value)} placeholder="Pregunta algo" />
                <button type="submit" aria-label="Enviar"><Icon name="send" size={20} /></button>
              </form>
            )}
            {all.length > 0
              ? <button type="button" className={styles.bagButton} onClick={() => sheet.current?.showModal()}><Icon name="bag" size={20} />{garments(all.length)}</button>
              : <a className={styles.bagButton} href={buyHref} target="_blank" rel="noreferrer"><Icon name="store" size={20} />Ver la tienda</a>}
          </div>
          {chat.notice && <p role="alert" className={styles.alert}>{chat.notice}</p>}
        </div>}
        </div>
        {row.length > 0 ? (
          <section className={styles.productsBlock} aria-label={scheduled ? "Lo que vas a ver" : "Productos del vivo"}>
            <div className={styles.productsHead}>
              <h2>{scheduled ? "Lo que vas a ver" : ended ? "Se mostraron en el vivo" : "Productos del vivo"}</h2>
              {live && all.length > 1 && <button type="button" onClick={() => sheet.current?.showModal()}>Ver los {garments(all.length)}</button>}
            </div>
            <div className={styles.products} role="list">
              {(live ? row.slice(0, 3) : row).map((p) => <div role="listitem" key={p.id}><ProductCard p={p} href={buyHref} pinned={live && p.id === pinned?.id ? "En pantalla ahora" : undefined} /></div>)}
              {!live && <div role="listitem"><a className={styles.storeLink} href={buyHref} target="_blank" rel="noreferrer">Ver toda la tienda</a></div>}
            </div>
          </section>
        ) : !live && !scheduled && !ended && (
          <a className={styles.storeButton} href={buyHref} target="_blank" rel="noreferrer">Ver la tienda y comprar</a>
        )}
      </div>

      {live && (
        <dialog ref={sheet} className={styles.bagSheet} aria-labelledby="bag-title" onClick={(e) => { if (e.target === sheet.current) sheet.current?.close(); }}>
          <div className={styles.bagHead}>
            <h2 id="bag-title">Productos del vivo</h2>
            <button type="button" className={styles.holdClose} aria-label="Cerrar" onClick={() => sheet.current?.close()}><Icon name="close" size={20} /></button>
          </div>
          <ul className={styles.bagList}>
            {all.map((p) => <li key={p.id}><ProductCard p={p} href={buyHref} pinned={p.id === pinned?.id ? "En pantalla ahora" : undefined} /></li>)}
          </ul>
          <a className={styles.cardButtonLine} href={buyHref} target="_blank" rel="noreferrer">Ver toda la tienda</a>
        </dialog>
      )}
    </main>
  );
}
