"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { FlashApiError, getDeliveryProblems, resolveDeliveryProblem, type DeliveryProblem } from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import OpsDeliveryRecovery from "./ops-delivery-recovery";
import { OrderLines } from "./ops-order-card";
import OpsOrderHistory from "./ops-order-history";
import { formatBoliviaTime, formatWait } from "./ops-order-view";
import { NavIcon } from "./ops-strip";
import w2 from "./ops-w2.module.css";
import board from "./ops-orders.module.css";
import s from "./ops-delivery-problems.module.css";

const POLL_MS = 5000;

const first = (name: string, fallback: string) => name.trim().split(/\s+/)[0] || fallback;
/** «a Ana», «al cliente». */
const to = (name: string) => (name.startsWith("el ") ? `al ${name.slice(3)}` : `a ${name}`);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const since = (iso: string, now: number) => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  return minutes ? `hace ${formatWait(minutes)}` : "hace un momento";
};

/** What happened and what to do (design/web/PLAN.md T7b). */
function words(p: DeliveryProblem, canUnlock = false) {
  const driver = first(p.driver.name, "el repartidor"), who = first(p.customer.name, "el cliente");
  const caller = p.driver.company ?? driver;
  const text: Record<DeliveryProblem["reason"], [string, string]> = {
    ADDRESS: [`${driver} no encuentra la dirección`, `Llama ${to(who)}, confirma la dirección y pásasela ${to(caller)}.`],
    NO_ANSWER: [`${who} no le contesta ${to(driver)}`, `Llama tú también ${to(who)} y dile ${to(caller)} qué hacer.`],
    REFUSED: [`${who} ya no quiere el pedido`, `Llama ${to(who)} para confirmarlo y dile ${to(caller)} qué hacer con el pedido.`],
    INCIDENT: [`${driver} tuvo un percance en el camino`, `Llama ${to(caller)} y avísale ${to(who)} si el pedido va a demorar.`],
    CODE_LOCKED: [`Se bloqueó el código de entrega`, p.driver.company
      ? `${driver} lo escribió mal 5 veces. Llama a ${p.driver.company}: esa empresa lo desbloquea.`
      : `${driver} lo escribió mal 5 veces. ${canUnlock ? "Desbloquéalo" : "Pide a administración o gerencia que lo desbloquee"} y ${who} lo vuelve a ver en su pedido.`],
  };
  const [title, advice] = text[p.reason] ?? [`${driver} tiene un problema con el pedido`, `Llama ${to(caller)} para saber qué pasó.`];
  // «…la dirección del pedido #105», «… con el pedido #105»: the band names the order once.
  const n = p.order.orderNumber;
  const band = p.reason === "ADDRESS" || p.reason === "CODE_LOCKED" ? `${title} del pedido #${n}` : p.reason === "REFUSED" ? `${who} ya no quiere el pedido #${n}` : `${title}, pedido #${n}`;
  return { driver, who, title: capital(title), advice, band: capital(band) };
}

/** Open notices of the branch, read again every 5 seconds. */
export function useDeliveryProblems(enabled: boolean) {
  const [problems, setProblems] = useState<DeliveryProblem[]>([]);
  const [failed, setFailed] = useState(false);
  // A read that started before a notice was resolved must not bring it back.
  const generation = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: number | undefined, misses = 0;
    async function read() {
      const started = generation.current;
      try {
        const result = await getDeliveryProblems(controller.signal);
        misses = 0;
        if (!controller.signal.aborted) {
          setFailed(false);
          if (started === generation.current) setProblems(result.problems);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        // An older API has no notices: nothing to show and nothing to ask again.
        if (error instanceof FlashApiError && error.status === 404) return;
        misses += 1;
        // One lost read is common; two in a row and the store must know it may be missing a notice.
        if (misses >= 2) setFailed(true);
      }
      if (!controller.signal.aborted) timer = window.setTimeout(read, POLL_MS);
    }
    void read();
    return () => { controller.abort(); if (timer !== undefined) window.clearTimeout(timer); };
  }, [enabled]);
  const remove = useCallback((id: string) => { generation.current += 1; setProblems((list) => list.filter((p) => p.id !== id)); }, []);
  return { problems: enabled ? problems : [], failed: enabled && failed, remove };
}

