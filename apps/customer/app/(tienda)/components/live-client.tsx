"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { FlashApiError } from "../../../lib/flash-api";
import { type LiveChatMessage, type LiveProduct, type PublicLive, liveDate, livePublic } from "../../../lib/live-api";
import { formatMoney } from "../../../lib/money";
import { Icon } from "./fp-icons";
import LiveAuctionBox from "./live-auction";
import styles from "./live.module.css";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]!.toUpperCase()).join("");

/** Design v3 "Product Card Live" (AeA89): photo, name, price and "+" that opens the store at the product. */
function ProductCard({ p, href, pinned = false }: { p: LiveProduct; href: string; pinned?: boolean }) {
  // Opens the store at this product (?producto=) and keeps the live tag (?live=).
  const productHref = `${href}${href.includes("?") ? "&" : "?"}producto=${encodeURIComponent(p.id)}`;
  return (
    <a href={p.available ? productHref : href} target="_blank" rel="noreferrer" className={`${styles.product} ${pinned ? styles.productPinned : ""}`}
      aria-label={`${p.name}${p.price != null ? `, ${formatMoney(p.price, p.currency)}` : ""}${p.available ? ", comprar" : ", no disponible"}`}>
      <span className={styles.productPhoto}>
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
          <img src={p.imageUrl} alt="" />
        ) : <span>Sin foto</span>}
      </span>
      <span className={styles.productText}>
        {pinned && <small>Ahora en el vivo</small>}
        <strong>{p.name}</strong>
        <b>{p.available ? (p.price != null ? formatMoney(p.price, p.currency) : "") : "No disponible"}</b>
      </span>
      {p.available && <span className={styles.productAdd} aria-hidden="true"><Icon name="plus" /></span>}
    </a>
  );
}

/** Live chat: polled messages over the video and the input bar at the bottom. */
function useLiveChat(sessionId: string | null) {
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const last = useRef("0");
  const poll = useCallback(async () => {
    if (!sessionId) return;
    try {
      const r = await livePublic.messages(sessionId, last.current);
      if (r.messages.length) {
        last.current = r.messages.at(-1)!.id;
        setMessages((m) => [...m, ...r.messages].slice(-200));
      }
    } catch {
      // Keep the chat as it is; the next poll retries.
    }
  }, [sessionId]);
  useEffect(() => {
    void poll();
    const t = setInterval(() => void poll(), 3000);
    return () => clearInterval(t);
  }, [poll]);
  async function send(text: string) {
    setNotice(null);
    try {
      await livePublic.send(sessionId!, text);
      await poll();
      return true;
    } catch (err) {
      if (err instanceof FlashApiError && err.status === 401) setNeedLogin(true);
      else setNotice(err instanceof Error ? err.message : "No se pudo enviar.");
      return false;
    }
  }
  return { messages, notice, needLogin, send };
}

/** R5a + design v3 En vivo (AeA89): full-screen video with chat, auction and products on top. */
export default function LiveClient({ tenant, branch }: { tenant: string; branch: string }) {
  const [data, setData] = useState<PublicLive | null | undefined>(undefined);
  const [text, setText] = useState("");
  const box = useRef<HTMLUListElement>(null);
  const load = useCallback(() => {
    livePublic.current(tenant, branch).then(setData, () => setData(null));
  }, [tenant, branch]);
  useEffect(() => {
    load();
    // Status, pinned product and featured list change during the live.
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]);
  const s = data?.session ?? null;
  const chat = useLiveChat(s?.id ?? null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [chat.messages.length]);
  const menuHref = `/menu/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`;
  // R4e: a purchase started here is counted as a live sale.
  const buyHref = s?.status === "LIVE" ? `${menuHref}?live=${encodeURIComponent(s.id)}` : menuHref;

  if (data === undefined) return <main className={styles.plain}><p role="status">Cargando…</p></main>;
  if (data === null) return <main className={styles.plain}><p>Este negocio no tiene vivos disponibles.</p><a className={styles.plainButton} href="/tiendas">Ver tiendas</a></main>;

  const pinned = s?.pinnedProductId ? data.products.find((p) => p.id === s.pinnedProductId) : undefined;
  const others = data.products.filter((p) => p.id !== pinned?.id);
  const live = s?.status === "LIVE";
  const chatOpen = live && Boolean(s?.chatEnabled);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await chat.send(text)) setText("");
  }

  return (
    <main className={styles.screen}>
      <div className={styles.video}>
        {live && s?.embedUrl ? (
          <iframe src={s.embedUrl} title={s.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        ) : (
          <div className={styles.videoEmpty}>
            {live && s ? <>
              <p>El vivo es en TikTok</p>
              <a href={s.externalUrl} target="_blank" rel="noreferrer">Ver en TikTok</a>
            </> : <p>{s?.scheduledFor ? `Empieza el ${new Date(s.scheduledFor).toLocaleString("es-BO", { dateStyle: "medium", timeStyle: "short" })}` : s ? "El vivo empezará pronto" : "No hay ningún vivo en este momento"}</p>}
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
            <p>{s ? s.title : data.branch.name}</p>
          </div>
        </div>
        {live && <span className={styles.tag}>En vivo</span>}
      </header>

      <div className={styles.bottom}>
        {s && chat.messages.length > 0 && (
          <ul ref={box} className={styles.chat} aria-live="polite" aria-label="Chat del vivo">
            {chat.messages.slice(-30).map((m) => <li key={m.id}><b>{m.author}</b> {m.body}</li>)}
          </ul>
        )}
        {!s && (data.upcoming?.length ?? 0) > 0 && (
          <section className={styles.card} aria-labelledby="upcoming-title">
            <h2 id="upcoming-title">Próximos vivos</h2>
            <ul className={styles.upcoming}>
              {data.upcoming!.map((u) => <li key={u.id}><b>{liveDate(u.scheduledFor)}</b><span>{u.title}</span></li>)}
            </ul>
          </section>
        )}
        {live && s && <LiveAuctionBox sessionId={s.id} menuHref={menuHref} />}
        {(pinned || others.length > 0) ? (
          <div className={styles.products} role="list" aria-label="Productos del vivo">
            {pinned && <div role="listitem"><ProductCard p={pinned} href={buyHref} pinned /></div>}
            {others.map((p) => <div role="listitem" key={p.id}><ProductCard p={p} href={buyHref} /></div>)}
            <div role="listitem"><a className={styles.storeLink} href={buyHref} target="_blank" rel="noreferrer">Ver toda la tienda</a></div>
          </div>
        ) : (
          <a className={styles.storeButton} href={buyHref} target="_blank" rel="noreferrer">Ver la tienda y comprar</a>
        )}
      </div>

      {s && <div className={styles.inputBar}>
        {chatOpen ? (
          chat.needLogin ? (
            <p>Para comentar, ingresa con tu celular en <a href={menuHref}>Mis pedidos</a> de la tienda y vuelve aquí.</p>
          ) : (
            <form onSubmit={submit}>
              <input aria-label="Escribe una pregunta" autoComplete="off" maxLength={280} required value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe una pregunta" />
              <button type="submit" aria-label="Enviar"><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" /></svg></button>
            </form>
          )
        ) : <p>{live ? "El chat está cerrado." : "El chat se abre cuando empiece el vivo."}</p>}
        {chat.notice && <p role="alert" className={styles.alert}>{chat.notice}</p>}
      </div>}
    </main>
  );
}
