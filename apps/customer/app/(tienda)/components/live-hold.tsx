"use client";

import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { type ShippingCity, chooseHoldShipping, getOrderPayment, getShipment, getShippingOptions, isPaymentInReview } from "../../../lib/flash-api";
import { validShipDocument } from "../../../lib/ship-choice";
import { type LiveHold, type LiveProduct, type LiveVariant, livePublic } from "../../../lib/live-api";
import { formatMoney } from "../../../lib/money";
import { PERSON_KEY, SAVED_CI_KEY } from "../../../lib/buyer-device";
import { Icon } from "./fp-icons";
import LiveQrPayment from "./live-qr-payment";
import styles from "./live.module.css";

const HOLDER_KEY = "fp-live-holder";

/** The phone's own id for «Lo quiero»; the API keeps only its hash. */
function holderId() {
  let id = localStorage.getItem(HOLDER_KEY);
  if (!id) {
    id = crypto.randomUUID().replace(/-/g, "");
    localStorage.setItem(HOLDER_KEY, id);
  }
  return id;
}

function savedPerson(): { name: string; phone: string } {
  try {
    const v = JSON.parse(localStorage.getItem(PERSON_KEY) ?? "null") as { name?: unknown; phone?: unknown } | null;
    return { name: typeof v?.name === "string" ? v.name : "", phone: typeof v?.phone === "string" ? v.phone : "" };
  } catch {
    return { name: "", phone: "" };
  }
}

function savedCi() {
  try {
    const v = typeof window === "undefined" ? null : window.localStorage.getItem(SAVED_CI_KEY);
    return v && validShipDocument(v) ? v : "";
  } catch {
    return "";
  }
}

const clock =(ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** How long a paid or expired hold stays above a running auction. */
const RESULT_MS = 120_000;
const garments = (n: number) => (n === 1 ? "1 prenda" : `${n} prendas`);
const unique = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => Boolean(x)))];

/** For who paid just when the time ended: another payment would be a second charge. */
const paidAnyway = (orderNumber: number) => `Se venció el tiempo de tu apartado. Si ya pagaste, no pagues otra vez: escríbele a la tienda con tu pedido #${orderNumber}.`;

/**
 * Pays the hold order with the same QR flow as the store checkout. Design V5 `En vivo, pagar apartado con
 * envío` (R8Lon): when the store ships to other cities the customer first chooses pickup or shipping.
 */