/** The oldest notice, above whatever section is open (Pencil FOR2n, uIZmL, VKXcd). */
export function DeliveryProblemBand({ problems, now, onOpen }: { problems: DeliveryProblem[]; now: number; onOpen: (id: string, opener: HTMLElement) => void }) {
  const p = problems[0];
  const text = p && words(p);
  // The live region is always on the page and only names the problem: the minutes in the band change and must not be read again.
  return <>
    <p role="status" className={s.spoken}>{text?.band}</p>
    {p && text && <div className={s.band}>
      <NavIcon name="warning" size={24} />
      <div className={s.text}>
        <p className={s.title}>{text.band}</p>
        <p className={s.sub}>{p.reason === "CODE_LOCKED" ? "Pasó" : "Avisó"} {since(p.reportedAt, now)}. Es para {p.customer.name.trim() || "el cliente"}<span className={s.where}>, en {p.customer.address}</span>.{problems.length > 1 ? ` Hay ${problems.length} pedidos con problemas.` : ""}</p>
      </div>
      <button type="button" className={s.open} aria-label={`Ver el problema del pedido #${p.order.orderNumber}`} onClick={(event) => onOpen(p.id, event.currentTarget)}><span>Ver el problema</span><NavIcon name="chevron" size={20} /></button>
    </div>}
  </>;
}

