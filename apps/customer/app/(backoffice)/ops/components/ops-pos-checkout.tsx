"use client";

import { useEffect, useRef, useState } from "react";

import { confirmOperationalCashPayment, type CreatedOrder, type FlashCart, type FlashCartItem, type OrderPaymentResponse } from "../../../../lib/flash-api";
import { askConfirm } from "../../../_shared/confirm-dialog";
import { formatMoney } from "../../../../lib/money";
import { posCatalog, posCheckout, posCurrent, posItem, posNew, posPayment, posQr, type PosCatalog, type PosProduct } from "../../../../lib/ops-pos-api";
import OpsCashDialog from "./ops-cash-dialog";
import { splitVariant } from "./ops-order-view";
import ProductPhoto from "./ops-product-photo";
import OpsQrDialog, { type QrState } from "./ops-qr-dialog";
import { usePhoneCover } from "./use-phone-cover";
import OpsSizeDialog, { soldOut, Stepper, type Rice } from "./ops-size-dialog";
import { NavIcon } from "./ops-strip";
import { OpsSaleDone } from "./sale-receipt";
import s from "./ops-caja.module.css";

const money = (value: number) => formatMoney(value, "BOB");
const message = (error: unknown) => error instanceof Error ? error.message : "No se pudo completar. Verifica el estado antes de intentarlo de nuevo.";
const POLL_ERROR = "No pudimos consultar el pago. Lo intentamos de nuevo en unos segundos.";
const plural = (count: number) => `${count} ${count === 1 ? "producto" : "productos"}`;
const RICE: Record<string, string> = { WHITE: "Arroz blanco", CHAUFA: "Arroz chaufa" };

/** The sale modes the business offers: only shops that serve on the premises get «Consumo en local». */
export function posModes(dineIn: boolean): ("DINE_IN" | "TAKEAWAY")[] { return dineIn ? ["DINE_IN", "TAKEAWAY"] : ["TAKEAWAY"]; }

/**
 * T7 «Caja, nueva venta» (BjLxS, F8HSo, LJQzT). The sale is a draft of the person who sells; collecting it
 * creates the order and then registers the payment. If the payment does not finish, the order stays in
 * «Por cobrar» and nothing is charged twice: each order keeps one cash key.
 */