function HoldPayment({ token, orderNumber, subtotal, count, onPaid, tenant, branch, store, over }: { over: boolean; token: string; orderNumber: number; subtotal: number; count: number; onPaid: () => void; tenant: string; branch: string; store: string }) {
  const [cities, setCities] = useState<ShippingCity[]>([]);
  const [mode, setMode] = useState<"PICKUP" | "SHIP">("PICKUP");
  // Once there is a QR for a total, the delivery no longer changes.
  const [locked, setLocked] = useState(false);
  // What the order already carries when the page is opened again after its QR was made.
  const [reviewing, setReviewing] = useState(false);
  const [kept, setKept] = useState(false);
  const [shipped, setShipped] = useState<{ name: string; price: number; eta: string } | null>(null);
  const [load, setLoad] = useState<"LOADING" | "READY" | "FAILED">("LOADING");
  const [attempt, setAttempt] = useState(0);
  const [city, setCity] = useState("");
  // The ID card from the last shipped hold on this device, so a repeat buyer does not type it again.
  // This panel only opens after a hold in the browser, never in the server render.
  const [document, setDocument] = useState(savedCi);
  const [remembered, setRemembered] = useState(() => savedCi() !== "");
  useEffect(() => {
    const c = new AbortController();
    Promise.all([getShippingOptions(tenant, branch, c.signal), getOrderPayment(token), getShipment(token, c.signal)]).then(([options, paid, sent]) => {
      if (c.signal.aborted) return;
      setCities(options.cities);
      setReviewing(isPaymentInReview(paid.payment));
      // Same rule as the API: a QR that never reached the buyer does not fix the delivery.
      if (paid.payment && (paid.payment.providerPaymentId || ["CREATED", "AWAITING_CONFIRMATION", "REVIEW_REQUIRED", "PAID"].includes(paid.payment.status))) {
        setLocked(true);
        setKept(true);
        if (sent.shipment) setShipped({ name: sent.shipment.city.name, price: sent.shipment.price, eta: sent.shipment.eta });
      }
      setLoad("READY");
    }, () => { if (!c.signal.aborted) setLoad("FAILED"); });
    return () => c.abort();
  }, [tenant, branch, token, attempt]);
  const shipCity = mode === "SHIP" ? cities.find((c) => c.code === city) ?? null : null;
  const total = subtotal + (shipped?.price ?? shipCity?.price ?? 0);
  const ready = locked || mode === "PICKUP" || Boolean(shipCity && validShipDocument(document));
  const chooseDelivery = async () => {
    if (!cities.length || locked) return;
    const ci = document.trim().toUpperCase().replace(/\s+/g, " ");
    await chooseHoldShipping(token, mode === "SHIP" ? { mode, city, document: ci } : { mode: "PICKUP" });
    if (mode === "SHIP") try { window.localStorage.setItem(SAVED_CI_KEY, ci); } catch { /* storage blocked */ }
  };
  if (load === "LOADING") return <p className={styles.holdNote} role="status">Preparando el pago…</p>;
  if (load === "FAILED") return (
    <>
      <p role="alert" className={styles.auctionError}>No pudimos cargar cómo recibes tu pedido. Revisa tu conexión e intenta de nuevo.</p>
      <div className={styles.payBar}><button type="button" className={styles.bid} onClick={() => { setLoad("LOADING"); setAttempt((n) => n + 1); }}>Reintentar</button></div>
    </>
  );
  return (
    <>
      {shipped && (
        <p className={styles.holdShipSummary}>{garments(count)} {count === 1 ? "apartada" : "apartadas"}, {formatMoney(subtotal)}. Envío a {shipped.name}, {formatMoney(shipped.price)}. Llega en {shipped.eta}.</p>
      )}
      {kept && !shipped && cities.length > 0 && (
        <p className={styles.holdShipSummary}>{garments(count)} {count === 1 ? "apartada" : "apartadas"}, {formatMoney(subtotal)}. Retiro en la tienda.</p>
      )}
      {!kept && cities.length > 0 && (
        <fieldset className={styles.holdShip} disabled={locked}>
          <legend>¿Cómo lo recibes?</legend>
          <p className={styles.holdShipSummary}>{garments(count)} {count === 1 ? "apartada" : "apartadas"}, {formatMoney(subtotal)}</p>
          <label className={mode === "PICKUP" ? styles.holdShipOn : undefined}>
            <input type="radio" name="hold-ship" checked={mode === "PICKUP"} onChange={() => setMode("PICKUP")} />
            <span><strong>Retiro en la tienda</strong><small>{store}</small></span>
          </label>
          <label className={mode === "SHIP" ? styles.holdShipOn : undefined}>
            <input type="radio" name="hold-ship" checked={mode === "SHIP"} onChange={() => setMode("SHIP")} />
            <span><strong>Envío a otra ciudad</strong><small>Por encomienda, pagas todo ahora</small></span>
          </label>
          {mode === "SHIP" && (
            <div className={styles.holdShipFields}>
              {/* Design V5 UX v2 «En vivo, pagar apartado con envío v2» (KcN78): cities as buttons with their price. */}
              <div role="group" aria-labelledby="hold-city-title" className={styles.holdCities}>
                <span id="hold-city-title" className={styles.holdCitiesTitle}>¿A qué ciudad?</span>
                {cities.slice(0, cities.length > 4 ? 3 : 4).map((c) => (
                  <label key={c.code} className={city === c.code ? styles.holdCityOn : undefined}>
                    <input type="radio" name="hold-city" value={c.code} checked={city === c.code} onChange={() => setCity(c.code)} />
                    <span>{c.name}</span><small>{formatMoney(c.price)}</small>
                  </label>
                ))}
                {cities.length > 4 && (
                  <select aria-label="Más ciudades" value={cities.slice(3).some((c) => c.code === city) ? city : ""}
                    className={cities.slice(3).some((c) => c.code === city) ? styles.holdCityOn : undefined} onChange={(e) => e.target.value && setCity(e.target.value)}>
                    <option value="">Más ciudades</option>
                    {cities.slice(3).map((c) => <option key={c.code} value={c.code}>{c.name}, {formatMoney(c.price)}</option>)}
                  </select>
                )}
              </div>
              {shipCity && <p className={styles.holdShipSummary}>Llega en {shipCity.eta} a la oficina de la empresa de encomiendas en {shipCity.name}.</p>}
              <label htmlFor="hold-ci">Carnet de identidad (CI)</label>
              <input id="hold-ci" value={document} placeholder="Ej.: 6543210 LP" autoComplete="off" onChange={(e) => { setDocument(e.target.value); setRemembered(false); }}
                aria-invalid={Boolean(document && !validShipDocument(document))} aria-describedby="hold-ci-help" />
              <p id="hold-ci-help" className={remembered ? styles.holdNoteOk : styles.holdNote}>{remembered ? "Guardado de tu compra anterior. " : ""}Lo pide la empresa al entregarte el paquete.</p>
              <p className={styles.holdNote}>Usamos tu nombre y celular del apartado. Recoges con tu carnet.</p>
            </div>
          )}
        </fieldset>
      )}
      <LiveQrPayment token={token} orderNumber={orderNumber} store={store} amount={total} disabled={!ready} prepare={chooseDelivery} onQr={() => setLocked(true)} onPaid={onPaid}
        over={over ? paidAnyway(orderNumber) : null} reviewing={reviewing} />
    </>
  );
}

