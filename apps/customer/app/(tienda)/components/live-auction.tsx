"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { brandStyle } from "../../../lib/brand-style";
import { FlashApiError } from "../../../lib/flash-api";
import { formatMoney } from "../../../lib/money";
import { Icon } from "./fp-icons";
import LiveQrPayment from "./live-qr-payment";
import LiveSignIn from "./live-sign-in";
import styles from "./live.module.css";
import { useLiveChanges } from "../../../lib/live-realtime";
import { type AuctionBid, type LiveAuction, type MyAuctionResult, livePublic } from "../../../lib/live-api";

const bs = (n: number) => formatMoney(n);
const clock = (s: number) => {
  const h = Math.floor(s / 3600);
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};
/** How long the result of an auction the buyer did not win stays on the live. */
const RESULT_MS = 120_000;

/* Bids carry no account: this browser remembers its own, so «Vas ganando» and «Te superaron» survive a reload. */
const BID_KEY = "fp-live-bid:";
function savedBid(auctionId: string) {
  try {
    const n = Number(localStorage.getItem(BID_KEY + auctionId));
    return n > 0 ? n : null;
  } catch {
    return null;
  }
}
function saveBid(auctionId: string, amount: number) {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(BID_KEY)) localStorage.removeItem(k);
    localStorage.setItem(BID_KEY + auctionId, String(amount));
  } catch { /* storage blocked: it lasts as long as this page */ }
}

/** T6 «Subasta ganada» (S57o2K): what was won, until when to pay, and the QR. */
function WinnerPayment({ result, auction, store, now, onPaid }: { result: MyAuctionResult; auction: LiveAuction; store: string; now: number; onPaid: () => void }) {
  if (result.outcome === "PAID") return <p className={styles.winOk} role="status">¡Pago recibido! Tu pedido #{result.orderNumber} está confirmado. Recoges en la tienda o coordinas la entrega.</p>;
  if (result.outcome === "UNPAID") return <p className={styles.auctionNote}>El plazo de pago venció. Comunícate con el negocio.</p>;
  const deadline = result.paymentDeadline ? Date.parse(result.paymentDeadline) : null;
  const left = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
  return (
    <div className={styles.win}>
      <h2 className={styles.winTitle}><Icon name="check" size={28} />¡Ganaste con {bs(result.amount ?? 0)}!</h2>
      <div className={styles.auctionTop}>
        {auction.product.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
          <img src={auction.product.imageUrl} alt="" />
        )}
        <div className={styles.auctionText}>
          <p className={styles.auctionName}>{auction.product.name}</p>
          <p className={styles.auctionPrice}>Pedido #{result.orderNumber} de {store}</p>
        </div>
      </div>
      {deadline && left != null && (
        <p className={styles.deadline}>
          <span>Paga antes de las {new Date(deadline).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false })}</span>
          <b role="timer" aria-label={`Quedan ${clock(left)} para pagar`}>{clock(left)}</b>
        </p>
      )}
      <LiveQrPayment token={result.trackingToken!} orderNumber={result.orderNumber} store={store} amount={result.amount ?? 0} onPaid={onPaid} />
      <p className={styles.auctionRule}>Después de pagar, recoges en la tienda o coordinas la entrega.</p>
    </div>
  );
}

/** Latest bids: beside the chat on a computer (tQYyZ), folded inside the card on a phone. */
export function BidList({ bids, leading }: { bids: AuctionBid[]; leading: boolean }) {
  return (
    <ol className={styles.bids}>
      {bids.map((b, i) => {
        const me = i === 0 && leading;
        return <li key={b.id} className={me ? styles.bidMine : undefined}><span>{me ? "Tú, vas ganando" : b.bidder}</span><b>{bs(b.amount)}</b></li>;
      })}
    </ol>
  );
}

export interface AuctionView {
  /** Running, or won and not paid yet: it goes before the garment on screen. */
  first: boolean;
  bids: AuctionBid[];
  leading: boolean;
}