export default function OpsPosCheckout({ onComplete, cashier, dineIn = false, canSetUp = false, canCash, canQr }: {
  onComplete: () => Promise<void>; cashier: string; dineIn?: boolean; canSetUp?: boolean; canCash: boolean; canQr: boolean;
}) {
  const modes = posModes(dineIn);
  const [catalog, setCatalog] = useState<PosCatalog | null>(null);
  const [cart, setCart] = useState<FlashCart | null>(null);
  /** The sale being collected, or the last one left without paying. */
  const [order, showOrder] = useState<CreatedOrder | null>(null);
  // Read by the actions, which run before the state is painted: a new sale never collects the previous one.
  const target = useRef<CreatedOrder | null>(null);
  const setOrder = (value: CreatedOrder | null) => { target.current = value; showOrder(value); };
  const [payment, setPayment] = useState<OrderPaymentResponse | null>(null);
  const [change, setChange] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const [dialog, setDialog] = useState<"CASH" | "QR" | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [qrError, setQrError] = useState("");
  const [needsPhone, setNeedsPhone] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [selection, setSelection] = useState<PosProduct | null>(null);
  const [mode, setMode] = useState(modes[0]);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [notesOpen, setNotesOpen] = useState(false);
  const lock = useRef(false), polling = useRef(false), mounted = useRef(true);
  const creationKey = useRef<string | null>(null), cashKey = useRef<string | null>(null);
  const doneTitle = useRef<HTMLHeadingElement>(null);
  const saleRef = useRef<HTMLElement>(null), saleTitle = useRef<HTMLHeadingElement>(null), seeSale = useRef<HTMLButtonElement>(null);
  function closeSale() { setCartOpen(false); requestAnimationFrame(() => seeSale.current?.focus()); }
  usePhoneCover(saleRef, cartOpen && !done, closeSale);
  useEffect(() => { if (cartOpen) saleTitle.current?.focus(); }, [cartOpen]);
  // The poll and its answers read what the person is looking at now, not when they were asked.
  const collecting = useRef(false);
  useEffect(() => { collecting.current = dialog !== null; }, [dialog]);

  const paid = payment?.order.paymentStatus === "PAID" || order?.paymentStatus === "PAID";
  const orderId = order?.id;

  async function read() {
    const [products, current] = await Promise.all([posCatalog(), posCurrent()]);
    if (!mounted.current) return;
    setCatalog(products);
    const open = current.order && current.order.paymentStatus !== "PAID" && current.order.status !== "CANCELLED" ? current.order : null;
    setOrder(open);
    setCart(!current.order && current.cart?.status === "OPEN" ? current.cart : null);
  }
  useEffect(() => {
    mounted.current = true;
    read().catch((e) => { if (mounted.current) setError(message(e)); }).finally(() => { if (mounted.current) setLoading(false); });
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!orderId || paid) return;
    let active = true;
    const check = async () => {
      if (polling.current) return;
      polling.current = true;
      try {
        const result = await posPayment(orderId);
        if (!active) return;
        setPayment(result); setNow(Date.now()); setQrError((text) => text === POLL_ERROR ? "" : text);
        if (result.order.paymentStatus === "PAID") {
          if (collecting.current) { setDialog(null); setDone(true); }
          await onComplete();
        }
      } catch { if (active && collecting.current) setQrError(POLL_ERROR); }
      finally { polling.current = false; }
    };
    void check();
    const timer = setInterval(() => void check(), 5000);
    return () => { active = false; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one poll per order; onComplete changes on every render
  }, [orderId, paid]);
  // The button that collected is gone: the result takes the focus.
  useEffect(() => { if (done) doneTitle.current?.focus(); }, [done]);

  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try { await action(); } catch (e) { if (mounted.current) setError(message(e)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }

  function startOver() {
    setOrder(null); setPayment(null); setCart(null); setChange(null); setDone(false); setDialog(null); setCartOpen(false);
    setName(""); setNotes(""); setNotesOpen(false); setQrError(""); setNeedsPhone(false); setError("");
    cashKey.current = null;
  }
  async function newDraft() {
    creationKey.current ??= crypto.randomUUID();
    const next = await posNew(creationKey.current);
    creationKey.current = null;
    return next;
  }
  async function add(choice: PosProduct, quantity: number, rice: Rice) {
    await run(async () => {
      const draft = cart ?? await newDraft();
      setCart(draft);
      setCart(await posItem(draft.token, "add", { productId: choice.id, quantity, riceChoice: rice }));
      setSelection(null);
    });
  }
  const setLine = (line: FlashCartItem, quantity: number) => run(async () => {
    if (!cart) return;
    setCart(await posItem(cart.token, quantity < 1 ? "remove" : "set", { productId: line.product.id, quantity, riceChoice: line.riceChoice }));
  });
  async function empty() {
    if (!(await askConfirm({ title: "¿Quitar todos los productos de esta venta?", ok: "Quitar todos", cancel: "Volver", danger: true }))) return;
    void run(async () => { setCart(await newDraft()); setCartOpen(false); });
  }

  /** Creates the order of the sale once; the server checks again its products and its total. */
  async function ensureOrder(): Promise<CreatedOrder> {
    if (target.current) return target.current;
    if (!cart) throw new Error("Agrega un producto para cobrar.");
    try {
      const created = await posCheckout({ cartToken: cart.token, orderType: mode, expectedTotal: cart.summary.total, expectedRevision: cart.revision, customerName: name.trim(), customerPhone: "", customerNotes: notes.trim() });
      cashKey.current = crypto.randomUUID();
      setOrder(created);
      return created;
    } catch (e) {
      // The price or the stock changed, or the answer was lost: show what the server has now.
      const current = await posCurrent().catch(() => null);
      if (current?.order && current.cart?.token === cart.token) { cashKey.current ??= crypto.randomUUID(); setOrder(current.order); return current.order; }
      if (current?.cart?.token === cart.token) setCart(current.cart);
      throw e;
    }
  }
  async function collectCash(amount: string, till: string) {
    const sale = await ensureOrder();
    cashKey.current ??= crypto.randomUUID();
    const result = await confirmOperationalCashPayment(sale.id, { cashReceivedAmount: amount, terminalReference: till }, cashKey.current);
    setPayment({ order: result.order, payment: result.payment });
    setChange(result.payment.cashChangeAmount ?? null);
    setDialog(null); setDone(true);
    await onComplete();
  }
  async function collectQr(phone: string) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setQrError("");
    try {
      const sale = await ensureOrder();
      const result = await posQr(sale.id, phone);
      setPayment({ order: result.order, payment: result.payment }); setNow(Date.now()); setNeedsPhone(false);
      await onComplete();
    } catch (e) {
      // BCP needs a phone and a counter sale has none: only then it is asked.
      if (/tel[eé]fono/i.test(message(e))) { setNeedsPhone(true); setQrError(phone ? message(e) : ""); }
      else setQrError(message(e));
    } finally { lock.current = false; setBusy(false); }
  }
  /** The sale left without paying is already in «Por cobrar»: this counter stops following it. */
  function forget() { setOrder(null); setPayment(null); cashKey.current = null; }
  function openQr() { setDialog("QR"); void collectQr(""); }
  /** Closing the window after the order exists leaves it to collect later and frees the counter. */
  function leave() {
    setDialog(null); setQrError(""); setNeedsPhone(false);
    if (order) { setCart(null); setCartOpen(false); setName(""); setNotes(""); setNotesOpen(false); void onComplete(); }
  }

  const products = catalog?.categories.flatMap((c) => c.products.map((p) => ({ ...p, categoryId: c.id, requiresRice: Boolean(c.requiresRice) }))) ?? [];
  const byId = new Map(products.map((p) => [p.id, p]));
  const childrenOf = (id: string) => products.filter((p) => p.presentationParentId === id && !p.garnishParentId);
  const term = search.trim().toLowerCase();
  const sold = products.filter((p) => !p.presentationParentId && !p.garnishParentId);
  const visible = sold.filter((p) => (!category || p.categoryId === category) && `${p.name} ${p.sku ?? ""}`.toLowerCase().includes(term));
  const categories = catalog?.categories.filter((c) => sold.some((p) => p.categoryId === c.id)) ?? [];
  const needsRice = (p: PosProduct) => byId.get(p.id)?.requiresRice ?? false;

  const items = cart?.items ?? [];
  const count = items.reduce((sum, line) => sum + line.quantity, 0);
  const missingSauces = cart?.summary.sauces?.missing ?? 0;
  const total = order ? order.totals.total : cart?.summary.total ?? 0;
  const orderCount = order ? order.items.reduce((sum, line) => sum + line.quantity, 0) : count;
  const blocked = busy || !items.length || missingSauces > 0;
  const attempt = payment?.payment?.method === "QR" ? payment.payment : null;
  const status = payment?.order.paymentStatus;
  const expired = attempt?.status === "EXPIRED" || (attempt?.status === "AWAITING_CONFIRMATION" && attempt.expiresAt !== null && new Date(attempt.expiresAt).getTime() <= now);
  const qrState: QrState = status === "REVIEW_REQUIRED" || attempt?.status === "REVIEW_REQUIRED" ? "REVIEW" : busy ? "CREATING"
    : attempt?.qrPayload && attempt.status === "AWAITING_CONFIRMATION" && !expired ? "WAITING" : expired ? "EXPIRED" : "FAILED";
  const describe = (p: (typeof products)[number]) => {
    if (soldOut(p)) return "Agotado";
    if (!p.hasPresentations) return p.availableQuantity != null ? (p.availableQuantity === 1 ? "Queda 1" : `Quedan ${p.availableQuantity}`) : "";
    const left = childrenOf(p.id).filter((c) => !soldOut(c));
    if (!left.length) return "Agotado";
    const labels = left.map((c) => c.presentationLabel ?? "");
    const sizes = [...new Set(labels.map((label) => /(?:^|, )[Tt]alla (.+)$/.exec(label)?.[1]).filter((v): v is string => Boolean(v)))];
    return sizes.length ? `${sizes.length === 1 ? "Talla" : "Tallas"} ${sizes.join(", ")}` : labels.filter(Boolean).join(", ");
  };

  if (done && order) return <OpsSaleDone key={order.id} titleRef={doneTitle} orderId={order.id} orderNumber={String(order.orderNumber)} total={order.totals.total} change={change} canSetUp={canSetUp} busy={busy} onNext={startOver} />;
  if (loading) return <p role="status" className={s.muted}>Cargando productos…</p>;

  return <section className={s.pos} aria-labelledby="pos-title">
    <h2 id="pos-title" className="sr-only">Nueva venta</h2>
    {error && !selection && <div role="alert" className={`${s.error} ${s.wide}`}><span>{error}</span><button type="button" className={s.secondary} disabled={busy} onClick={() => void run(async () => { await read(); await onComplete(); })}>Verificar estado</button></div>}
    {order && !dialog && <div className={`${s.pending} ${s.wide}`} role="status">
      <span>{paid ? `El pedido #${order.orderNumber} ya está pagado.` : `El pedido #${order.orderNumber} quedó por cobrar, ${money(order.totals.total)}.`}</span>
      {paid ? <button type="button" className={s.secondary} onClick={() => setDone(true)}>Ver el comprobante</button>
        : status === "REVIEW_REQUIRED" ? null : <>
          {canQr && <button type="button" className={s.secondary} disabled={busy} onClick={openQr}>Cobrar con QR</button>}
          {canCash && <button type="button" className={s.secondary} disabled={busy} onClick={() => setDialog("CASH")}>Cobrar en efectivo</button>}</>}
      <button type="button" className={s.link} onClick={forget}>Cerrar aviso</button>
    </div>}

    {catalog && <div className={s.catalog}>
      <div className={s.find}>
        <div className={s.searchBox}><NavIcon name="search" size={18} /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nombre o código" aria-label="Buscar producto por nombre o código" /></div>
        <div className={s.categories} role="group" aria-label="Categorías">
          <button type="button" aria-pressed={!category} onClick={() => setCategory("")}>Todo</button>
          {categories.map((c) => <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{c.name}</button>)}
        </div>
      </div>
      {visible.length === 0 && <p className={s.none}>{sold.length ? "Ningún producto coincide con tu búsqueda." : "Todavía no hay productos para vender. Agrégalos en Administración."}</p>}
      <div className={s.grid}>{visible.map((p) => {
        const text = describe(p), out = text === "Agotado";
        const prices = p.hasPresentations ? childrenOf(p.id).map((c) => c.price) : [];
        const from = prices.length && Math.min(...prices) !== Math.max(...prices);
        return <button key={p.id} type="button" className={s.product} disabled={busy || out} data-out={out || undefined}
          onClick={() => { setError(""); setSelection(p); }}>
          <span className={s.productPhoto}>{p.imageUrl
            // eslint-disable-next-line @next/next/no-img-element -- served by the API with its own size and cache
            ? <img src={p.imageUrl} alt="" loading="lazy" /> : <NavIcon name="bag" size={32} />}</span>
          <span className={s.productText}><strong>{p.name}</strong><span>{text}</span><b>{from ? "Desde " : ""}{money(from ? Math.min(...prices) : p.price)}</b></span>
        </button>;
      })}</div>
    </div>}

    {catalog && <aside ref={saleRef} className={s.cart} data-open={cartOpen || undefined} aria-label="Venta en mostrador">
      <div className={s.cartHead}>
        <button type="button" className={`${s.close} ${s.cartBack}`} onClick={closeSale} aria-label="Volver a los productos"><NavIcon name="back" /></button>
        <h3 ref={saleTitle} tabIndex={-1}>Venta en mostrador</h3>
        {items.length > 0 && <button type="button" className={s.link} disabled={busy} onClick={empty}>Vaciar</button>}
      </div>
      <div className={s.cartBody}>
        {!items.length && <p className={s.muted}>Elige los productos que lleva el cliente.</p>}
        {items.length > 0 && <ul className={s.cartLines}>{items.map((line) => {
          const product = byId.get(line.product.id);
          const text = splitVariant(line.product.name, product?.presentationLabel);
          const detail = [text.variant, line.riceChoice ? RICE[line.riceChoice] : null, line.includedQuantity ? `${line.includedQuantity} incluidas` : null].filter(Boolean).join(", ");
          return <li key={line.product.id + (line.riceChoice ?? "")}>
            <ProductPhoto src={product?.imageUrl ?? byId.get(product?.presentationParentId ?? "")?.imageUrl} size="m" />
            <div className={s.cartText}><strong>{text.name}</strong>{detail && <span>{detail}</span>}<b>{money(line.lineTotal)}</b></div>
            <Stepper name={line.product.name} value={line.quantity} min={0} max={product?.availableQuantity} disabled={busy} onChange={(quantity) => void setLine(line, quantity)} />
          </li>;
        })}</ul>}
        {missingSauces > 0 && <p className={s.error} role="status">Faltan {missingSauces} salsas incluidas. Elígelas en el catálogo.</p>}
        {items.length > 0 && modes.length > 1 && <label className={s.label}>Modalidad<select className={s.input} value={mode} disabled={busy} onChange={(event) => setMode(event.target.value as typeof mode)}><option value="DINE_IN">Consumo en local</option><option value="TAKEAWAY">Para llevar</option></select></label>}
        {items.length > 0 && (notesOpen ? <>
          <label className={s.label}>Nombre (opcional)<input className={s.input} maxLength={120} value={name} disabled={busy} autoFocus autoComplete="off" onChange={(event) => setName(event.target.value)} /></label>
          <label className={s.label}>Indicación (opcional)<input className={s.input} maxLength={500} value={notes} disabled={busy} autoComplete="off" onChange={(event) => setNotes(event.target.value)} /></label>
        </> : <button type="button" className={s.addNote} onClick={() => setNotesOpen(true)}><NavIcon name="plus" size={18} />Agregar nombre o indicación (opcional)</button>)}
      </div>
      <div className={s.cartFoot}>
        <p className={s.cartTotal}><span>Total, {plural(count)}</span><strong>{money(cart?.summary.total ?? 0)}</strong></p>
        <div className={s.cartActions}>
          {canQr && <button type="button" className={s.secondary} disabled={blocked} onClick={() => { forget(); openQr(); }}>Cobrar con QR</button>}
          {canCash && <button type="button" className={s.primary} disabled={blocked} onClick={() => { forget(); setDialog("CASH"); }}>Cobrar en efectivo</button>}
        </div>
      </div>
    </aside>}
    {count > 0 && !cartOpen && <div className={s.cartBar}><p><span>{plural(count)}</span><strong>{money(cart?.summary.total ?? 0)}</strong></p><button ref={seeSale} type="button" className={s.primary} onClick={() => setCartOpen(true)}>Ver la venta</button></div>}

    {selection && <OpsSizeDialog key={selection.id} product={selection} choices={childrenOf(selection.id)} rice={needsRice(selection)} busy={busy} error={error} onClose={() => { setSelection(null); setError(""); }} onAdd={(choice, quantity, rice) => void add(choice, quantity, rice)} />}
    {dialog === "CASH" && <OpsCashDialog cashier={cashier} total={total} subtitle={order ? `Pedido #${order.orderNumber}, ${plural(orderCount)}.` : `Venta en mostrador, ${plural(count)}.`}
      note={status === "AWAITING_CONFIRMATION" ? "Hay un QR pendiente. Al cobrar en efectivo, ese QR se anula." : undefined} onClose={leave} onConfirm={collectCash} />}
    {dialog === "QR" && <OpsQrDialog subtitle={order ? `Pedido #${order.orderNumber}, ${plural(orderCount)}.` : `Venta en mostrador, ${plural(count)}.`} total={total} state={qrState} payment={attempt} needsPhone={needsPhone} error={qrError} busy={busy}
      onRetry={(phone) => void collectQr(phone)} onCash={canCash && qrState !== "REVIEW" ? () => { setQrError(""); setNeedsPhone(false); setDialog("CASH"); } : null} onClose={leave} />}
  </section>;
}
