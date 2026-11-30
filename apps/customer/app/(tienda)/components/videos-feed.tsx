"use client";

import { useEffect, useRef, useState } from "react";

import { type ProductVideo, ProductVideoPlayer, trackVideo } from "./product-video";

interface FeedVideo extends ProductVideo {
  title: string | null;
  product: { id: string; name: string; imageUrl: string | null; price: number; currency: string; available: boolean };
}

const money = (n: number, c: string) => `${c === "BOB" ? "Bs" : c} ${n.toFixed(2)}`;

/** R5c: vertical, swipeable product videos with a buy button (Reels/TikTok style). */
export default function VideosFeed({ tenant, branch }: { tenant: string; branch: string }) {
  const [videos, setVideos] = useState<FeedVideo[] | null>(null);
  const [error, setError] = useState(false);
  const [active, setActive] = useState(0);
  const seen = useRef(new Set<string>());
  const items = useRef<(HTMLElement | null)[]>([]);
  const menuHref = `/menu/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`;

  useEffect(() => {
    let alive = true;
    fetch(`/api/v1/catalog/videos?tenant=${encodeURIComponent(tenant)}&branch=${encodeURIComponent(branch)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { videos: Array<FeedVideo & { playback: Omit<ProductVideo, "id" | "durationSeconds"> | null }> }) => {
        if (!alive) return;
        setVideos(d.videos.filter((v) => v.playback).map((v) => ({ ...v, ...v.playback! })));
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [tenant, branch]);

  // The video most in view plays; the others pause.
  useEffect(() => {
    if (!videos?.length) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting && e.intersectionRatio >= 0.6) setActive(Number((e.target as HTMLElement).dataset.index));
      },
      { threshold: [0.6] },
    );
    items.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, [videos]);

  useEffect(() => {
    const v = videos?.[active];
    if (v && !seen.current.has(v.id)) {
      seen.current.add(v.id);
      trackVideo(v.id, "view");
    }
  }, [active, videos]);

  if (error) return <main className="p-10 text-center">No se pudieron cargar los videos. <a className="font-bold underline" href={menuHref}>Ver la tienda</a></main>;
  if (!videos) return <main className="p-10 text-center text-zinc-500">Cargando…</main>;
  if (!videos.length)
    return (
      <main className="p-10 text-center">
        Esta tienda todavía no tiene videos. <a className="font-bold underline" href={menuHref}>Ver la tienda</a>
      </main>
    );

  return (
    <main className="fixed inset-0 bg-black text-white">
      <a href={menuHref} aria-label="Volver a la tienda" className="absolute left-4 top-4 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-xl">‹</a>
      <div className="h-full snap-y snap-mandatory overflow-y-scroll" style={{ scrollbarWidth: "none" }}>
        {videos.map((v, i) => (
          <section
            key={v.id}
            ref={(el) => {
              items.current[i] = el;
            }}
            data-index={i}
            aria-label={`Video de ${v.product.name}`}
            className="relative mx-auto flex h-full max-w-md snap-start items-center justify-center"
          >
            <div className="absolute inset-0">
              <ProductVideoPlayer video={v} active={i === active} label={`Video de ${v.product.name}`} />
            </div>
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/80" />
            <div className="absolute inset-x-0 bottom-0 space-y-3 p-4">
              {v.title && <p className="max-w-xs text-[15px] leading-snug">{v.title}</p>}
              <div className="flex items-center gap-3 rounded-2xl bg-white p-3 text-zinc-950">
                {v.product.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- catalog photo served by the API
                  <img src={v.product.imageUrl} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                ) : (
                  <span className="h-14 w-14 shrink-0 rounded-xl bg-zinc-200" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">{v.product.name}</span>
                  <span className="block font-black text-red-700">{money(v.product.price, v.product.currency)}</span>
                </span>
                {v.product.available ? (
                  <a
                    href={`${menuHref}?producto=${encodeURIComponent(v.product.id)}`}
                    onClick={() => trackVideo(v.id, "add")}
                    className="rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white"
                  >
                    Comprar
                  </a>
                ) : (
                  <span className="text-xs font-bold text-zinc-500">Agotado</span>
                )}
              </div>
              {i < videos.length - 1 && <p className="text-center text-xs text-white/70">Desliza para ver más</p>}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
