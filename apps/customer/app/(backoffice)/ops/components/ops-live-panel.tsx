"use client";

import { type FormEvent, useEffect, useState } from "react";

import { type LiveAuction, type LiveChatMessage, type LiveSession, liveOps } from "../../../../lib/live-api";

const input = "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm";
const primary = "rounded-xl bg-zinc-950 px-4 py-2 text-sm font-bold text-white disabled:opacity-40";
const secondary = "rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm font-bold disabled:opacity-40";
const card = "rounded-2xl border border-zinc-200 bg-white p-5";
const message = (e: unknown) => (e instanceof Error ? e.message : "Ocurrió un error.");
const STATUS: Record<LiveSession["status"], string> = { SCHEDULED: "Programado", LIVE: "En vivo", ENDED: "Terminado" };
const PROVIDER: Record<LiveSession["videoProvider"], string> = { YOUTUBE: "YouTube", FACEBOOK: "Facebook", TIKTOK: "TikTok" };

type CatalogItem = { id: string; name: string; price: number | null };

/** Root products of the branch catalog (public catalog endpoint, same data the store shows). */
async function loadCatalog(tenant: string, branch: string): Promise<CatalogItem[]> {
  const res = await fetch(`/api/v1/catalog?tenant=${encodeURIComponent(tenant)}&branch=${encodeURIComponent(branch)}`, { cache: "no-store" });
  if (!res.ok) return [];
  const data = (await res.json()) as { categories?: { products?: { id: string; name: string; price?: number | string | null; presentationParentId?: string | null }[] }[] };
  const out: CatalogItem[] = [];
  for (const c of data.categories ?? [])
    for (const p of c.products ?? [])
      if (!p.presentationParentId) out.push({ id: p.id, name: p.name, price: p.price == null ? null : Number(p.price) });
  return out;
}

function NewSession({ onCreated }: { onCreated: (s: LiveSession) => void }) {
  const [title, setTitle] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onCreated(await liveOps.create({ title, videoUrl }));
      setTitle("");
      setVideoUrl("");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className={`${card} space-y-3`}>
      <h2 className="text-lg font-black">Nuevo vivo</h2>
      <label className="block text-sm font-bold">Título<input className={input} required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej.: Nueva colección de verano" /></label>
      <label className="block text-sm font-bold">Link del vivo<input className={input} required maxLength={500} value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://www.youtube.com/live/… · facebook.com/… · tiktok.com/@…" /></label>
      <p className="text-xs text-zinc-500">Transmite desde YouTube, Facebook o TikTok y pega aquí el link. TikTok no permite mostrar el video dentro de la tienda: tus clientes verán un botón para abrirlo.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="submit" className={primary} disabled={busy}>Crear vivo</button>
    </form>
  );
}

