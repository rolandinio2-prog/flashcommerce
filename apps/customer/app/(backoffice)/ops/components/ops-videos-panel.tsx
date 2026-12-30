"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";

import { errorText, getStoreProducts, type StoreProduct } from "../../../../lib/flash-api";
import { askConfirm } from "../../../_shared/confirm-dialog";
import { type OpsVideo, type OpsVideoList, readDuration, videosOps } from "../../../../lib/videos-api";

const input = "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm";
const primary = "rounded-xl bg-zinc-950 px-4 py-2 text-sm font-bold text-white disabled:opacity-40";
const secondary = "rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm font-bold disabled:opacity-40";
const card = "rounded-2xl border border-zinc-200 bg-white p-5";
const message = (e: unknown) => (e instanceof Error ? e.message : "Ocurrió un error.");
const STATUS: Record<OpsVideo["status"], [string, string]> = {
  UPLOADING: ["Subiendo", "bg-amber-100 text-amber-800"],
  PROCESSING: ["Procesando", "bg-sky-100 text-sky-800"],
  READY: ["Listo", "bg-emerald-100 text-emerald-800"],
  ERROR: ["Con error", "bg-red-100 text-red-800"],
};
const length = (s: number | null) => (s == null ? "" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);

/** R5c: the business uploads short product videos that the store shows on the product and in a feed. */
export default function OpsVideosPanel({ tenantCode, branchCode, storeOrigin }: { tenantCode: string; branchCode: string; storeOrigin?: string | null }) {
  const [data, setData] = useState<OpsVideoList | null>(null);
  const [catalog, setCatalog] = useState<StoreProduct[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogTry, setCatalogTry] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [productId, setProductId] = useState("");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const load = useCallback(() => videosOps.list().then(setData, (e: unknown) => setError(message(e))), []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const ctrl = new AbortController();
    getStoreProducts(tenantCode, branchCode, ctrl.signal).then(
      (items) => { setCatalog(items); setCatalogError(null); },
      (e: unknown) => { if (!ctrl.signal.aborted) setCatalogError(errorText(e, "Inténtalo de nuevo.")); });
    return () => ctrl.abort();
  }, [tenantCode, branchCode, catalogTry]);
  // Stream videos take a moment to process; refresh while any is pending.
  useEffect(() => {
    if (!data?.videos.some((v) => v.status === "PROCESSING" || v.status === "UPLOADING")) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [data, load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file || !productId || !data) return;
    setError(null);
    setNotice(null);
    if (file.size > data.maxBytes) return setError(`El video pesa más de ${Math.round(data.maxBytes / 1048576)} MB.`);
    const duration = await readDuration(file);
    if (duration !== null && duration > data.maxSeconds + 0.9) return setError(`El video dura ${Math.round(duration)} s; el máximo es ${data.maxSeconds} s.`);
    setBusy(true);
    setProgress(0);
    try {
      await videosOps.upload({ productId, title, file, durationSeconds: duration }, setProgress);
      setNotice(data.provider === "CLOUDFLARE" ? "Video subido. Se publicará cuando termine de procesarse (1 o 2 minutos)." : "Video subido y publicado.");
      setFile(null);
      setTitle("");
      const picker = document.getElementById("ops-video-file") as HTMLInputElement | null;
      if (picker) picker.value = "";
      await load();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div className={card}>{error ?? "Cargando videos…"}</div>;
  if (!data.provider) return <div className={card}>Los videos de productos todavía no están disponibles en la plataforma.</div>;
  if (!data.enabled) return <div className={card}>Los videos no están activos para tu negocio. Pídelo a FlashCommerce.</div>;
  const full = data.used >= data.limit;
  const storeHref = `${storeOrigin ?? ""}/videos/${encodeURIComponent(tenantCode)}/${encodeURIComponent(branchCode)}`;

  return (
    <div className="space-y-4">
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-black">Subir un video</h2>
          <span className="text-sm text-zinc-500">{data.used} de {data.limit} videos · máx. {data.maxSeconds} s</span>
        </div>
        <p className="mt-1 text-sm text-zinc-600">Graba el producto en vertical (alguien probándose la prenda, el plato servido). Se muestra en la ficha del producto y en «Videos» de tu tienda.</p>
        {data.provider === "SIMULATED" && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Modo de pruebas: los videos se guardan en el servidor de pruebas (hasta 18 MB).</p>}
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
          <label className="block space-y-1">
            <span className="text-xs font-bold uppercase text-zinc-500">Producto</span>
            <select className={input} required value={productId} onChange={(e) => setProductId(e.target.value)}>
              <option value="">{catalog || catalogError ? "Elige el producto…" : "Cargando productos…"}</option>
              {catalog?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          {catalog?.length === 0 && <p className="text-sm text-zinc-600 sm:col-span-2 sm:row-start-2">Tu tienda todavía no tiene productos. Agrégalos en Administración para subir sus videos.</p>}
          {catalogError && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:col-span-2 sm:row-start-2">
              <p role="alert" className="grow">No se cargaron tus productos. {catalogError}</p>
              <button type="button" className={`${secondary} min-h-11`} onClick={() => { setCatalogError(null); setCatalogTry((n) => n + 1); }}>Reintentar</button>
            </div>
          )}
          <label className="block space-y-1">
            <span className="text-xs font-bold uppercase text-zinc-500">Texto (opcional)</span>
            <input className={input} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Ej.: Así queda con jean" />
          </label>
          <label className="block space-y-1 sm:col-span-2">
            <span className="text-xs font-bold uppercase text-zinc-500">Archivo de video (MP4, MOV o WEBM)</span>
            <input id="ops-video-file" className={input} type="file" accept="video/mp4,video/quicktime,video/webm" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <div className="flex items-center gap-3 sm:col-span-2">
            <button type="submit" className={primary} disabled={busy || full || !file || !productId}>{progress !== null ? `Subiendo… ${Math.round(progress * 100)}%` : "Subir video"}</button>
            {full && <span className="text-sm text-red-700">Llegaste al límite. Borra un video para subir otro.</span>}
          </div>
        </form>
        {notice && <p role="status" className="mt-3 text-sm text-emerald-700">{notice}</p>}
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      </section>

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-black">Tus videos</h2>
          <a className="text-sm font-bold underline" href={storeHref} target="_blank" rel="noreferrer">Ver como cliente ↗</a>
        </div>
        {!data.videos.length && <p className="mt-2 text-sm text-zinc-500">Todavía no subiste videos.</p>}
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.videos.map((v, i) => {
            const [label, style] = STATUS[v.status];
            return (
              <li key={v.id} className="flex gap-3 rounded-xl border border-zinc-200 p-3">
                <div className="h-36 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                  {v.playback?.kind === "file" ? (
                    <video src={v.playback.src} className="h-full w-full object-cover" muted playsInline preload="metadata" controls={false} onMouseOver={(e) => void e.currentTarget.play().catch(() => undefined)} onMouseOut={(e) => e.currentTarget.pause()} />
                  ) : v.playback?.posterUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- Stream thumbnail
                    <img src={v.playback.posterUrl} alt="" className="h-full w-full object-cover" />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1 space-y-1 text-sm">
                  <p className="font-bold">{v.productName}</p>
                  {v.title && <p className="text-zinc-600">{v.title}</p>}
                  <p>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${style}`}>{label}</span>{" "}
                    <span className="text-xs text-zinc-500">{length(v.durationSeconds)}{!v.published && v.status === "READY" ? " · oculto" : ""}</span>
                  </p>
                  {v.error && <p className="text-xs text-red-700">{v.error}</p>}
                  <p className="text-xs text-zinc-500">{v.views} vistas · {v.adds} clics en Comprar</p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {v.status === "READY" && <button type="button" className={secondary} disabled={busy} onClick={() => void run(() => videosOps.update(v.id, { published: !v.published }))}>{v.published ? "Ocultar" : "Publicar"}</button>}
                    <button type="button" className={secondary} disabled={busy || i === 0} aria-label="Subir en el orden" onClick={() => void run(async () => { const prev = data.videos[i - 1]; await videosOps.update(v.id, { sortOrder: prev.sortOrder }); await videosOps.update(prev.id, { sortOrder: v.sortOrder === prev.sortOrder ? prev.sortOrder + 1 : v.sortOrder }); })}>↑</button>
                    <button type="button" className={secondary} disabled={busy} onClick={async () => { if (await askConfirm({ title: "¿Borrar este video?", ok: "Borrar video", cancel: "Volver", danger: true })) void run(() => videosOps.remove(v.id)); }}>Borrar</button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
