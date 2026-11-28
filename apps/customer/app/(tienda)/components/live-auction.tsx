"use client";

import { useEffect, useState } from "react";
import QRCode from "react-qr-code";

import { FlashApiError, type PaymentAttempt, createQrPayment, getOrderPayment } from "../../../lib/flash-api";
import { type AuctionBid, type LiveAuction, type MyAuctionResult, livePublic } from "../../../lib/live-api";

const bs = (n: number) => `Bs ${n.toFixed(2)}`;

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
  if (paid) return <p className="rounded-xl bg-emerald-50 p-3 font-bold text-emerald-800">¡Pago recibido! Tu pedido #{result.orderNumber} está confirmado. Pasa a recogerlo.</p>;
  if (result.outcome === "UNPAID") return <p className="rounded-xl bg-amber-50 p-3 text-sm">El plazo de pago venció. Comunícate con el negocio.</p>;
  return (
    <div className="space-y-2 rounded-xl border-2 border-red-500 p-3">
      <p className="text-lg font-black">¡Ganaste con {bs(result.amount ?? 0)}!</p>
      {result.paymentDeadline && <p className="text-sm">Paga antes de las {new Date(result.paymentDeadline).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" })} para quedarte con el producto (pedido #{result.orderNumber}, retiro en el local).</p>}
      {payment?.qrPayload ? (
        <div className="flex justify-center rounded-xl bg-white p-3">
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
          className="w-full rounded-xl bg-red-600 py-3 font-bold text-white"
          onClick={() => {
            setError(null);
            createQrPayment(token).then((r) => setPayment(r.payment), (e: unknown) => setError(e instanceof Error ? e.message : "No se pudo generar el QR."));
          }}
        >
          Pagar con QR
        </button>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

/** R5b: the auction of the live session: countdown from the server clock, bids and the result. */
export default function LiveAuctionBox({ sessionId, menuHref }: { sessionId: string; menuHref: string }) {
  const [auction, setAuction] = useState<LiveAuction | null>(null);
  const [bids, setBids] = useState<AuctionBid[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [mine, setMine] = useState<MyAuctionResult | null>(null);
  const [amount, setAmount] = useState("");
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () =>
      livePublic.auction(sessionId).then((r) => {
        if (!alive) return;
        if (r.auction) setOffset(Date.parse(r.auction.serverNow) - Date.now());
        setAuction(r.auction);
        setBids(r.bids);
      }, () => undefined);
    void load();
    const t = setInterval(() => void load(), 1500);
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => {
      alive = false;
      clearInterval(t);
      clearInterval(clock);
    };
  }, [sessionId]);

  const closedId = auction?.status === "CLOSED" && auction.outcome !== "NO_BIDS" ? auction.id : null;
  useEffect(() => {
    if (!closedId) return;
    let alive = true;
    livePublic.me(closedId).then((r) => alive && setMine(r), () => alive && setMine({ won: false }));
    return () => {
      alive = false;
    };
  }, [closedId]);

  if (!auction) return null;
  const remaining = auction.endsAt ? Math.max(0, Math.ceil((Date.parse(auction.endsAt) - (now + offset)) / 1000)) : 0;
  const running = auction.status === "RUNNING" && remaining > 0;
  async function bid(value: number) {
    setNotice(null);
    try {
      await livePublic.bid(auction!.id, value);
      setAmount("");
      setNotice(`Pujaste ${bs(value)}.`);
    } catch (err) {
      if (err instanceof FlashApiError && err.status === 401) setNeedLogin(true);
      else setNotice(err instanceof Error ? err.message : "No se pudo registrar la puja.");
    }
  }
  const step = auction.minIncrement;
  const quick = [auction.nextMinimumBid, auction.nextMinimumBid + step, auction.nextMinimumBid + 2 * step];

  return (
    <section className="space-y-3 rounded-2xl border-2 border-red-500 bg-white p-4" aria-label="Subasta">
      <div className="flex items-center gap-3">
        {auction.product.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
          <img src={auction.product.imageUrl} alt={auction.product.name} className="h-16 w-16 rounded-xl object-contain" />
        )}
        <div className="flex-1">
          <p className="text-xs font-black uppercase tracking-wide text-red-600">Subasta {running ? "en curso" : "cerrada"}</p>
          <p className="font-bold">{auction.product.name}</p>
        </div>
        {running && (
          <span className={`rounded-xl px-3 py-2 text-xl font-black tabular-nums ${remaining <= 15 ? "bg-red-600 text-white" : "bg-zinc-100"}`} aria-label="Tiempo restante">
            {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}
          </span>
        )}
      </div>
      <p className="text-sm">
        {auction.currentPrice != null ? <>Puja actual <b className="text-lg text-red-600">{bs(auction.currentPrice)}</b> · {auction.bidCount} pujas</> : <>Precio base <b className="text-lg">{bs(auction.startPrice)}</b> · sin pujas todavía</>}
      </p>

      {running ? (
        needLogin ? (
          <p className="text-sm">Para pujar, ingresa con tu teléfono en <a className="font-bold underline" href={menuHref}>«Mis pedidos»</a> y vuelve aquí.</p>
        ) : (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2">
              {quick.map((v) => (
                <button key={v} type="button" className="rounded-xl bg-red-600 py-2 text-sm font-black text-white" onClick={() => void bid(v)}>{bs(v)}</button>
              ))}
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void bid(Number(amount)); }}>
              <input className="min-w-0 flex-1 rounded-xl border border-zinc-300 px-3 py-2 text-sm" type="number" step="0.5" min={auction.nextMinimumBid} aria-label="Tu puja" placeholder={`Mínimo ${bs(auction.nextMinimumBid)}`} value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button type="submit" className="rounded-xl border border-zinc-300 px-4 text-sm font-bold">Pujar</button>
            </form>
          </div>
        )
      ) : auction.outcome === "NO_BIDS" ? (
        <p className="text-sm">Terminó sin pujas.</p>
      ) : mine?.won ? (
        <WinnerPayment result={mine} />
      ) : (
        <p className="text-sm">Ganó <b>{auction.winnerName ?? "—"}</b> con {auction.currentPrice != null ? bs(auction.currentPrice) : "—"}.</p>
      )}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {bids.length > 0 && (
        <ol className="space-y-0.5 text-xs text-zinc-600">
          {bids.map((b) => <li key={b.id}>{b.bidder} · {bs(b.amount)}</li>)}
        </ol>
      )}
    </section>
  );
}