async function placeHold(sessionId: string, productId: string, person: { name: string; phone: string }) {
  const r = await livePublic.hold(sessionId, { productId, name: person.name, phone: person.phone, holder: holderId() });
  try { localStorage.setItem(PERSON_KEY, JSON.stringify(person)); } catch { /* storage blocked */ }
  return r.hold;
}

/** T6 «En vivo, Lo quiero» (H545Uz, yYaJN): the garment on screen, its sizes and one button. */
function PinnedCard({ pinned, minutes, onWant }: { pinned: LiveProduct; minutes: number; onWant: (size: string | null) => Promise<void> }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const variants = pinned.variants ?? [];
  const sizes = unique(variants.map((v) => v.size));
  const free = (s: string) => variants.some((v) => v.size === s && v.available);
  const size = picked && free(picked) ? picked : sizes.find(free) ?? null;
  const out = sizes.filter((s) => !free(s));
  const options = variants.filter((v) => v.available && (!size || v.size === size));
  const canHold = pinned.available && (!variants.length || options.length > 0);
  const prices = options.map((v) => v.price).filter((p): p is number => p != null);
  const price = prices.length ? Math.min(...prices) : pinned.price;
  // Only when the store counts every one of them.
  const stock = options.length && options.every((v) => v.left != null) ? options.reduce((n, v) => n + v.left!, 0) : null;

  async function want() {
    setError(null);
    setBusy(true);
    try {
      await onWant(size);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo apartar. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={styles.auctionTop}>
        {pinned.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
          <img src={pinned.imageUrl} alt="" />
        )}
        <div className={styles.auctionText}>
          <span className={styles.cardKind}>En pantalla ahora</span>
          <p className={styles.auctionName}>{pinned.name}</p>
          <p className={styles.pinnedPrice}>
            {price != null && <b>{prices.some((p) => p !== price) ? "Desde " : ""}{formatMoney(price, pinned.currency)}</b>}
            {canHold && stock != null && <span>{stock === 1 ? "Queda 1" : `Quedan ${stock}`}{size ? ` en talla ${size}` : ""}</span>}
          </p>
        </div>
      </div>
      {canHold ? (
        <>
          {sizes.length > 0 && (
            <div className={styles.pinnedSizes} role="group" aria-label="Talla">
              {sizes.map((s) => (
                <button key={s} type="button" aria-pressed={size === s} aria-disabled={!free(s)} aria-label={free(s) ? s : `${s}, agotada`} onClick={() => free(s) && setPicked(s)}>{s}</button>
              ))}
            </div>
          )}
          <button type="button" className={styles.bid} disabled={busy} onClick={() => void want()}>{busy ? "Apartando…" : size ? `Lo quiero, talla ${size}` : "Lo quiero"}</button>
          {error && <p role="alert" className={styles.auctionError}>{error}</p>}
          <p className={styles.holdNote}>{out.length === 1 ? `La ${out[0]} está agotada. ` : out.length > 1 ? `Agotadas: ${out.join(", ")}. ` : ""}Apartamos la tuya {minutes === 1 ? "1 minuto" : `${minutes} minutos`}.</p>
        </>
      ) : <p className={styles.auctionNote}>Esta prenda está agotada.</p>}
    </>
  );
}

