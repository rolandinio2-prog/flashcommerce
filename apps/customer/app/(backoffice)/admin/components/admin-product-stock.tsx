"use client";

import { useEffect, useRef, useState } from "react";

import { adjustProductStock, getStockMovements, type StockAdjustKind, type StockMovement } from "../../../../lib/flash-api";
import { Icon } from "./admin-catalog-setup";
import s from "./admin.module.css";

/** Units at or below this show «Quedan pocas». */
export const LOW_STOCK = 3;

export const units = (n: number) => `${n} ${n === 1 ? "unidad" : "unidades"}`;

const KINDS: { kind: Exclude<StockAdjustKind, "UNTRACK">; title: string; help: string; field: string }[] = [
  { kind: "RECEIVED", title: "Entró mercadería", help: "Suma las unidades que llegaron.", field: "Unidades que entraron" },
  { kind: "COUNT", title: "Corregir conteo", help: "Escribe cuántas contaste. Reemplaza el stock.", field: "Unidades que contaste" },
  { kind: "LOSS", title: "Merma o daño", help: "Resta las unidades perdidas, dañadas o regaladas.", field: "Unidades perdidas" },
];

function preview(kind: StockAdjustKind, current: number | null, q: number): number | null {
  if (kind === "COUNT") return q;
  if (kind === "RECEIVED") return (current ?? 0) + q;
  if (kind === "LOSS") return (current ?? 0) - q;
  return null;
}