function Chat({ session }: { session: LiveSession }) {
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () =>
      liveOps.chat(session.id, "0").then(
        (r) => alive && setMessages(r.messages),
        (e: unknown) => alive && setError(message(e)),
      );
    void load();
    const t = session.status === "LIVE" ? setInterval(() => void load(), 4000) : undefined;
    return () => {
      alive = false;
      if (t) clearInterval(t);
    };
  }, [session.id, session.status, tick]);
  const act = (fn: () => Promise<unknown>) => void fn().then(() => setTick((n) => n + 1), (e: unknown) => setError(message(e)));
  return (
    <div className="space-y-2">
      <h3 className="font-black">Chat {session.status === "LIVE" ? "(se actualiza solo)" : ""}</h3>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {messages.length === 0 ? (
        <p className="text-sm text-zinc-500">Sin comentarios todavía.</p>
      ) : (
        <ul className="max-h-80 space-y-1 overflow-y-auto rounded-xl border border-zinc-200 p-2 text-sm">
          {messages.map((m) => (
            <li key={m.id} className={`flex items-start justify-between gap-2 rounded-lg px-2 py-1 ${m.hidden ? "text-zinc-400 line-through" : ""}`}>
              <span><b>{m.author}:</b> {m.body}</span>
              <span className="flex shrink-0 gap-1">
                {!m.hidden && <button type="button" className={secondary} onClick={() => act(() => liveOps.hide(session.id, m.id))}>Ocultar</button>}
                {m.customerId && !m.blocked && (
                  <button type="button" className={secondary} onClick={() => { if (window.confirm(`¿Bloquear a ${m.author} en tus vivos? Se ocultan sus mensajes.`)) act(() => liveOps.block(session.id, m.customerId!)); }}>Bloquear</button>
                )}
                {m.blocked && <span className="text-xs text-red-700">bloqueado</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const AUCTION_STATUS: Record<LiveAuction["status"], string> = { DRAFT: "Preparada", RUNNING: "En curso", CLOSED: "Cerrada", CANCELLED: "Cancelada" };
const OUTCOME: Record<string, string> = { NO_BIDS: "Sin pujas", PENDING_PAYMENT: "Esperando pago", PAID: "Pagada", UNPAID: "No pagada" };

/** R5b: auctions of a live session (one running at a time). */
function AuctionsSection({ session }: { session: LiveSession }) {
  const [list, setList] = useState<LiveAuction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const products = session.products ?? [];
  const [form, setForm] = useState({ productId: "", startPrice: "", minIncrement: "5", durationSeconds: "120", paymentMinutes: "30" });
  useEffect(() => {
    let alive = true;
    const load = () => liveOps.auctions(session.id).then((r) => alive && setList(r.auctions), (e: unknown) => alive && setError(message(e)));
    void load();
    const t = setInterval(() => void load(), 3000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [session.id, tick]);
  const act = (fn: () => Promise<unknown>) => {
    setError(null);
    void fn().then(() => setTick((n) => n + 1), (e: unknown) => setError(message(e)));
  };
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <div className="space-y-3">
      <h3 className="font-black">Subastas</h3>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {session.status !== "ENDED" && (
        <form
          className="grid gap-2 rounded-xl bg-zinc-50 p-3 sm:grid-cols-5"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => liveOps.createAuction(session.id, { productId: form.productId, startPrice: Number(form.startPrice), minIncrement: Number(form.minIncrement), durationSeconds: Number(form.durationSeconds), paymentMinutes: Number(form.paymentMinutes) }));
          }}
        >
          <label className="text-xs font-bold sm:col-span-2">Producto<select className={input} required value={form.productId} onChange={set("productId")}><option value="">Elige un producto destacado</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="text-xs font-bold">Precio base (Bs)<input className={input} required type="number" min={1} step="0.5" value={form.startPrice} onChange={set("startPrice")} /></label>
          <label className="text-xs font-bold">Incremento (Bs)<input className={input} required type="number" min={0.5} step="0.5" value={form.minIncrement} onChange={set("minIncrement")} /></label>
          <label className="text-xs font-bold">Duración (seg)<input className={input} required type="number" min={30} max={3600} value={form.durationSeconds} onChange={set("durationSeconds")} /></label>
          <label className="text-xs font-bold">Plazo de pago (min)<input className={input} required type="number" min={5} max={1440} value={form.paymentMinutes} onChange={set("paymentMinutes")} /></label>
          <div className="flex items-end sm:col-span-4"><button type="submit" className={secondary} disabled={!products.length}>Preparar subasta</button></div>
          <p className="text-xs text-zinc-500 sm:col-span-5">Si alguien puja en los últimos 15 segundos, la subasta se alarga 15 segundos. El ganador paga con QR dentro del plazo.</p>
        </form>
      )}
      {list.length > 0 && (
        <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 text-sm">
          {list.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span>
                <b>{a.product.name}</b> · {AUCTION_STATUS[a.status]}{a.outcome ? ` · ${OUTCOME[a.outcome]}` : ""}
                <span className="block text-xs text-zinc-500">
                  Base Bs {a.startPrice.toFixed(2)} · +Bs {a.minIncrement.toFixed(2)} · {a.bidCount} pujas
                  {a.currentPrice != null ? ` · actual Bs ${a.currentPrice.toFixed(2)}` : ""}
                  {a.winnerName ? ` · ganó ${a.winnerName}` : ""}{a.orderNumber ? ` · pedido #${a.orderNumber}` : ""}
                </span>
              </span>
              <span className="flex gap-2">
                {a.status === "DRAFT" && <button type="button" className={primary} disabled={session.status !== "LIVE"} onClick={() => act(() => liveOps.startAuction(a.id))}>Iniciar</button>}
                {(a.status === "DRAFT" || a.status === "RUNNING") && <button type="button" className={secondary} onClick={() => { if (window.confirm("¿Cancelar esta subasta? No habrá ganador.")) act(() => liveOps.cancelAuction(a.id)); }}>Cancelar</button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SessionPanel({ id, tenantCode, branchCode, onChanged }: { id: string; tenantCode: string; branchCode: string; onChanged: () => void }) {
  const [s, setS] = useState<LiveSession | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    liveOps.get(id).then((x) => alive && setS(x), (e: unknown) => alive && setError(message(e)));
    void loadCatalog(tenantCode, branchCode).then((c) => alive && setCatalog(c));
    return () => {
      alive = false;
    };
  }, [id, tenantCode, branchCode]);
  async function run(fn: () => Promise<LiveSession>) {
    setBusy(true);
    setError(null);
    try {
      setS(await fn());
      onChanged();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (!s) return <section className={card}>{error ? <p role="alert">{error}</p> : <p>Cargando…</p>}</section>;
  const featured = (s.products ?? []).map((p) => p.id);
  const toggle = (pid: string) => run(() => liveOps.update(s.id, { productIds: featured.includes(pid) ? featured.filter((x) => x !== pid) : [...featured, pid] }));
  const publicUrl = typeof window === "undefined" ? "" : `${window.location.origin.replace("//ops.", "//app.").replace("//admin.", "//app.")}/live/${tenantCode}/${branchCode}`;
  return (
    <section className={`${card} space-y-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-black">{s.title}</h2>
          <p className="text-sm text-zinc-500">{PROVIDER[s.videoProvider]} · <a className="underline" href={s.videoUrl} target="_blank" rel="noreferrer">abrir el vivo</a></p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${s.status === "LIVE" ? "bg-red-100 text-red-800" : "bg-zinc-100 text-zinc-700"}`}>{STATUS[s.status]}</span>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {s.status === "SCHEDULED" && <button type="button" className={primary} disabled={busy} onClick={() => void run(() => liveOps.start(s.id))}>Iniciar vivo</button>}
        {s.status === "LIVE" && <button type="button" className={primary} disabled={busy} onClick={() => { if (window.confirm("¿Terminar el vivo? El chat se cierra.")) void run(() => liveOps.end(s.id)); }}>Terminar vivo</button>}
        {s.status !== "ENDED" && (
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={s.chatEnabled} disabled={busy} onChange={(e) => void run(() => liveOps.update(s.id, { chatEnabled: e.target.checked }))} /> Chat abierto
          </label>
        )}
      </div>
      <p className="break-all text-sm">Comparte con tus clientes: <a className="font-mono font-bold underline" href={publicUrl} target="_blank" rel="noreferrer">{publicUrl}</a></p>
      {s.status !== "ENDED" && (
        <p className="text-sm">
          <a className={secondary} href={`${publicUrl}/qr`} target="_blank" rel="noreferrer">Mostrar QR en pantalla ↗</a>{" "}
          <span className="text-zinc-500">Ábrelo en otra pantalla o agrégalo como «fuente de navegador» en OBS/StreamYard: tus seguidores lo escanean y compran.</span>
        </p>
      )}

      <div>
        <h3 className="mb-2 font-black">Productos destacados</h3>
        {s.status === "ENDED" ? (
          <p className="text-sm text-zinc-500">{featured.length} productos destacados.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {catalog.map((p) => {
              const on = featured.includes(p.id);
              return (
                <li key={p.id} className={`flex items-center justify-between gap-2 rounded-xl border p-2 text-sm ${on ? "border-zinc-900" : "border-zinc-200"}`}>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={on} disabled={busy} onChange={() => void toggle(p.id)} />{p.name}{p.price != null && <span className="text-zinc-500"> · Bs {p.price.toFixed(2)}</span>}</label>
                  {on && (
                    <button type="button" className={secondary} disabled={busy} onClick={() => void run(() => liveOps.update(s.id, { pinnedProductId: s.pinnedProductId === p.id ? null : p.id }))}>
                      {s.pinnedProductId === p.id ? "Fijado ★" : "Fijar"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-1 text-xs text-zinc-500">El producto fijado aparece grande junto al video.</p>
      </div>
      <AuctionsSection session={s} />
      <Chat session={s} />
    </section>
  );
}

/** R5a: live selling from Ops (ADMIN and MANAGER). */
export default function OpsLivePanel({ tenantCode, branchCode }: { tenantCode: string; branchCode: string }) {
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let alive = true;
    liveOps.list().then((r) => alive && setSessions(r.sessions), (e: unknown) => alive && setError(message(e)));
    return () => {
      alive = false;
    };
  }, [revision]);
  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <div className="space-y-4">
        <NewSession onCreated={(s) => { setSelected(s.id); setRevision((r) => r + 1); }} />
        <section className={card}>
          <h2 className="mb-2 text-lg font-black">Vivos</h2>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {sessions.length === 0 ? <p className="text-sm text-zinc-500">Todavía no creaste ningún vivo.</p> : (
            <ul className="divide-y divide-zinc-100">
              {sessions.map((s) => (
                <li key={s.id}>
                  <button type="button" aria-pressed={selected === s.id} onClick={() => setSelected(s.id)} className={`w-full py-2 text-left ${selected === s.id ? "font-black" : ""}`}>
                    <span className="block">{s.title}</span>
                    <span className="block text-xs text-zinc-500">{STATUS[s.status]} · {PROVIDER[s.videoProvider]} · {s.featuredCount ?? 0} productos</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <div>{selected ? <SessionPanel key={selected} id={selected} tenantCode={tenantCode} branchCode={branchCode} onChanged={() => setRevision((r) => r + 1)} /> : <p className="text-zinc-500">Crea un vivo o elige uno de la lista.</p>}</div>
    </div>
  );
}
