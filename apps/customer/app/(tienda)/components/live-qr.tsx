"use client";

import { useEffect, useState } from "react";
import QRCode from "react-qr-code";

import { type PublicLive, livePublic } from "../../../lib/live-api";
import { formatMoney } from "../../../lib/money";

/**
 * Live Social: a full-screen QR to the live page, for the seller to show in the TikTok/YouTube/Facebook
 * stream. Viewers scan it, land on the live page and buy (counted as a live sale). The pinned product
 * and its price refresh every few seconds.
 */
export default function LiveQr({ tenant, branch }: { tenant: string; branch: string }) {
  const [url, setUrl] = useState("");
  const [data, setData] = useState<PublicLive | null>(null);
  useEffect(() => {
    let alive = true;
    // The absolute URL is only known in the browser; set it with the first load (not during render).
    const self = `${window.location.origin}/live/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`;
    const load = () =>
      livePublic.current(tenant, branch).then(
        (d) => alive && (setUrl(self), setData(d)),
        () => alive && setUrl(self),
      );
    void load();
    const t = setInterval(load, 5_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [tenant, branch]);
  const pinned = data?.session?.pinnedProductId ? data.products.find((p) => p.id === data.session!.pinnedProductId) : undefined;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-white p-6 text-center text-zinc-950">
      <p className="text-3xl font-black">{data?.tenant.name ?? ""}</p>
      {url && (
        <div className="rounded-3xl border-4 border-zinc-950 bg-white p-6">
          <QRCode value={url} size={320} />
        </div>
      )}
      <p className="text-2xl font-black">Escanea y compra en vivo</p>
      {pinned && (
        <p className="rounded-2xl bg-red-600 px-6 py-3 text-2xl font-black text-white">
          {pinned.name}{pinned.price != null ? ` · ${formatMoney(pinned.price)}` : ""}
        </p>
      )}
      <p className="break-all text-sm text-zinc-500">{url.replace(/^https?:\/\//, "")}</p>
    </main>
  );
}