/** Design V3 `En vivo, apartar` (Vodmi): size, colour, name and phone, then «Apartar por N min». */
function HoldSheet({ product, initialSize, minutes, sessionId, onClose, onHeld }: {
  product: LiveProduct;
  initialSize: string | null;
  minutes: number;
  sessionId: string;
  onClose: () => void;
  onHeld: (hold: LiveHold | null) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const variants: LiveVariant[] = product.variants ?? [];
  const sizes = unique(variants.map((v) => v.size));
  const colors = unique(variants.map((v) => v.color));
  const firstFree = variants.find((v) => v.available && (!initialSize || v.size === initialSize)) ?? variants.find((v) => v.available);
  const [size, setSize] = useState<string | null>(firstFree?.size ?? null);
  const [color, setColor] = useState<string | null>(firstFree?.color ?? null);
  const [person, setPerson] = useState(savedPerson);
  const [known] = useState(() => Boolean(savedPerson().phone));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const match = (s: string | null, c: string | null) =>
    variants.find((v) => (sizes.length === 0 || v.size === s) && (colors.length === 0 || v.color === c));
  const chosen = variants.length ? match(size, color) : undefined;
  const price = chosen?.price ?? product.price ?? 0;
  const soldOutSizes = sizes.filter((s) => !match(s, color)?.available);
  const ready = variants.length === 0 || Boolean(chosen?.available);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      onHeld(await placeHold(sessionId, chosen?.id ?? product.id, person));
      ref.current?.close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo apartar. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className={styles.holdSheet} aria-labelledby="hold-title" onClose={onClose}>
      <form onSubmit={submit} className={styles.holdForm}>
        <div className={styles.holdHead}>
          {product.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
            <img src={product.imageUrl} alt="" />
          ) : <span aria-hidden="true" />}
          <div>
            <h2 id="hold-title">{product.name}</h2>
            <p>{formatMoney(price, product.currency)}</p>
          </div>
          <button type="button" className={styles.holdClose} aria-label="Cerrar" onClick={() => ref.current?.close()}><Icon name="close" size={20} /></button>
        </div>

        {sizes.length > 0 && (
          <fieldset className={styles.holdGroup}>
            <legend>Talla: {size ?? "elige una"}</legend>
            <div className={styles.holdSizes}>
              {sizes.map((s) => {
                const out = soldOutSizes.includes(s);
                return (
                  <button key={s} type="button" aria-pressed={size === s} aria-disabled={out} aria-label={out ? `${s}, agotada` : s}
                    className={out ? styles.holdSizeOut : undefined}
                    onClick={() => !out && setSize(s)}>
                    {s}
                  </button>
                );
              })}
            </div>
            {(chosen?.left != null && chosen.available) || soldOutSizes.length > 0 ? (
              <p className={styles.cardHelp}>
                {chosen?.left != null && chosen.available ? `Quedan ${chosen.left} en talla ${size}. ` : ""}
                {soldOutSizes.length === 1 ? `La ${soldOutSizes[0]} está agotada.` : soldOutSizes.length > 1 ? `Agotadas: ${soldOutSizes.join(", ")}.` : ""}
              </p>
            ) : null}
          </fieldset>
        )}

        {colors.length > 0 && (
          <fieldset className={styles.holdGroup}>
            <legend>Color: {color ?? "elige uno"}</legend>
            <div className={styles.holdColors}>
              {colors.map((c) => {
                const hex = variants.find((v) => v.color === c)?.colorHex ?? "#D9DCE1";
                return (
                  <button key={c} type="button" aria-pressed={color === c} aria-label={c} onClick={() => setColor(c)}>
                    <span style={{ background: hex }} />
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        <fieldset className={styles.holdGroup}>
          <legend>Tus datos</legend>
          <label className={styles.holdField}>
            <span>Nombre</span>
            <input required autoComplete="name" maxLength={80} value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
          </label>
          <label className={styles.holdField}>
            <span>Celular</span>
            <input required type="tel" inputMode="tel" autoComplete="tel" maxLength={16} placeholder="70123456" value={person.phone} onChange={(e) => setPerson({ ...person, phone: e.target.value })} />
          </label>
          {!known && <p className={styles.cardHelp}>Solo la primera vez. Quedan guardados en este teléfono.</p>}
        </fieldset>

        {error && <p role="alert" className={styles.auctionError}>{error}</p>}
        <button type="submit" className={styles.bid} disabled={busy || !ready}>{busy ? "Apartando…" : `Apartar por ${minutes} min`}</button>
        <p className={styles.holdNote}>Si no pagas en {minutes} minutos, la prenda vuelve a estar disponible.</p>
      </form>
    </dialog>
  );
}

/**
 * V3 «Lo quiero» (designs tN3UO, BZk94, lLy2s): the pinned garment with «Lo quiero», then the customer's
 * hold with its countdown and payment, or the notice that it expired.
 */
export default function LiveHoldBox({ sessionId, pinned, tenant, branch, store, auctionFirst }: { sessionId: string; pinned: LiveProduct | undefined; tenant: string; branch: string; store: string; /** T6: one card at a time; only a hold waiting for payment stays beside an auction. */ auctionFirst: boolean }) {
  const [hold, setHold] = useState<LiveHold | null>(null);
  const [minutes, setMinutes] = useState(10);
  const [sheet, setSheet] = useState<{ size: string | null } | null>(null);
  const box = useRef<HTMLElement>(null);
  const [paid, setPaid] = useState(false);
  // How the buyer's own hold ended stays in sight for a while, also during an auction.
  const wasHeld = useRef(false);
  const [justEnded, setJustEnded] = useState(false);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const apply = useCallback((r: { holdMinutes: number; hold: LiveHold | null }) => {
    setMinutes(r.holdMinutes);
    setHold(r.hold);
    const isHeld = r.hold?.status === "HELD";
    if (wasHeld.current && !isHeld) setJustEnded(true);
    else if (isHeld) setJustEnded(false);
    wasHeld.current = isHeld;
    if (r.hold) setOffset(new Date(r.hold.serverNow).getTime() - Date.now());
  }, []);
  const load = useCallback(() => {
    livePublic.myHold(sessionId, holderId()).then(apply, () => undefined);
  }, [sessionId, apply]);
  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]);
  const held = hold?.status === "HELD";
  useEffect(() => {
    if (!justEnded) return;
    const t = setTimeout(() => setJustEnded(false), RESULT_MS);
    return () => clearTimeout(t);
  }, [justEnded]);
  useEffect(() => {
    if (!held) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [held]);
  const onPaid = useCallback(() => {
    setPaid(true);
    load();
  }, [load]);

  const left = held ? new Date(hold.deadline).getTime() - (now + offset) : 0;
  const canHold = Boolean(pinned?.available) && (pinned?.variants?.length ? pinned.variants.some((v) => v.available) : true);
  const first = hold?.items[0];
  const rest = hold?.items.slice(1) ?? [];
  // The garment as the design shows it: name, then «talla, color» on its own line.
  const describe = (productId: string | undefined, fallback: string) => {
    const v = pinned?.variants?.find((x) => x.id === productId);
    return v ? { name: pinned!.name, variant: [v.size && `Talla ${v.size}`, v.color].filter(Boolean).join(", "), image: pinned!.imageUrl } : { name: fallback, variant: "", image: pinned?.id === productId ? pinned?.imageUrl ?? null : null };
  };
  const firstView = describe(first?.productId, first?.name ?? "");
  // «Apartar otra vez» only while the same garment is still pinned; otherwise show the new one.
  const stillPinned = Boolean(first && (pinned?.id === first.productId || pinned?.variants?.some((v) => v.id === first.productId)));

  const takeHold = useCallback((h: LiveHold | null) => {
    setPaid(false);
    setJustEnded(false);
    wasHeld.current = h?.status === "HELD";
    setHold(h);
    if (h) setOffset(new Date(h.serverNow).getTime() - Date.now());
  }, []);
  // Name and phone are asked once; the colour, when there is more than one, is chosen in the sheet.
  async function want(size: string | null) {
    const person = savedPerson();
    const options = (pinned!.variants ?? []).filter((v) => v.available && (!size || v.size === size));
    if (!person.name || !person.phone || options.length > 1) return setSheet({ size });
    takeHold(await placeHold(sessionId, options[0]?.id ?? pinned!.id, person));
  }

  let card: ReactNode = null;
  // The buyer's own hold, not just the garment on screen.
  let own = false;
  if (hold && hold.status === "HELD") {
    card = (
      <>
        <span className={styles.holdTag} role="status">Apartada para ti</span>
        <div className={styles.auctionTop}>
          {firstView.image && (
            // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
            <img src={firstView.image} alt="" />
          )}
          <div className={styles.auctionText}>
            <p className={styles.auctionName}>{firstView.name}</p>
            <p className={styles.auctionPrice}>{firstView.variant} <b>{formatMoney(first?.price ?? 0)}</b></p>
          </div>
          <p className={`${styles.timer} ${styles.holdTimer}`} role="timer" aria-label={`Quedan ${clock(left)} para pagar`}>
            <b>{left > 0 ? clock(left) : "0:00"}</b><span>para pagar</span>
          </p>
        </div>
        {rest.length > 0 && (
          <p className={styles.holdMore}>También apartaste: {rest.map((i) => `${i.name}, ${formatMoney(i.price)}`).join("; ")}</p>
        )}
        {hold.trackingToken && <HoldPayment key={hold.trackingToken} token={hold.trackingToken} orderNumber={hold.orderNumber} over={left <= 0} subtotal={hold.items.reduce((n, i) => n + i.price, 0)} count={hold.items.length} onPaid={onPaid} tenant={tenant} branch={branch} store={store} />}
      </>
    );
  } else if (paid || hold?.status === "PAID" || hold?.status === "CONFIRMED") {
    own = true;
    card = <p className={styles.winOk} role="status">¡Listo! Tu pedido #{hold?.orderNumber} está confirmado. Recoges en la tienda o coordinas la entrega.</p>;
  } else if (hold?.status === "EXPIRED" && pinned && stillPinned) {
    own = true;
    card = (
      <>
        <span className={`${styles.holdTag} ${styles.holdTagOff}`}>Se venció tu apartado</span>
        <div className={styles.auctionTop}>
          {firstView.image && (
            // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
            <img src={firstView.image} alt="" />
          )}
          <div className={styles.auctionText}>
            <p className={styles.auctionName}>{firstView.name || pinned.name}</p>
            <p className={styles.auctionPrice}>{firstView.variant} <b>{formatMoney(first?.price ?? pinned.price ?? 0)}</b></p>
          </div>
          <p className={styles.timer}><b>Vencido</b></p>
        </div>
        <p className={styles.holdMore}>{canHold ? "La prenda volvió a estar disponible: puedes apartarla otra vez." : "La prenda ya se agotó."} Si ya pagaste, no pagues otra vez: escríbele a la tienda con tu pedido #{hold.orderNumber}.</p>
        {canHold && <button type="button" className={styles.bid} onClick={() => setSheet({ size: pinned.variants?.find((v) => v.id === first?.productId)?.size ?? null })}>Apartar otra vez</button>}
      </>
    );
  } else if (pinned) {
    card = <PinnedCard key={pinned.id} pinned={pinned} minutes={minutes} onWant={want} />;
  }

  // Closing the sheet puts the focus back on the card: its button was disabled when the sheet opened.
  const closeSheet = () => {
    setSheet(null);
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`.${styles.bid}`)?.focus());
  };

  // An auction that starts while the buyer fills the sheet does not close it.
  if (!card || (auctionFirst && !held && !sheet && !(own && justEnded))) return null;
  return (
    <section ref={box} className={`${styles.auction} ${styles.hold}`} aria-label="Prenda del vivo">
      {card}
      {sheet && pinned && (
        <HoldSheet product={pinned} initialSize={sheet.size} minutes={minutes} sessionId={sessionId} onClose={closeSheet} onHeld={takeHold} />
      )}
    </section>
  );
}
