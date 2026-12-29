"use client";

import { useEffect, useState } from "react";

import { type CatalogCategory, deleteSizeGuide, getSizeGuide, saveSizeGuide } from "../../../../lib/flash-api";
import { askConfirm } from "../../../_shared/confirm-dialog";
import { NavIcon } from "../../ops/components/ops-strip";
import v from "./admin-catalog.module.css";
import type { LeaveGuard } from "./admin-product-lifecycle";
import a from "./admin-shell.module.css";
import p from "./admin-product-sheet.module.css";
import s from "./admin.module.css";

type Guide = { measures: string[]; rows: { size: string; values: string[] }[] };
const DEFAULT_MEASURES = ["Cintura", "Cadera", "Largo"];
const message = (e: unknown) => (e instanceof Error ? e.message : "No se pudo completar. Revisa tu conexión y vuelve a intentar.");
const clean = (value: string) => value.replace(",", ".").replace(/[^\d.]/g, "").slice(0, 5);

/** V2 clothing, T8 (e6r0N): the size guide of one category, in cm. The store shows it on each of its garments. */
export default function AdminSizeGuide({ category, guardRef, onGuide }: { category: CatalogCategory; guardRef: LeaveGuard; onGuide: (saved: boolean) => void }) {
  const [guide, setGuide] = useState<Guide | null>(null);
  const [saved, setSaved] = useState<Guide | null>(null);
  const [has, setHas] = useState(false);
  const [inUse, setInUse] = useState<string[]>([]);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { id, name } = category;

  useEffect(() => {
    const ctrl = new AbortController();
    getSizeGuide(id, ctrl.signal).then((g) => {
      const measures = g.guide?.measures ?? DEFAULT_MEASURES;
      const used = g.sizes.map((z) => z.toUpperCase());
      const known = (g.guide?.rows ?? []).map((r) => ({ size: r.size, values: r.values.map((x) => (x == null ? "" : String(x))) }));
      // Sizes added to garments after the guide was saved appear empty, ready to fill.
      const extra = used.filter((z) => !known.some((r) => r.size === z)).map((size) => ({ size, values: measures.map(() => "") }));
      const next = { measures, rows: [...known, ...extra] };
      setGuide(next); setSaved(next); setInUse(used); setHas(!!g.guide);
    }, (e: unknown) => { if (!ctrl.signal.aborted) setError(message(e)); });
    return () => ctrl.abort();
  }, [id, version]);

  const dirty = !!guide && JSON.stringify(guide) !== JSON.stringify(saved);
  useEffect(() => {
    guardRef.current = () => !dirty || askConfirm({ title: `¿Salir sin guardar la guía de ${name}?`, body: "Perderás las medidas que escribiste.", ok: "Salir sin guardar", cancel: "Seguir editando", danger: true });
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { guardRef.current = null; window.removeEventListener("beforeunload", warn); };
  }, [dirty, guardRef, name]);

  async function run(action: () => Promise<unknown>, on: boolean, done: string) {
    setBusy(true); setError(null); setNotice(null);
    try { await action(); onGuide(on); setNotice(done); setVersion((n) => n + 1); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  const change = (next: Guide) => { setNotice(null); setGuide(next); };
  const save = (g: Guide) => run(() => saveSizeGuide(id, { measures: g.measures.map((m) => m.trim()), rows: g.rows.map((r) => ({ size: r.size, values: r.values.map((x) => (x === "" ? null : Number(x))) })) }), true, `La guía de ${name} quedó guardada.`);

  return (
    <section className={p.card} aria-labelledby="size-guide-title">
      <div><h2 id="size-guide-title">Guía de tallas de {name}</h2><p className={p.muted}>En centímetros. Mide la prenda estirada sobre una mesa.</p></div>
      {!guide ? !error && <p role="status" className={p.muted}>Cargando guía…</p> : !category.productCount && !has ? (
        <p className={p.muted}>Todavía no hay productos en {name}. Cuando agregues una prenda con tallas, aquí pones sus medidas.</p>
      ) : !guide.rows.length && !has ? (
        <p className={p.muted}>Las prendas de {name} todavía no tienen tallas. Ponlas en cada prenda, desde «Productos y precios», y aquí cargas sus medidas.</p>
      ) : (
        <form className={a.stack} onSubmit={(e) => { e.preventDefault(); void save(guide); }}>
          <fieldset disabled={busy} className={`${a.roles} ${v.fields}`}>
            <legend className="sr-only">Medidas de {name}</legend>
            <div className={p.gridWrap}>
              <table className={`${p.grid} ${v.guide}`}>
                <thead><tr>
                  <th scope="col">Talla</th>
                  {guide.measures.map((m, i) => (
                    <th key={i} scope="col"><span className={v.measure}>
                      <input value={m} maxLength={30} placeholder="Ej.: Busto" aria-label={`Nombre de la medida ${i + 1}`} onChange={(e) => change({ ...guide, measures: guide.measures.map((x, n) => (n === i ? e.target.value : x)) })} />
                      {guide.measures.length > 1 && <button type="button" aria-label={`Quitar la medida ${m || i + 1}`} onClick={() => change({ measures: guide.measures.filter((_, n) => n !== i), rows: guide.rows.map((r) => ({ ...r, values: r.values.filter((_, n) => n !== i) })) })}><NavIcon name="x" size={16} /></button>}
                    </span></th>
                  ))}
                </tr></thead>
                <tbody>
                  {guide.rows.map((r, ri) => (
                    <tr key={r.size}>
                      <th scope="row"><span className={v.size}>{r.size}{!inUse.includes(r.size) && <button type="button" aria-label={`Quitar la talla ${r.size} de la guía: ninguna prenda la tiene`} onClick={() => change({ ...guide, rows: guide.rows.filter((_, n) => n !== ri) })}><NavIcon name="x" size={16} /></button>}</span></th>
                      {r.values.map((x, i) => <td key={i}><input className={p.cell} inputMode="decimal" value={x} aria-label={`${guide.measures[i] || "Medida"} de la talla ${r.size}, en centímetros`} onChange={(e) => change({ ...guide, rows: guide.rows.map((y, n) => (n === ri ? { ...y, values: y.values.map((z, k) => (k === i ? clean(e.target.value) : z)) } : y)) })} /></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={p.rowGroup}>
              {guide.measures.length < 6 && <button type="button" className={p.link} onClick={() => change({ measures: [...guide.measures, ""], rows: guide.rows.map((r) => ({ ...r, values: [...r.values, ""] })) })}><NavIcon name="plus" size={18} />Agregar medida</button>}
            </div>
          </fieldset>
          {!guide.rows.length && <p className={p.muted}>Ninguna prenda de {name} tiene tallas ahora. Si ya no necesitas la guía, quítala.</p>}
          <p className={p.muted}>Las tallas salen de tus prendas de {name}. Tus clientes ven esta guía en cada prenda de la categoría.</p>
          {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}
          {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
          <div className={s.end}>
            {has && <button type="button" className={`${a.button} ${a.danger}`} disabled={busy} onClick={async () => { if (await askConfirm({ title: `¿Quitar la guía de ${name}?`, body: "Tus clientes dejan de verla.", ok: "Quitar guía", cancel: "Volver", danger: true })) void run(() => deleteSizeGuide(id), false, "La guía se quitó: la tienda ya no la muestra en esta categoría."); }}>Quitar guía</button>}
            <button type="submit" className={a.dark} disabled={busy || !guide.rows.length || guide.measures.some((m) => !m.trim())} aria-busy={busy}>{busy ? "Guardando…" : "Guardar guía"}</button>
          </div>
        </form>
      )}
      {!guide && error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
    </section>
  );
}
