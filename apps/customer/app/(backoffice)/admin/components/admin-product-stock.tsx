"use client";

import { useEffect, useState } from "react";

import { adjustProductStock, getStockMovements, type StockAdjustKind, type StockMovement } from "../../../../lib/flash-api";
import { AdminPanel } from "./admin-shell";
import a from "./admin-shell.module.css";
import p from "./admin-product-sheet.module.css";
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

/** I1 «Ajustar stock» (design fastpay-web.pen: P1YRCi): a product without sizes. It is saved on its own. */
export function AdminStockAdjust({ productId, name, stock, onClose, onSaved }: {
  productId: string; name: string; stock: number | null; onClose: () => void; onSaved: (message: string) => void;
}) {
  const [kind, setKind] = useState<StockAdjustKind>(stock === null ? "COUNT" : "RECEIVED");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <AdminPanel title="Ajustar stock" detail={`${name}. ${stock === null ? "Todavía no controla stock." : `Hoy tienes ${units(stock)}.`}`} busy={busy} onClose={onClose}
      actions={<>
        <button type="button" className={a.button} disabled={busy} onClick={onClose}>Cancelar</button>
        <button type="submit" form="stock-adjust" className={a.dark} disabled={busy || !valid} aria-busy={busy}>{busy ? "Guardando…" : "Guardar ajuste"}</button>
      </>}>
      <form id="stock-adjust" className={a.stack} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <fieldset disabled={busy} className={a.roles}>
          <legend>¿Qué pasó?</legend>
          {KINDS.filter((k) => stock !== null || k.kind !== "LOSS").map((k) => (
            <label key={k.kind} className={a.role}>
              <input type="radio" name="stock-kind" checked={kind === k.kind} onChange={() => setKind(k.kind)} />
              <span><strong>{k.title}</strong><small>{k.help}</small></span>
            </label>
          ))}
          {stock !== null && (
            <label className={a.role}>
              <input type="radio" name="stock-kind" checked={kind === "UNTRACK"} onChange={() => setKind("UNTRACK")} />
              <span><strong>Dejar de controlar stock</strong><small>Se vende sin límite y las ventas ya no descuentan.</small></span>
            </label>
          )}
        </fieldset>
        {option && (
          <label className={p.field}>{option.field}
            <input className={p.input} data-first inputMode="numeric" autoComplete="off" required maxLength={5} value={quantity} disabled={busy}
              aria-invalid={tooMuch} aria-describedby={tooMuch ? "stock-too-much" : undefined} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))} />
          </label>
        )}
        {tooMuch && <p id="stock-too-much" role="alert" className={`${s.notice} ${s.bad}`}>No puedes restar más de las {units(stock ?? 0)} que tienes.</p>}
        {option && next !== null && !tooMuch && <p className={s.stockResult} aria-live="polite"><span>Quedará en</span><strong>{units(next)}</strong></p>}
        <label className={p.field}>Nota (opcional)
          <input className={p.input} maxLength={200} value={note} disabled={busy} placeholder="Ej.: llegó el pedido del proveedor" onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      </form>
    </AdminPanel>
  );
}

const TZ = "America/La_Paz";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
function when(at: string) {
  const d = new Date(at.replace(" ", "T"));
  const time = d.toLocaleTimeString("es-BO", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
  if (dayKey(d) === dayKey(new Date())) return `Hoy, ${time}`;
  if (dayKey(d) === dayKey(new Date(Date.now() - 86_400_000))) return `Ayer, ${time}`;
  return d.toLocaleDateString("es-BO", { timeZone: TZ, day: "numeric", month: "long" });
}

function describe(m: StockMovement): { title: string; detail: string } {
  const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(", ");
  const order = m.orderNumber ? `Pedido #${m.orderNumber}` : null;
  const title = (text: string) => join(text, m.variant);
  switch (m.kind) {
    case "ORDER": return { title: title(m.channel === "POS" ? "Venta en Caja" : "Venta en la tienda"), detail: join(order, m.channel === "POS" && m.person ? `vendió ${m.person}` : null) };
    case "ORDER_RETAKEN": return { title: title(`${order ?? "Pedido"} pagado tarde`), detail: "Volvió a tomar sus unidades" };
    case "ORDER_RETURNED": return { title: title(`${order ?? "Pedido"} cancelado`), detail: "Las unidades vuelven" };
    case "HOLD_EXPIRED": return { title: title(`${order ?? "Pedido"} sin pagar`), detail: "No se pagó a tiempo; las unidades vuelven" };
    case "INITIAL": return { title: title("Stock inicial"), detail: join("Al crear el producto", m.person) };
    case "RECEIVED": return { title: title("Entró mercadería"), detail: join(m.note ?? "Sin nota", m.person) };
    case "COUNT": return { title: title("Corregir conteo"), detail: join(m.note ?? "Sin nota", m.person) };
    case "LOSS": return { title: title("Merma o daño"), detail: join(m.note ?? "Sin nota", m.person) };
    case "UNTRACKED": return { title: title("Dejó de controlar stock"), detail: join(m.note ?? "Se vende sin límite", m.person) };
    case "VARIANTS": return { title: title("Cambio en tallas y colores"), detail: join("Se guardó la tabla", m.person) };
  }
}

export type Movements = { list: StockMovement[] | null; error: string | null };
/** Movements of a product; `version` asks for them again after a change. */
export function useMovements(productId: string, version: number): Movements {
  const [state, setState] = useState<Movements>({ list: null, error: null });
  useEffect(() => {
    const ctrl = new AbortController();
    getStockMovements(productId, ctrl.signal).then((r) => setState({ list: r.movements, error: null }), (e: unknown) => {
      if (!ctrl.signal.aborted) setState({ list: null, error: e instanceof Error ? e.message : "No pudimos cargar los movimientos. Inténtalo de nuevo." });
    });
    return () => ctrl.abort();
  }, [productId, version]);
  return state;
}

export function MovementList({ movements, limit }: { movements: Movements; limit?: number }) {
  if (movements.error) return <p role="alert" className={`${s.notice} ${s.bad}`}>{movements.error}</p>;
  if (!movements.list) return <p role="status" className={p.muted}>Cargando movimientos…</p>;
  if (!movements.list.length) return <p className={p.muted}>Aún no hay movimientos. Aparecen con la primera venta o cuando cambias el stock.</p>;
  return (
    <ul className={p.lines}>
      {movements.list.slice(0, limit).map((m) => {
        const d = describe(m);
        return (
          <li key={m.id}>
            <div>
              <p className={p.event}>{d.title}</p>
              {!limit && d.detail && <p className={p.muted}>{d.detail}</p>}
              <p className={p.small}>{when(m.at)}{!limit && m.balance !== null ? `, quedan ${m.balance}` : ""}</p>
            </div>
            <span className={`${p.delta} ${m.delta > 0 ? p.up : ""}`}>{m.delta > 0 ? `+${m.delta}` : m.delta < 0 ? `−${-m.delta}` : "0"}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** «Ver todos los movimientos» (I1 GScWf, now a list in the side panel). */
export function AdminStockMovements({ name, movements, onClose }: { name: string; movements: Movements; onClose: () => void }) {
  return (
    <AdminPanel title="Movimientos de stock" detail={`${name}. Cada venta, cancelación y ajuste.`} busy={false} onClose={onClose}>
      <MovementList movements={movements} />
      <p className={p.muted}>Cada pedido aparta sus unidades. Si se cancela o no se paga a tiempo, vuelven. Los ajustes guardan quién los hizo.</p>
    </AdminPanel>
  );
}
