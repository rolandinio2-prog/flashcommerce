"use client";

import { useEffect, useState } from "react";

import { type CatalogCategory, deleteSizeGuide, getCatalogCategories, getSizeGuide, saveSizeGuide } from "../../../../lib/flash-api";
import { Icon } from "./admin-catalog-setup";
import s from "./admin.module.css";
import v from "./admin-garment-variants.module.css";

/*
 * V2 clothing (Pencil «Administración, guía de tallas» B0jJnh): one size guide per category, in cm.
 * The store shows it under «Guía de tallas» on every garment of that category.
 */

type Row = { size: string; values: string[] };
const DEFAULT_MEASURES = ["Cintura", "Cadera", "Largo"];
const message = (e: unknown) => (e instanceof Error ? e.message : "No se pudo completar. Revisa tu conexión y vuelve a intentar.");
const clean = (v: string) => v.replace(",", ".").replace(/[^\d.]/g, "").slice(0, 5);

export default function AdminSizeGuides() {
  const [cats, setCats] = useState<CatalogCategory[] | null>(null);
  const [has, setHas] = useState<Record<string, boolean>>({});
  const [cat, setCat] = useState<string | null>(null);
  const [measures, setMeasures] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [newSize, setNewSize] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    getCatalogCategories(ctl.signal).then(async (r) => {
      const active = r.categories.filter((c) => c.active && c.productCount > 0);
      setCats(active);
      const flags = await Promise.all(active.map((c) => getSizeGuide(c.id, ctl.signal).then((g) => [c.id, !!g.guide] as const, () => [c.id, false] as const)));
      setHas(Object.fromEntries(flags));
    }, (e: unknown) => { if (!ctl.signal.aborted) setError(message(e)); });
    return () => ctl.abort();
  }, []);

  const open = async (id: string) => {
    setCat(id);
    setNotice(null);
    setError(null);
    setLoading(true);
    try {
      const g = await getSizeGuide(id);
      if (g.guide) {
        setMeasures(g.guide.measures);
        const known = g.guide.rows.map((r) => ({ size: r.size, values: r.values.map((x) => (x == null ? "" : String(x))) }));
        // Sizes added to garments after the guide was saved appear empty, ready to fill.
        const extra = g.sizes.filter((z) => !known.some((r) => r.size === z.toUpperCase())).map((z) => ({ size: z.toUpperCase(), values: g.guide!.measures.map(() => "") }));
        setRows([...known, ...extra]);
      } else {
        setMeasures(DEFAULT_MEASURES);
        setRows(g.sizes.map((z) => ({ size: z.toUpperCase(), values: DEFAULT_MEASURES.map(() => "") })));
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  };

  const save = async () => {
    if (!cat) return;
    setBusy(true);
    setError(null);
    try {
      await saveSizeGuide(cat, { measures: measures.map((m) => m.trim()), rows: rows.map((r) => ({ size: r.size, values: r.values.map((x) => (x === "" ? null : Number(x))) })) });
      setHas((h) => ({ ...h, [cat]: true }));
      setNotice(`La guía de ${cats?.find((c) => c.id === cat)?.name ?? "la categoría"} quedó guardada.`);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!cat) return;
    setBusy(true);
    try {
      await deleteSizeGuide(cat);
      setHas((h) => ({ ...h, [cat]: false }));
      setNotice("La guía se quitó: la tienda ya no la muestra en esta categoría.");
      await open(cat);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const addSize = () => {
    const z = newSize.trim().toUpperCase();
    if (!z || rows.some((r) => r.size === z)) return;
    setRows([...rows, { size: z, values: measures.map(() => "") }]);
    setNewSize("");
  };
  const name = cats?.find((c) => c.id === cat)?.name ?? "";

  return (
    <section className={s.panel} aria-labelledby="size-guide-title">
      <div className={s.cardHead}>
        <h2 id="size-guide-title" className={s.cardTitle}>Guía de tallas</h2>
        <p className={s.help}>Tus clientes la ven en todas las prendas de la categoría, en «Guía de tallas».</p>
      </div>
      {!cats ? <p role="status" className={s.help}>Cargando categorías…</p> : cats.length === 0 ? <p className={s.help}>Todavía no tienes categorías con productos.</p> : (
        <div className={v.guideCats} role="group" aria-label="Categoría">
          {cats.map((c) => (
            <button key={c.id} type="button" className={v.guideCat} aria-pressed={cat === c.id} onClick={() => void open(c.id)}>
              {c.name}<small>{has[c.id] ? "Con guía" : "Sin guía"}</small>
            </button>
          ))}
        </div>
      )}
      {loading && <p role="status" className={s.help}>Cargando guía…</p>}
      {cat && !loading && (
        <form className={v.fields} onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className={s.cardHead}>
            <h3 className={s.cardTitle}>Medidas de {name}</h3>
            <p className={s.help}>En centímetros. Mide la prenda estirada sobre una mesa.</p>
          </div>
          <fieldset disabled={busy} className={v.fields}>
            <legend className="sr-only">Medidas de {name}</legend>
            <div style={{ overflowX: "auto" }}>
              <table className={v.guideTable}>
                <thead>
                  <tr>
                    <th scope="col">Talla</th>
                    {measures.map((m, i) => (
                      <th key={i} scope="col">
                        <span className={v.measureHead}>
                          <input className={s.input} value={m} maxLength={30} aria-label={`Nombre de la medida ${i + 1}`}
                            onChange={(e) => setMeasures(measures.map((x, n) => (n === i ? e.target.value : x)))} />
                          {measures.length > 1 && <button type="button" className={v.remove} aria-label={`Quitar la medida ${m || i + 1}`}
                            onClick={() => { setMeasures(measures.filter((_, n) => n !== i)); setRows(rows.map((r) => ({ ...r, values: r.values.filter((_, n) => n !== i) }))); }}><Icon name="x" /></button>}
                        </span>
                      </th>
                    ))}
                    <th scope="col">
                      {measures.length < 6 && <button type="button" className={v.add} onClick={() => { setMeasures([...measures, ""]); setRows(rows.map((r) => ({ ...r, values: [...r.values, ""] }))); }}><Icon name="plus" />Agregar medida</button>}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, ri) => (
                    <tr key={r.size}>
                      <th scope="row">{r.size}</th>
                      {r.values.map((x, i) => (
                        <td key={i}>
                          <input className={s.input} inputMode="decimal" value={x} aria-label={`${measures[i] || "Medida"} de la talla ${r.size}, en centímetros`}
                            onChange={(e) => setRows(rows.map((y, n) => (n === ri ? { ...y, values: y.values.map((z, k) => (k === i ? clean(e.target.value) : z)) } : y)))} />
                        </td>
                      ))}
                      <td>
                        <button type="button" className={v.remove} aria-label={`Quitar la talla ${r.size} de la guía`} onClick={() => setRows(rows.filter((_, n) => n !== ri))}><Icon name="x" /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <span className={v.adder}>
              <input className={`${s.input} ${v.small}`} placeholder="Ej.: M o 38" maxLength={20} aria-label="Talla nueva de la guía" value={newSize}
                onChange={(e) => setNewSize(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSize(); } }} />
              <button type="button" className={v.add} onClick={addSize}><Icon name="plus" />Agregar talla</button>
            </span>
            <p className={s.help}>Las tallas salen de tus prendas de {name}. Si agregas una talla nueva a una prenda, aparece aquí para que pongas sus medidas.</p>
          </fieldset>
          {notice && <p role="status" className={s.notice}>{notice}</p>}
          {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
          <div className={s.end}>
            {has[cat] && <button type="button" className={s.btn} disabled={busy} onClick={() => void remove()}>Quitar guía</button>}
            <button type="submit" className={s.btnPrimary} disabled={busy || !rows.length || measures.some((m) => !m.trim())}>{busy ? "Guardando…" : "Guardar guía"}</button>
          </div>
        </form>
      )}
      {!cat && error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
    </section>
  );
}
