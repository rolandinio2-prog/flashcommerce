"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { FlashApiError } from "../../../lib/flash-api";
import { type LiveChatMessage, type LiveProduct, type PublicLive, liveDate, livePublic } from "../../../lib/live-api";
import LiveAuctionBox from "./live-auction";

const bs = (n: number | null) => (n == null ? "" : `Bs ${n.toFixed(2)}`);

function ProductCard({ p, href, big = false }: { p: LiveProduct; href: string; big?: boolean }) {
  // Opens the store at this product (?producto=) and keeps the live tag (?live=).
  const productHref = `${href}${href.includes("?") ? "&" : "?"}producto=${encodeURIComponent(p.id)}`;
  return (
    <a href={p.available ? productHref : href} target="_blank" rel="noreferrer" className={`flex gap-3 rounded-2xl border bg-white p-3 ${big ? "border-red-500 shadow-md" : "border-zinc-200"}`}>
      <div className={`${big ? "h-24 w-24" : "h-16 w-16"} flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white`}>
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
          <img src={p.imageUrl} alt={p.name} className="h-full w-full object-contain" />
        ) : (
          <span className="text-xs text-zinc-400">Sin foto</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {big && <p className="text-xs font-bold uppercase tracking-wide text-red-600">Ahora en el vivo</p>}
        <p className="truncate font-bold">{p.name}</p>
        <p className="text-sm font-black text-red-600">{bs(p.price)}</p>
        {big && p.available ? (
          <span className="mt-2 inline-block rounded-xl bg-red-600 px-4 py-2 text-sm font-black text-white">Cómpralo ya →</span>
        ) : (
          <p className="mt-1 text-xs font-bold">{p.available ? "Comprar →" : "No disponible"}</p>
        )}
      </div>
    </a>
  );
}

function Chat({ sessionId, open, menuHref }: { sessionId: string; open: boolean; menuHref: string }) {
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const last = useRef("0");
  const box = useRef<HTMLUListElement>(null);
  const poll = useCallback(async () => {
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
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [messages.length]);
  async function send(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      await livePublic.send(sessionId, text);
      setText("");
      await poll();
    } catch (err) {
      if (err instanceof FlashApiError && err.status === 401) setNeedLogin(true);
      else setNotice(err instanceof Error ? err.message : "No se pudo enviar.");
    }
  }
  return (
    <section className="flex h-full flex-col rounded-2xl border border-zinc-200 bg-white">
      <h2 className="border-b border-zinc-100 px-4 py-2 font-black">Chat</h2>
      <ul ref={box} className="min-h-40 flex-1 space-y-1 overflow-y-auto px-4 py-2 text-sm" aria-live="polite">
        {messages.length === 0 && <li className="text-zinc-400">Sé el primero en comentar.</li>}
        {messages.map((m) => (
          <li key={m.id}><b>{m.author}:</b> {m.body}</li>
        ))}
      </ul>
      {open ? (
        needLogin ? (
          <p className="border-t border-zinc-100 px-4 py-3 text-sm">
            Para comentar, ingresa con tu teléfono en <a className="font-bold underline" href={menuHref}>«Mis pedidos»</a> de la tienda y vuelve aquí.
          </p>
        ) : (
          <form onSubmit={send} className="flex gap-2 border-t border-zinc-100 p-2">
            <input className="min-w-0 flex-1 rounded-xl border border-zinc-300 px-3 py-2 text-sm" aria-label="Escribe un comentario" maxLength={280} required value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe un comentario…" />
            <button type="submit" className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white">Enviar</button>
          </form>
        )
      ) : (
        <p className="border-t border-zinc-100 px-4 py-3 text-sm text-zinc-500">El chat está cerrado.</p>
      )}
      {notice && <p role="alert" className="px-4 pb-2 text-xs text-red-700">{notice}</p>}
    </section>
  );
}