/** T6 «Subasta» (tQYyZ, oSzo5): countdown from the server clock, whether the buyer leads or was outbid, amounts and the result. */
export default function LiveAuctionBox({ tenant, sessionId, menuHref, store, brandColor, onView }: { tenant: string; sessionId: string; menuHref: string; store: string; brandColor?: string | null; onView: (view: AuctionView) => void }) {
  const [auction, setAuction] = useState<LiveAuction | null>(null);
  const [bids, setBids] = useState<AuctionBid[]>([]);
  /** Only the bidding buttons: the time left, the errors and the payment keep FastPay's red. */
  const brand = brandStyle(brandColor);
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [mine, setMine] = useState<MyAuctionResult | null>(null);
  const [amount, setAmount] = useState("");
  const [offset, setOffset] = useState(0);
  const [choice, setChoice] = useState<number | null>(null);
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState<{ auction: string; amount: number } | null>(null);

  const current = useRef(sessionId);
  useEffect(() => {
    current.current = sessionId;
  }, [sessionId]);
  const load = useCallback(() => {
    void livePublic.auction(sessionId).then((r) => {
      if (current.current !== sessionId) return; // a late answer for the previous live
      if (r.auction) setOffset(Date.parse(r.auction.serverNow) - Date.now());
      setAuction(r.auction);
      setBids(r.bids);
    }, () => undefined);
  }, [sessionId]);
  useEffect(() => {
    load();
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(clock);
  }, [load]);
  // L4: bids and the auction's start and end arrive at once; every 1.5 s only while realtime is down.
  useLiveChanges(sessionId, "auction", load, { fallbackMs: 1500 });

  const auctionId = auction?.id ?? null;
  const [asked, setAsked] = useState<string | null>(null);
  if (auctionId && asked !== auctionId) {
    setAsked(auctionId);
    const amount = savedBid(auctionId);
    setPlaced(amount ? { auction: auctionId, amount } : null);
    setMine(null);
    setOther(false);
    setChoice(null);
    setNotice(null);
  }
  const closedId = auction?.status === "CLOSED" && auction.outcome !== "NO_BIDS" ? auction.id : null;
  useEffect(() => {
    if (!closedId) return;
    let alive = true;
    livePublic.me(tenant, closedId).then((r) => alive && setMine(r), () => alive && setMine({ won: false }));
    return () => {
      alive = false;
    };
  }, [tenant, closedId]);

  const askResult = useCallback(() => {
    if (closedId) livePublic.me(tenant, closedId).then(setMine, () => undefined);
  }, [tenant, closedId]);
  // The deadline may pass while the buyer looks at the screen.
  const unpaid = mine?.won === true && mine.outcome === "PENDING_PAYMENT";
  useEffect(() => {
    if (!unpaid) return;
    const t = setInterval(askResult, 15_000);
    return () => clearInterval(t);
  }, [unpaid, askResult]);

  const top = bids[0]?.amount ?? 0;
  const myBid = placed && placed.auction === auctionId ? placed.amount : null;
  const leading = myBid != null && top <= myBid;
  const outbid = myBid != null && top > myBid;
  const isRunning = auction?.status === "RUNNING" && Boolean(auction.endsAt) && Date.parse(auction.endsAt!) > now + offset;
  const first = isRunning || unpaid;
  useEffect(() => onView({ first, bids: isRunning ? bids : [], leading }), [onView, first, isRunning, bids, leading]);

  if (!auction) return null;
  const remaining = auction.endsAt ? Math.max(0, Math.ceil((Date.parse(auction.endsAt) - (now + offset)) / 1000)) : 0;
  async function bid(value: number) {
    if (busy) return;
    setNotice(null);
    setBusy(true);
    try {
      await livePublic.bid(tenant, auction!.id, value);
      saveBid(auction!.id, value);
      setPlaced({ auction: auction!.id, amount: value });
      setAmount("");
      setOther(false);
      setChoice(null);
      load();
    } catch (err) {
      if (err instanceof FlashApiError && err.status === 401) setNeedLogin(true);
      else {
        setNotice(err instanceof Error ? err.message : "No se pudo registrar tu puja.");
        load();
      }
    } finally {
      setBusy(false);
    }
  }

  if (!isRunning) {
    if (mine?.won) return <section className={styles.auction} aria-label="Subasta"><WinnerPayment result={mine} auction={auction} store={store} now={now + offset} onPaid={askResult} /></section>;
    // Someone else won, or nobody bid: a short note that leaves by itself.
    if (auction.closedAt && now + offset - Date.parse(auction.closedAt) > RESULT_MS) return null;
    return (
      <section className={styles.auction} aria-label="Subasta">
        <p className={styles.auctionNote} role="status">
          {auction.status === "RUNNING" ? <>Terminó la subasta de {auction.product.name}. Buscando al ganador…</>
            : auction.outcome === "NO_BIDS" ? <>La subasta de {auction.product.name} terminó sin pujas.</>
            : <>{auction.product.name}: ganó <b>{auction.winnerName ?? "otra persona"}</b>{auction.currentPrice != null ? ` con ${bs(auction.currentPrice)}` : ""}.</>}
        </p>
      </section>
    );
  }

  const step = auction.minIncrement;
  const quick = [auction.nextMinimumBid, auction.nextMinimumBid + step, auction.nextMinimumBid + 3 * step];
  const chosen = choice != null && choice >= auction.nextMinimumBid ? choice : auction.nextMinimumBid;
  const price = auction.currentPrice ?? auction.startPrice;

  return (
    <section className={styles.auction} aria-label="Subasta">
      <div role="status">
        {leading ? <p className={`${styles.standing} ${styles.standingWin}`}><Icon name="check" size={20} /><span>Vas ganando con <span className={styles.amount}>{bs(myBid!)}</span></span></p>
          : outbid ? <p className={styles.standing}><Icon name="info" size={20} /><span>Te superaron. Otra persona pujó <span className={styles.amount}>{bs(top)}</span></span></p> : null}
      </div>
      <div className={styles.auctionTop}>
        {auction.product.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
          <img src={auction.product.imageUrl} alt="" />
        )}
        <div className={styles.auctionText}>
          <span className={styles.cardKind}>Subasta</span>
          <p className={styles.auctionName}>{auction.product.name}</p>
        </div>
      </div>
      <div className={styles.figures}>
        <p className={styles.figure}><span>{auction.currentPrice != null ? "Puja actual" : "Precio base"}</span><b>{bs(price)}</b></p>
        <p className={`${styles.figure} ${styles.figureTime}`} aria-label={`Quedan ${remaining} segundos`}>
          <span aria-hidden="true">Termina en</span><b aria-hidden="true">{clock(remaining)}</b>
        </p>
      </div>
      {needLogin ? (
        <LiveSignIn action="pujar" menuHref={menuHref} className={styles.auctionNote} onDone={() => setNeedLogin(false)} />
      ) : (
        <>
          <div className={`${styles.quick} ${quick.some((v) => bs(v).length >= 8) ? styles.quickWide : ""}`} style={brand} role="group" aria-label="Elige tu puja">
            {quick.map((v) => (
              <button key={v} type="button" aria-pressed={!other && v === chosen} onClick={() => { setOther(false); setChoice(v); }}>{bs(v)}</button>
            ))}
            <button type="button" aria-pressed={other} aria-label="Otro monto" onClick={() => setOther(true)}>Otro</button>
          </div>
          {other ? (
            <form className={styles.otherBid} style={brand} onSubmit={(e) => { e.preventDefault(); void bid(Number(amount)); }}>
              <input autoFocus required type="number" inputMode="decimal" step="0.5" min={auction.nextMinimumBid} aria-label="Tu puja en bolivianos" placeholder={`Mínimo ${bs(auction.nextMinimumBid)}`} value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button type="submit" disabled={busy}>{busy ? "Pujando…" : "Pujar"}</button>
            </form>
          ) : (
            <button type="button" data-after-sign-in="pujar" className={`${styles.bid} ${leading ? styles.bidSoft : ""}`} style={brand} disabled={busy} onClick={() => void bid(chosen)}>
              {busy ? "Pujando…" : leading ? `Subir mi puja a ${bs(chosen)}` : `Pujar ${bs(chosen)}`}
            </button>
          )}
        </>
      )}
      {notice && <p role="alert" className={styles.auctionError}>{notice}</p>}
      <p className={styles.auctionRule}>Si ganas, pagas con QR en los próximos {auction.paymentMinutes} minutos. Recoges en la tienda o coordinas la entrega.</p>
      {bids.length > 0 && (
        <details className={styles.history}>
          <summary>Últimas pujas<Icon name="chevron" size={18} /></summary>
          <BidList bids={bids} leading={leading} />
        </details>
      )}
    </section>
  );
}