/** I1 «Ajustar stock» (design fastpay-web.pen: P1YRCi). */
export function AdminStockAdjust({ productId, name, stock, onClose, onSaved }: {
  productId: string; name: string; stock: number | null; onClose: () => void; onSaved: (message: string) => void;
}) {
  const [kind, setKind] = useState<StockAdjustKind>(stock === null ? "COUNT" : "RECEIVED");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);

  const q = /^\d{1,5}$/.test(quantity) ? Number(quantity) : null;
  const next = q === null ? null : preview(kind, stock, q);
  const tooMuch = kind === "LOSS" && q !== null && stock !== null && q > stock;
  const option = KINDS.find((k) => k.kind === kind);
  const valid = kind === "UNTRACK" || (q !== null && (kind === "COUNT" || q > 0) && !tooMuch);

  async function submit() {
    if (busy || !valid) return;
    setBusy(true); setError(null);
    try {
      const r = await adjustProductStock(productId, kind === "UNTRACK" ? { kind, note: note.trim() || null } : { kind, quantity: q!, note: note.trim() || null });
      onSaved(r.stock === null ? `${name} ya no controla stock. Se vende sin límite.` : `${name} quedó con ${units(r.stock)}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos guardar el ajuste. Recarga la página y revisa el stock antes de volver a intentarlo.");
    } finally { setBusy(false); }
  }

  return (
    <form className={s.panel} aria-labelledby="stock-adjust-title" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className={s.cardHead}>
        <h2 id="stock-adjust-title" ref={heading} tabIndex={-1} className={s.cardTitle}>Ajustar stock</h2>
        <p className={s.help}>{name}. {stock === null ? "Todavía no controla stock." : `Hoy tienes ${units(stock)}.`}</p>
      </div>
      <fieldset disabled={busy} className={s.stockKinds}>
        <legend className={s.label}>¿Qué pasó?</legend>
        {KINDS.filter((k) => stock !== null || k.kind !== "LOSS").map((k) => (
          <label key={k.kind} className={s.stockKind}>
            <input type="radio" name="stock-kind" checked={kind === k.kind} onChange={() => setKind(k.kind)} />
            <span><strong>{k.title}</strong><span className={s.help}>{k.help}</span></span>
          </label>
        ))}
        {stock !== null && (
          <label className={s.stockKind}>
            <input type="radio" name="stock-kind" checked={kind === "UNTRACK"} onChange={() => setKind("UNTRACK")} />
            <span><strong>Dejar de controlar stock</strong><span className={s.help}>Se vende sin límite y las ventas ya no descuentan.</span></span>
          </label>
        )}
      </fieldset>
      {option && (
        <label className={s.label}>{option.field}
          <input className={`${s.input} ${s.stockInput}`} inputMode="numeric" autoComplete="off" required maxLength={5} value={quantity} disabled={busy}
            aria-invalid={tooMuch} aria-describedby={tooMuch ? "stock-too-much" : undefined} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))} />
        </label>
      )}
      {tooMuch && <p id="stock-too-much" role="alert" className={`${s.notice} ${s.bad}`}>No puedes restar más de las {units(stock ?? 0)} que tienes.</p>}
      {option && next !== null && !tooMuch && (
        <p className={s.stockResult} aria-live="polite"><span>Quedará en</span><strong>{units(next)}</strong></p>
      )}
      <label className={s.label}>Nota (opcional)
        <input className={s.input} maxLength={200} value={note} disabled={busy} placeholder="Ej.: llegó el pedido del proveedor" onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      <div className={s.end}>
        <button type="button" className={s.btn} disabled={busy} onClick={onClose}>Cancelar</button>
        <button type="submit" className={s.btnPrimary} disabled={busy || !valid} aria-busy={busy}>{busy ? "Guardando…" : "Guardar ajuste"}</button>
      </div>
    </form>
  );
}

const TZ = "America/La_Paz";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
function when(at: string) {
  const d = new Date(at.replace(" ", "T"));
  const time = d.toLocaleTimeString("es-BO", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
  if (dayKey(d) === dayKey(new Date())) return `Hoy ${time}`;
  return d.toLocaleDateString("es-BO", { timeZone: TZ, day: "numeric", month: "short" }).replace(".", "");
}

function describe(m: StockMovement): { title: string; detail: string } {
  const order = m.orderNumber ? `Pedido #${m.orderNumber}` : null;
  const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(", ");
  const detail = (...parts: (string | null | undefined)[]) => (m.variant ? `${m.variant}. ` : "") + join(...parts);
  switch (m.kind) {
    case "ORDER": return { title: m.channel === "POS" ? "Venta en Caja" : "Venta en la tienda", detail: detail(order, m.channel === "POS" && m.person ? `vendió ${m.person}` : null) };
    case "ORDER_RETAKEN": return { title: "Pedido pagado tarde", detail: detail(order, "volvió a tomar sus unidades") };
    case "ORDER_RETURNED": return { title: "Pedido cancelado", detail: detail(order, "las unidades vuelven") };
    case "HOLD_EXPIRED": return { title: "Pedido sin pagar", detail: detail(order, "no se pagó a tiempo; las unidades vuelven") };
    case "INITIAL": return { title: "Stock inicial", detail: detail("Al crear el producto", m.person) };
    case "RECEIVED": return { title: "Entró mercadería", detail: detail(m.note ?? "Sin nota", m.person) };
    case "COUNT": return { title: "Corregir conteo", detail: detail(m.note ?? "Sin nota", m.person) };
    case "LOSS": return { title: "Merma o daño", detail: detail(m.note ?? "Sin nota", m.person) };
    case "UNTRACKED": return { title: "Dejó de controlar stock", detail: detail(m.note ?? "Se vende sin límite", m.person) };
    case "VARIANTS": return { title: "Tallas y colores", detail: detail("Se guardó la tabla", m.person) };
  }
}

/** I1 «Movimientos de stock» (design fastpay-web.pen: GScWf). */
export function AdminStockMovements({ productId, onClose, onAdjust }: { productId: string; onClose: () => void; onAdjust: (() => void) | null }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof getStockMovements>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    heading.current?.focus();
    getStockMovements(productId, ctrl.signal).then(setData, (e: unknown) => { if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : "No pudimos cargar los movimientos. Inténtalo de nuevo."); });
    return () => ctrl.abort();
  }, [productId]);

  return (
    <section className={s.panel} aria-labelledby="stock-movements-title">
      <div className={s.stockHead}>
        <div className={s.cardHead}>
          <h2 id="stock-movements-title" ref={heading} tabIndex={-1} className={s.cardTitle}>Movimientos de stock</h2>
          <p className={s.help}>{data ? `${data.name}. ` : ""}Cada venta, cancelación y ajuste.</p>
        </div>
        <button type="button" className={s.iconBtn} aria-label="Cerrar movimientos" onClick={onClose}><Icon name="x" /></button>
      </div>
      {error && !data && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      {!data && !error && <p role="status" className={s.help}>Cargando movimientos…</p>}
      {data && (
        <>
          <div className={s.stockSummary}>
            <p className={s.stockToday}><span>Stock hoy</span><strong>{data.stock === null ? "Sin control de stock" : units(data.stock)}</strong></p>
            {onAdjust && <button type="button" className={s.btnPrimary} onClick={onAdjust}><Icon name="box" />Ajustar stock</button>}
          </div>
          {data.movements.length === 0 ? (
            <p className={s.help}>Aún no hay movimientos. Aparecen cuando alguien compra este producto o cuando ajustas su stock.</p>
          ) : (
            <div className={s.tableWrap}>
              <table className={s.table}>
                <thead><tr><th>Fecha</th><th>Qué pasó</th><th className={s.num}>Cambio</th><th className={s.num}>Quedan</th></tr></thead>
                <tbody>
                  {data.movements.map((m) => {
                    const d = describe(m);
                    return (
                      <tr key={m.id}>
                        <td className={s.help}>{when(m.at)}</td>
                        <td><p className={s.itemName}>{d.title}</p><p className={s.help}>{d.detail}</p></td>
                        <td className={`${s.num} ${m.delta > 0 ? s.stockUp : ""}`}>{m.delta > 0 ? `+${m.delta}` : m.delta < 0 ? `−${-m.delta}` : "0"}</td>
                        <td className={s.num}>{m.balance ?? "Sin control"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className={s.help}>Cada pedido aparta sus unidades. Si se cancela o no se paga a tiempo, vuelven. Los ajustes guardan quién los hizo.</p>
        </>
      )}
    </section>
  );
}