/** R5a: public live selling page — video, pinned and featured products, and chat. */
export default function LiveClient({ tenant, branch }: { tenant: string; branch: string }) {
  const [data, setData] = useState<PublicLive | null | undefined>(undefined);
  const load = useCallback(() => {
    livePublic.current(tenant, branch).then(setData, () => setData(null));
  }, [tenant, branch]);
  useEffect(() => {
    load();
    // Status, pinned product and featured list change during the live.
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]);
  const menuHref = `/menu/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`;
  // R4e: a purchase started here is counted as a live sale.
  const buyHref = data?.session?.status === "LIVE" ? `${menuHref}?live=${encodeURIComponent(data.session.id)}` : menuHref;

  if (data === undefined) return <main className="p-10 text-center text-zinc-500">Cargando…</main>;
  if (data === null) return <main className="p-10 text-center">Este negocio no tiene vivos disponibles.</main>;
  const s = data.session;
  const pinned = s?.pinnedProductId ? data.products.find((p) => p.id === s.pinnedProductId) : undefined;
  return (
    <main className="mx-auto max-w-6xl space-y-4 px-4 py-6">
      <header className="flex items-center gap-3">
        {data.tenant.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
          <img src={data.tenant.logoUrl} alt={data.tenant.name} className="h-12 w-auto" />
        )}
        <div>
          <p className="text-sm text-zinc-500">{data.tenant.name} · {data.branch.name}</p>
          <h1 className="text-2xl font-black">{s ? s.title : "Sin vivo por ahora"}</h1>
        </div>
        {s?.status === "LIVE" && <span className="ml-auto rounded-full bg-red-600 px-3 py-1 text-xs font-black text-white">● EN VIVO</span>}
      </header>

      {(data.upcoming?.length ?? 0) > 0 && (
        <section className="rounded-2xl border border-zinc-200 bg-white p-4">
          <h2 className="mb-2 font-black">Próximos vivos</h2>
          <ul className="space-y-1 text-sm">
            {data.upcoming!.map((u) => (
              <li key={u.id} className="flex gap-3"><b className="w-44 shrink-0 capitalize">{liveDate(u.scheduledFor)}</b><span>{u.title}</span></li>
            ))}
          </ul>
        </section>
      )}

      {!s ? (
        <p className="rounded-2xl border border-zinc-200 bg-white p-6">
          No hay ningún vivo en este momento. <a className="font-bold underline" href={menuHref}>Ver la tienda</a>
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl bg-black">
              {s.status === "LIVE" && s.embedUrl ? (
                <iframe
                  src={s.embedUrl}
                  title={s.title}
                  className="aspect-video w-full"
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              ) : (
                <div className="flex aspect-video flex-col items-center justify-center gap-3 p-6 text-center text-white">
                  {s.status === "LIVE" ? (
                    <>
                      <p className="text-lg font-bold">El vivo es en TikTok</p>
                      <a className="rounded-xl bg-white px-5 py-3 font-bold text-black" href={s.externalUrl} target="_blank" rel="noreferrer">Ver en TikTok</a>
                    </>
                  ) : (
                    <p className="text-lg font-bold">
                      {s.scheduledFor ? `Empieza el ${new Date(s.scheduledFor).toLocaleString("es-BO", { dateStyle: "medium", timeStyle: "short" })}` : "El vivo empezará pronto"}
                    </p>
                  )}
                </div>
              )}
            </div>
            {s.status === "LIVE" && <LiveAuctionBox sessionId={s.id} menuHref={menuHref} />}
            {pinned && <ProductCard p={pinned} href={buyHref} big />}
            {data.products.length > 0 && (
              <section>
                <h2 className="mb-2 font-black">Productos del vivo</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.products.filter((p) => p.id !== pinned?.id).map((p) => <ProductCard key={p.id} p={p} href={buyHref} />)}
                </div>
              </section>
            )}
            {/* The whole store, so a live without featured products still sells (and counts as a live sale). */}
            <a
              href={buyHref}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-2xl border border-zinc-200 bg-white p-4 font-bold"
            >
              <span>{data.products.length > 0 ? "Ver toda la tienda" : "Ver la tienda y comprar"}</span>
              <span aria-hidden="true">→</span>
            </a>
          </div>
          <div className="lg:h-[36rem]">
            <Chat sessionId={s.id} open={s.status === "LIVE" && s.chatEnabled} menuHref={menuHref} />
          </div>
        </div>
      )}
    </main>
  );
}
