"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "react-qr-code";

import { FlashApiError, type PaymentAttempt, createQrPayment, getOrderPayment } from "../../../lib/flash-api";
import { formatMoney } from "../../../lib/money";
import LiveSignIn from "./live-sign-in";
import styles from "./live.module.css";
import { useLiveChanges } from "../../../lib/live-realtime";
import { type AuctionBid, type LiveAuction, type MyAuctionResult, livePublic } from "../../../lib/live-api";

const bs = (n: number) => formatMoney(n);

/** The winner pays the auction order with the same QR flow as the store checkout. */
function WinnerPayment({ result }: { result: MyAuctionResult }) {
  const [payment, setPayment] = useState<PaymentAttempt | null>(null);
  const [paid, setPaid] = useState(result.outcome === "PAID");
  const [error, setError] = useState<string | null>(null);
  const token = result.trackingToken!;
  useEffect(() => {
    if (paid || !payment) return;
    const t = setInterval(() => {
      getOrderPayment(token).then((r) => {
        if (r.order.paymentStatus === "PAID") setPaid(true);
      }, () => undefined);
    }, 4000);
    return () => clearInterval(t);
  }, [paid, payment, token]);
  if (paid) return <p className={styles.winOk}>¡Pago recibido! Tu pedido #{result.orderNumber} está confirmado. Recoges en la tienda o coordinas la entrega.</p>;
  if (result.outcome === "UNPAID") return <p className={styles.auctionNote}>El plazo de pago venció. Comunícate con el negocio.</p>;
  return (
    <div className={styles.win}>
      <p className={styles.winTitle}>¡Ganaste con {bs(result.amount ?? 0)}!</p>
      {result.paymentDeadline && <p className={styles.auctionNote}>Paga antes de las {new Date(result.paymentDeadline).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" })} para quedarte con el producto (pedido #{result.orderNumber}). Recoges en la tienda o coordinas la entrega.</p>}
      {payment?.qrPayload ? (
        <div className={styles.winQr}>
          {payment.qrContentType === "IMAGE_BASE64" ? (
            // eslint-disable-next-line @next/next/no-img-element -- QR image from the payment provider
            <img alt="QR de pago" className="h-56 w-56" src={`data:${payment.qrMimeType === "image/jpeg" ? "image/jpeg" : "image/png"};base64,${payment.qrPayload}`} />
          ) : (
            <QRCode value={payment.qrPayload} size={224} />
          )}
        </div>
      ) : (
        <button
          type="button"
          className={styles.bid}
          onClick={() => {
            setError(null);
            createQrPayment(token).then((r) => setPayment(r.payment), (e: unknown) => setError(e instanceof Error ? e.message : "No se pudo generar el QR."));
          }}
        >
          Pagar con QR
        </button>
      )}
      {error && <p role="alert" className={styles.auctionError}>{error}</p>}
    </div>
  );
}

/** R5b: the auction of the live session: countdown from the server clock, bids and the result. */
export default function LiveAuctionBox({ tenant, sessionId, menuHref }: { tenant: string; sessionId: string; menuHref: string }) {
  const [auction, setAuction] = useState<LiveAuction | null>(null);
  const [bids, setBids] = useState<AuctionBid[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [mine, setMine] = useState<MyAuctionResult | null>(null);
  const [amount, setAmount] = useState("");
  const [offset, setOffset] = useState(0);
  const [choice, setChoice] = useState<number | null>(null);
  const [myBid, setMyBid] = useState<number | null>(null);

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

  const closedId = auction?.status === "CLOSED" && auction.outcome !== "NO_BIDS" ? auction.id : null;
  useEffect(() => {
    if (!closedId) return;
    let alive = true;
    livePublic.me(tenant, closedId).then((r) => alive && setMine(r), () => alive && setMine({ won: false }));
    return () => {
      alive = false;
    };
  }, [tenant, closedId]);

  if (!auction) return null;
  const remaining = auction.endsAt ? Math.max(0, Math.ceil((Date.parse(auction.endsAt) - (now + offset)) / 1000)) : 0;
  const running = auction.status === "RUNNING" && remaining > 0;
  async function bid(value: number) {
    setNotice(null);
    try {
      await livePublic.bid(tenant, auction!.id, value);
      setAmount("");
      setMyBid(value);
      setChoice(null);
      load();
    } catch (err) {
      if (err instanceof FlashApiError && err.status === 401) setNeedLogin(true);
      else setNotice(err instanceof Error ? err.message : "No se pudo registrar tu puja.");
    }
  }
  const step = auction.minIncrement;
  const quick = [auction.nextMinimumBid, auction.nextMinimumBid + step, auction.nextMinimumBid + 3 * step];
  const chosen = choice != null && choice >= auction.nextMinimumBid ? choice : auction.nextMinimumBid;
  // T3: the phone that placed the top bid is winning (bids carry no account, so this tab remembers its own).
  const leading = myBid != null && bids[0]?.amount === myBid;
  const price = auction.currentPrice ?? auction.startPrice;

  return (
    <section className={styles.auction} aria-label="Subasta">
      <div className={styles.auctionTop}>
        {auction.product.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
          <img src={auction.product.imageUrl} alt="" />
        )}
        <div className={styles.auctionText}>
          <span className={styles.auctionTag}>Subasta</span>
          <p className={styles.auctionName}>{auction.product.name}</p>
        </div>
      </div>

      <div className={styles.figures}>
        <p className={styles.figure}><span>{auction.currentPrice != null ? "Puja actual" : "Precio base"}</span><b>{bs(price)}</b></p>
        {running ? (
          <p className={`${styles.figure} ${styles.figureTime}`} aria-label={`Quedan ${remaining} segundos`}>
            <span aria-hidden="true">Termina en</span><b aria-hidden="true">{Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</b>
          </p>
        ) : <p className={styles.figure}><span>Estado</span><b>Cerrada</b></p>}
      </div>

      {running && (
        <p className={leading ? styles.leading : styles.auctionNote} role="status">
          {leading ? "Vas ganando. " : auction.bidCount ? `${auction.bidCount === 1 ? "1 puja" : `${auction.bidCount} pujas`}. ` : ""}
          Puja mínima siguiente: {bs(auction.nextMinimumBid)}.
        </p>
      )}

      {running ? (
        needLogin ? (
          <LiveSignIn action="pujar" menuHref={menuHref} className={styles.auctionNote} onDone={() => setNeedLogin(false)} />
        ) : (
          <>
            <div className={styles.quick} role="group" aria-label="Elige tu puja">
              {quick.map((v) => (
                <button key={v} type="button" aria-pressed={v === chosen} onClick={() => setChoice(v)}>{bs(v)}</button>
              ))}
            </div>
            <p className={styles.auctionRule}>Si ganas, pagas con QR en los próximos {auction.paymentMinutes} minutos. Recoges en la tienda o coordinas la entrega.</p>
            <button type="button" data-after-sign-in="pujar" className={styles.bid} onClick={() => void bid(chosen)}>Pujar {bs(chosen)}</button>
            <details className={styles.more}>
              <summary>Pujar otro monto</summary>
              <form onSubmit={(e) => { e.preventDefault(); void bid(Number(amount)); }}>
                <input type="number" step="0.5" min={auction.nextMinimumBid} aria-label="Tu puja" placeholder={`Mínimo ${bs(auction.nextMinimumBid)}`} value={amount} onChange={(e) => setAmount(e.target.value)} />
                <button type="submit">Pujar</button>
              </form>
            </details>
          </>
        )
      ) : auction.outcome === "NO_BIDS" ? (
        <p className={styles.auctionNote}>Terminó sin pujas.</p>
      ) : mine?.won ? (
        <WinnerPayment result={mine} />
      ) : (
        <p className={styles.auctionNote}>Ganó <b>{auction.winnerName ?? "otra persona"}</b>{auction.currentPrice != null ? ` con ${bs(auction.currentPrice)}` : ""}.</p>
      )}
      {notice && <p role="alert" className={styles.auctionError}>{notice}</p>}
      {bids.length > 0 && (
        <div className={styles.history}>
          <h3 className={styles.historyTitle}>Últimas pujas</h3>
          <ol className={styles.bids}>
            {bids.map((b, i) => {
              const me = i === 0 && leading;
              return <li key={b.id} className={me ? styles.bidMine : undefined}><span>{me ? "Tú, vas ganando" : b.bidder}</span><b>{bs(b.amount)}</b></li>;
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
