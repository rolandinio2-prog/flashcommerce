"use client";

import { useEffect, useState } from "react";

import { getMarketplaceLive, type MarketplaceLive } from "../../../lib/flash-api";
import { formatMoney } from "../../../lib/money";
import { Icon } from "./fp-icons";
import { Countdown, liveHref } from "./marketplace-shared";
import s from "./store-page.module.css";

/* T1 «Tienda» (design/marketplace: jzwZf computadora, k9wBu5 celular): share and the store's running auction. */

/** Shares the store link with the phone's share sheet, or copies it on a computer. */
export function ShareStoreButton({ store }: { store: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 3000);
    return () => clearTimeout(t);
  }, [copied]);
  async function share() {
    const url = window.location.href.split("#")[0];
    try {
      if (navigator.share) await navigator.share({ title: store, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      }
    } catch {
      // the customer closed the share sheet
    }
  }
  return (
    <>
      <button type="button" className={s.shareButton} onClick={() => void share()}>
        <Icon name="share" size={18} />Compartir
      </button>
      <span role="status" className={s.shareToast}>{copied ? "Enlace copiado." : ""}</span>
    </>
  );
}

/** The auction this store is running in its live, with the bid and the time left. */
export function StoreAuctionCard({ tenant, branch }: { tenant: string; branch: string }) {
  const [auction, setAuction] = useState<MarketplaceLive["auctions"][number] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const load = () =>
      getMarketplaceLive(controller.signal)
        .then((r) => setAuction(r.auctions.find((a) => a.store.code === tenant && a.store.branchCode === branch) ?? null))
        .catch(() => undefined);
    void load();
    const t = window.setInterval(load, 30_000);
    return () => { controller.abort(); window.clearInterval(t); };
  }, [tenant, branch]);
  if (!auction) return null;
  return (
    <a className={s.auctionCard} href={liveHref(tenant, branch)}>
      {auction.imageUrl
        // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
        ? <img src={auction.imageUrl} alt="" className={s.auctionPhoto} />
        : <span className={s.auctionPhoto} aria-hidden="true" />}
      <span className={s.auctionBody}>
        <span className={s.auctionTag}>Subasta</span>
        <span className={s.auctionName}>{auction.productName}</span>
        <span className={s.auctionBid}>Puja actual {formatMoney(auction.price)}</span>
        <span className={s.auctionTime}>Termina en <Countdown endsAt={auction.endsAt} /></span>
      </span>
      <span className={s.auctionButton}>Pujar</span>
    </a>
  );
}

const PROMO_END = new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/La_Paz" });

/** T2: the store's promotion, shown until it ends. */
export function StorePromotion({ promotion }: { promotion?: { text: string; endsAt: string } | null }) {
  if (!promotion) return null;
  const end = PROMO_END.formatToParts(new Date(promotion.endsAt));
  const part = (t: string) => end.find((p) => p.type === t)?.value ?? "";
  return (
    <section className={s.promo} aria-label="Promoción">
      <p className={s.promoText}>{promotion.text}</p>
      <p className={s.promoEnd}>Termina el {part("day")} {part("month").replace(".", "")}, {part("hour")}:{part("minute")}</p>
    </section>
  );
}
