"use client";

import { useEffect, useState } from "react";

import { type PublicLive, liveDate, livePublic } from "../../../lib/live-api";

/** Live Social: "EN VIVO AHORA" or the next scheduled live, on top of the store. Hidden without Live. */
export default function LiveBanner({ tenant, branch }: { tenant: string; branch: string }) {
  const [data, setData] = useState<PublicLive | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => livePublic.current(tenant, branch).then((d) => alive && setData(d), () => undefined);
    void load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [tenant, branch]);
  if (!data) return null;
  const href = `/live/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`;
  const s = data.session;
  if (s?.status === "LIVE")
    return (
      <a href={href} className="mt-4 flex items-center gap-3 rounded-2xl bg-zinc-950 px-4 py-3 text-white">
        <span className="rounded-md bg-red-600 px-2 py-1 text-[11px] font-black tracking-wide">EN VIVO</span>
        <span className="min-w-0 flex-1 truncate font-bold">{s.title}</span>
        <span className="text-sm text-zinc-300">Entrar ›</span>
      </a>
    );
  const next = s?.scheduledFor ? { title: s.title, scheduledFor: s.scheduledFor } : data.upcoming?.[0];
  if (!next) return null;
  return (
    <a href={href} className="mt-4 flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3">
      <span className="rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-black tracking-wide text-zinc-700">PRÓXIMO VIVO</span>
      <span className="min-w-0 flex-1 truncate"><b className="capitalize">{liveDate(next.scheduledFor)}</b> · {next.title}</span>
      <span className="text-sm text-zinc-500">›</span>
    </a>
  );
}