/** «Ops, problema abierto» (XSxVV, pnFIJ, oJ5Kz): who to call first, then the order. */
export function DeliveryProblemPanel({ problem: p, closed, now, canSeeMap, canResolve, canRecover, onClose, onResolved, onRecovered }: {
  problem: DeliveryProblem; /** It was closed while the panel was open. */ closed: boolean; now: number; canSeeMap: boolean; canResolve: boolean; canRecover: boolean; onClose: () => void; onResolved: (p: DeliveryProblem) => void;
  /** The code was unlocked or the delivery closed as returned; the message says which. */ onRecovered: (p: DeliveryProblem, message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Disabled while saving, the button loses the keyboard: a failure gives it back.
  const action = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (error && !busy) action.current?.focus(); }, [error, busy]);
  const { driver, who, title, advice } = words(p, canRecover && Boolean(p.deliveryId));
  // Closed by someone else while it asked: the question goes away with the focus inside, and the panel must keep it.
  const dialog = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (closed && !dialog.current?.contains(document.activeElement)) closeButton.current?.focus(); }, [closed]);
  const { order } = p;
  const dial = (phone: string) => phone.replace(/[^\d+]/g, "");

  async function resolve() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await resolveDeliveryProblem(p.id);
      onResolved(p);
    } catch (reason) {
      setBusy(false);
      setError(reason instanceof FlashApiError && reason.status >= 400 && reason.status < 500 && reason.status !== 408 && reason.status !== 429
        ? reason.message : "No pudimos marcarlo como resuelto. Revisa tu conexión e intenta otra vez.");
    }
  }

  return (
    <div
      className={w2.scrim}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") { onClose(); return; }
        if (event.key !== "Tab") return;
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]"));
        const start = items[0], end = items[items.length - 1];
        if (!start) return;
        if (event.shiftKey && document.activeElement === start) { event.preventDefault(); end.focus(); }
        else if (!event.shiftKey && document.activeElement === end) { event.preventDefault(); start.focus(); }
      }}
    >
      <section ref={dialog} className={w2.panel} role="dialog" aria-modal="true" aria-label={`Problema del pedido #${order.orderNumber}`}>
        <div className={board.panelHead}>
          <div>
            <h2 className={board.panelTitle}>Pedido #{order.orderNumber}</h2>
            <p className={board.panelSub}>{p.deliveryStatus === "ARRIVED" ? "En el destino" : "En camino"}. Pedido a las {formatBoliviaTime(order.createdAt)}, {since(order.createdAt, now)}.</p>
          </div>
          <button ref={closeButton} type="button" className={board.close} onClick={onClose} aria-label="Cerrar el pedido" autoFocus><NavIcon name="x" /></button>
        </div>
        <div className={s.notice}>
          <NavIcon name="warning" size={20} />
          <div><p className={s.noticeTitle}>{title}</p><p>{p.reason === "CODE_LOCKED" ? "Pasó" : "Avisó"} a las {formatBoliviaTime(p.reportedAt)}. {advice}{p.codeLocked && p.reason !== "CODE_LOCKED" ? " Además, el código de entrega está bloqueado." : ""}</p></div>
        </div>

        <p role="status" className={closed && !busy ? s.closed : s.spoken}>{closed && !busy ? "Este aviso ya se cerró: alguien lo resolvió o el envío terminó." : ""}</p>

        <section className={board.section} aria-labelledby="problem-customer">
          <h3 id="problem-customer" className={board.sectionTitle}>Cliente</h3>
          <div className={board.client}>
            <div><p className={board.clientName}>{p.customer.name}</p><p className={board.clientPhone}>{p.customer.phone}</p></div>
            {dial(p.customer.phone) && <a className={board.call} href={`tel:${dial(p.customer.phone)}`} aria-label={`Llamar ${to(who)}`}><NavIcon name="phone" size={18} />Llamar</a>}
          </div>
          <p className={board.address}><NavIcon name="pin" size={18} /><span>{p.customer.address}{p.customer.reference && <><br />{p.customer.reference}</>}</span></p>
        </section>

        <section className={board.section} aria-labelledby="problem-driver">
          <h3 id="problem-driver" className={board.sectionTitle}>Repartidor</h3>
          <div className={board.client}>
            <div><p className={board.clientName}>{p.driver.name}</p><p className={board.clientPhone}>{p.driver.phone ?? (p.driver.company ? `Trabaja con ${p.driver.company}` : "Sin celular registrado")}</p></div>
            {p.driver.phone && dial(p.driver.phone) && <a className={board.call} href={`tel:${dial(p.driver.phone)}`} aria-label={`Llamar ${to(driver)}`}><NavIcon name="phone" size={18} />Llamar</a>}
          </div>
        </section>

        <section className={board.section} aria-labelledby="problem-products">
          <h3 id="problem-products" className={board.sectionTitle}>Productos</h3>
          {/* A courier request carries a package, not products of the store. */}
          {order.items.length > 0 ? <OrderLines order={order} /> : <p className={board.address}><NavIcon name="package" size={18} /><span>{p.packageDescription ?? "Envío sin productos registrados"}</span></p>}
          {order.deliveryFee > 0 && <p className={board.row}><span>Envío</span><span>{formatMoney(order.deliveryFee, order.currency)}</span></p>}
          {order.discountTotal > 0 && <p className={board.row}><span>Descuento</span><span>−{formatMoney(order.discountTotal, order.currency)}</span></p>}
          <p className={board.total}><span>Total</span><strong>{formatMoney(order.total, order.currency)}</strong></p>
          {p.cashToCollect !== null && <p className={board.address}><NavIcon name="cash" size={18} /><span>{capital(driver)} cobra {formatMoney(p.cashToCollect, order.currency)} en efectivo al entregar.</span></p>}
        </section>

        <OpsOrderHistory order={order} revision={`${p.deliveryStatus}|${p.reason}|${p.reportedAt}`} />
        <div className={`${board.panelActions} ${s.actions}`}>
          {error && <p role="alert" className={board.notice} data-tone="alert"><NavIcon name="alert" size={20} /><span>{error}</span></p>}
          <OpsDeliveryRecovery problem={p} driver={driver} enabled={canRecover && !closed} disabled={busy} onDone={(message) => onRecovered(p, message)}>{(saving) => <>
          {canSeeMap && <a className={s.map} href="/tracking">Ver en el mapa</a>}
          {/* A locked code is not something to mark as solved: it is unlocked. */}
          {canResolve && (closed || p.reason !== "CODE_LOCKED") && <button ref={action} type="button" className={p.codeLocked && canRecover && p.deliveryId && !closed ? board.outline : board.main} disabled={busy || saving} aria-busy={busy} onClick={() => closed ? onClose() : void resolve()}>{busy ? "Guardando…" : closed ? "Cerrar" : "Ya lo resolví"}</button>}
          </>}</OpsDeliveryRecovery>
        </div>
      </section>
    </div>
  );
}
