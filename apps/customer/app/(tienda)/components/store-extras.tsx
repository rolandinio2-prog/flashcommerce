"use client";

import { useCallback, useEffect, useState } from "react";

import { getMarketplaceLive, type MarketplaceLive } from "../../../lib/flash-api";
import { formatMoney } from "../../../lib/money";
import { Icon } from "./fp-icons";
import { Countdown, liveHref, useSecondsLeft } from "./marketplace-shared";
import s from "./store-page.module.css";

/* T1 «Tienda» (design/marketplace: jzwZf computadora, k9wBu5 celular): share and the store's running auction. */

/** The page's link, opening one product when given. */
function shareUrl(product?: string) {
  const url = new URL(window.location.href);
  url.hash = "";
  url.searchParams.delete("producto");
  if (product) { url.search = ""; url.searchParams.set("producto", product); }
  return url.toString();
}

/** Shares a link with the phone's share sheet, or copies it on a computer. */
function useShare(title: string, product?: string) {
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 3000);
    return () => clearTimeout(t);
  }, [notice]);
  async function share() {
    const url = shareUrl(product);
    try {
      if (navigator.share) await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        setNotice("Enlace copiado");
      }
    } catch (error) {
      // AbortError: the customer closed the share sheet
      if (!(error instanceof DOMException && error.name === "AbortError")) setNotice("No se pudo copiar");
    }
  }
  return { notice, share };
}

export function ShareStoreButton({ store, compact = false }: { store: string; compact?: boolean }) {
  const { notice, share } = useShare(store);
  return (
    <>
      <button type="button" className={compact ? s.cardsIcon : s.shareButton} aria-label={compact ? "Compartir" : undefined} onClick={() => void share()}>
        <Icon name="share" size={compact ? 20 : 18} />{!compact && "Compartir"}
      </button>
      <span role="status" className={s.shareToast}>{notice}</span>
    </>
  );
}

/** T4: a link that opens the store at this product. */
export function ShareProductButton({ id, name, className, toastClassName }: { id: string; name: string; className: string; toastClassName: string }) {
  const { notice, share } = useShare(name, id);
  return (
    <>
      <button type="button" className={className} aria-label={`Compartir ${name}`} onClick={() => void share()}><Icon name="share" size={20} /></button>
      <span role="status" className={toastClassName}>{notice}</span>
    </>
  );
}

/** «Mis pedidos» in the bar that stays pinned: icon with a short word on a phone, the full name on a computer. */
export function BarOrdersButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className={s.barOrders} aria-label="Mis pedidos" aria-haspopup="dialog" onClick={onOpen}>
      <Icon name="orders" size={20} />
      <span className={s.barOrdersShort}>Pedidos</span>
      <span className={s.barOrdersFull}>Mis pedidos</span>
    </button>
  );
}

type Auction = MarketplaceLive["auctions"][number];

/** The auction this store is running in its live, with the bid and the time left. */
export function StoreAuctionCard({ tenant, branch }: { tenant: string; branch: string }) {
  const [auction, setAuction] = useState<Auction | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    const load = () =>
      getMarketplaceLive(controller.signal)
        .then((r) => setAuction(r.auctions.find((a) => a.store.code === tenant && a.store.branchCode === branch) ?? null))
        .catch(() => undefined);
    void load();
    const t = window.setInterval(load, 30_000);
    return () => { controller.abort(); window.clearInterval(t); };
  }, [tenant, branch, attempt]);
  return auction ? <AuctionCard auction={auction} href={liveHref(tenant, branch)} onEnd={reload} /> : null;
}

function AuctionCard({ auction, href, onEnd }: { auction: Auction; href: string; onEnd: () => void }) {
  const left = useSecondsLeft(auction.endsAt, onEnd);
  return (
    <a className={s.auctionCard} href={href}>
      {auction.imageUrl
        // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
        ? <img src={auction.imageUrl} alt="" className={s.auctionPhoto} />
        : <span className={s.auctionPhoto} aria-hidden="true" />}
      <span className={s.auctionBody}>
        <span className={s.auctionTag}>Subasta</span>
        <span className={s.auctionName}>{auction.productName}</span>
        <span className={s.auctionBid}>{left ? "Puja actual" : "Terminó en"} {formatMoney(auction.price)}</span>
        <span className={s.auctionTime}>{left ? <>Termina en <Countdown left={left} /></> : "Subasta terminada"}</span>
      </span>
      <span className={`${s.auctionButton} ${left ? "" : s.auctionButtonEnded}`}>{left ? "Pujar" : "Entrar al vivo"}</span>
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
