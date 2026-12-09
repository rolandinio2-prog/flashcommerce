"use client";

import { useEffect, useMemo, useState } from "react";

import { type GarmentColor, type GarmentVariants, getGarmentVariants, saveGarmentVariants } from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import { Icon } from "./admin-catalog-setup";
import s from "./admin.module.css";
import v from "./admin-garment-variants.module.css";

/*
 * V1 clothing (Pencil «Administración, prenda con tallas» cPkel): colours and sizes of a garment and a stock
 * table, one cell per colour and size. The «Precio» row is optional per size: empty = the garment's price.
 * The whole table is saved at once; a combination left out disappears from the store.
 */

const key = (color: string | null, size: string) => `${color ?? ""}\u0000${size}`;
type Cell = { stock: string; price: string };

export default function AdminGarmentVariants({ productId, onClose, onSaved }: { productId: string; onClose: () => void; onSaved: (message: string) => void }) {
  const [data, setData] = useState<GarmentVariants | null>(null);
  const [colors, setColors] = useState<GarmentColor[]>([]);
  const [sizes, setSizes] = useState<string[]>([]);
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const [sizePrice, setSizePrice] = useState<Record<string, string>>({});
  const [newColor, setNewColor] = useState({ name: "", hex: "#9DB9D6" });
  const [newSize, setNewSize] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    getGarmentVariants(productId, ctl.signal).then((d) => {
      setData(d);
      setColors(d.colors);
      setSizes(d.sizes);
      setCells(Object.fromEntries(d.cells.map((c) => [key(c.color, c.size), { stock: String(c.stock), price: c.price ?? "" }])));
      // The design keeps one own price per size: take it from any colour of that size.
      const prices: Record<string, string> = {};
      for (const c of d.cells) if (c.price && !prices[c.size]) prices[c.size] = c.price;
      setSizePrice(prices);
    }, () => setError("No pudimos cargar las tallas de esta prenda. Recarga la página."));
    return () => ctl.abort();
  }, [productId]);

  const rows = useMemo(() => (colors.length ? colors : [null]), [colors]);
  const cell = (color: string | null, size: string) => cells[key(color, size)] ?? { stock: "", price: "" };
  const setStock = (color: string | null, size: string, stock: string) =>
    setCells((all) => ({ ...all, [key(color, size)]: { ...cell(color, size), stock: stock.replace(/\D/g, "").slice(0, 5) } }));
  const total = rows.reduce((sum, c) => sum + sizes.reduce((n, z) => n + (Number(cell(c?.name ?? null, z).stock) || 0), 0), 0);

  function addColor() {
    const name = newColor.name.trim().replace(/\s+/g, " ");
    if (!name || colors.some((c) => c.name.toLocaleLowerCase("es") === name.toLocaleLowerCase("es"))) return;
    // The first colour takes over the stock typed while the garment had sizes only.
    if (!colors.length) setCells((all) => Object.fromEntries(Object.entries(all).map(([k, c]) => [k.startsWith("\u0000") ? name + k : k, c])));
    setColors([...colors, { name, hex: newColor.hex }]);
    setNewColor({ name: "", hex: newColor.hex });
  }
  function addSize() {
    const size = newSize.trim().replace(/\s+/g, " ").toLocaleUpperCase("es");
    if (!size || sizes.some((z) => z.toLocaleLowerCase("es") === size.toLocaleLowerCase("es"))) return;
    setSizes([...sizes, size]);
    setNewSize("");
  }

  const missing = sizes.length === 0 ? "Agrega al menos una talla." : null;
  async function save() {
    if (!data || busy || missing || reason.trim().length < 5) return;
    setBusy(true); setError(null);
    try {
      const out = rows.flatMap((c) => sizes.map((z) => ({
        color: c?.name ?? null,
        size: z,
        stock: Number(cell(c?.name ?? null, z).stock) || 0,
        price: sizePrice[z]?.trim() ? Number(sizePrice[z].replace(",", ".")).toFixed(2) : null,
      })));
      const r = await saveGarmentVariants(productId, { revision: data.revision, colors, sizes, cells: out, reason });
      onSaved(`${data.name}: ${r.combinations} combinaciones guardadas. Stock total: ${total}.`);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "No pudimos guardar. Recarga la página y revisa si el cambio quedó.");
    } finally { setBusy(false); }
  }

  if (!data) return <div className={s.panel}>{error ? <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p> : <p role="status" className={s.help}>Cargando tallas…</p>}</div>;
  if (data.hasPresentations) return (
    <div className={s.panel}>
      <p className={s.help}>{data.name} ya tiene tamaños con precio. Una prenda con tallas y colores se crea como producto nuevo.</p>
      <div className={s.end}><button type="button" className={s.btn} onClick={onClose}>Cerrar</button></div>
    </div>
  );

  return (
    <form className={s.panel} aria-labelledby="garment-title" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className={v.head}>
        <div className={s.cardHead}>
          <h2 id="garment-title" className={s.cardTitle}>Tallas y colores de {data.name}</h2>
          <p className={s.help}>Precio de la prenda: {formatMoney(Number(data.price), data.currency)}. Cada combinación de color y talla tiene su propio stock.</p>
        </div>
        <p className={v.total}>Stock total: {total}</p>
      </div>
      <fieldset disabled={busy} className={v.fields}>
        <div className={v.group}>
          <span className={v.groupLabel}>Colores</span>
          <div className={v.chips}>
            {colors.map((c) => (
              <span key={c.name} className={v.chip}>
                <span className={v.dot} style={{ background: c.hex ?? "var(--linea)" }} aria-hidden="true" />{c.name}
                <button type="button" className={v.remove} aria-label={`Quitar el color ${c.name}`} onClick={() => setColors(colors.filter((x) => x !== c))}><Icon name="x" /></button>
              </span>
            ))}
            <span className={v.adder}>
              <input type="color" className={v.picker} aria-label="Muestra del color nuevo" value={newColor.hex} onChange={(e) => setNewColor({ ...newColor, hex: e.target.value })} />
              <input className={`${s.input} ${v.small}`} placeholder="Ej.: Celeste" maxLength={40} aria-label="Nombre del color nuevo" value={newColor.name}
                onChange={(e) => setNewColor({ ...newColor, name: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addColor(); } }} />
              <button type="button" className={v.add} onClick={addColor}><Icon name="plus" />Agregar color</button>
            </span>
          </div>
          {!colors.length && <p className={s.help}>Sin colores: la prenda solo tiene tallas.</p>}
        </div>
        <div className={v.group}>
          <span className={v.groupLabel}>Tallas</span>
          <div className={v.chips}>
            {sizes.map((z) => (
              <span key={z} className={v.chip}>{z}
                <button type="button" className={v.remove} aria-label={`Quitar la talla ${z}`} onClick={() => setSizes(sizes.filter((x) => x !== z))}><Icon name="x" /></button>
              </span>
            ))}
            <span className={v.adder}>
              <input className={`${s.input} ${v.small}`} placeholder="Ej.: M o 38" maxLength={20} aria-label="Talla nueva" value={newSize}
                onChange={(e) => setNewSize(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSize(); } }} />
              <button type="button" className={v.add} onClick={addSize}><Icon name="plus" />Agregar talla</button>
            </span>
          </div>
        </div>

        {sizes.length > 0 && <div className={s.tableWrap}>
          <table className={`${s.table} ${v.grid}`}>
            <caption className="sr-only">Stock por color y talla</caption>
            <thead><tr><th scope="col">Color</th>{sizes.map((z) => <th key={z} scope="col">Talla {z}</th>)}</tr></thead>
            <tbody>
              <tr>
                <th scope="row">Precio</th>
                {sizes.map((z) => (
                  <td key={z}><input className={v.cell} data-own={sizePrice[z]?.trim() ? "" : undefined} inputMode="decimal" aria-label={`Precio de la talla ${z} (vacío: ${formatMoney(Number(data.price), data.currency)})`}
                    placeholder={formatMoney(Number(data.price), data.currency)} value={sizePrice[z] ?? ""}
                    onChange={(e) => setSizePrice({ ...sizePrice, [z]: e.target.value.replace(/[^\d.,]/g, "").slice(0, 9) })} /></td>
                ))}
              </tr>
              {rows.map((c) => (
                <tr key={c?.name ?? "-"}>
                  <th scope="row"><span className={v.rowName}>{c && <span className={v.dot} style={{ background: c.hex ?? "var(--linea)" }} aria-hidden="true" />}{c?.name ?? "Stock"}</span></th>
                  {sizes.map((z) => {
                    const value = cell(c?.name ?? null, z).stock;
                    const out = value === "" || Number(value) === 0;
                    return (
                      <td key={z}><input className={v.cell} data-out={out || undefined} inputMode="numeric" value={value} placeholder="0"
                        aria-label={`Stock de ${c ? c.name + ", " : ""}talla ${z}${out ? " (agotada)" : ""}`}
                        onChange={(e) => setStock(c?.name ?? null, z, e.target.value)} />{out && <span className={v.outTag}>agotada</span>}</td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
        <p className={s.help}>Las casillas en 0 están agotadas: la tienda las muestra tachadas y no se pueden pedir. Precio en gris = precio de la prenda.</p>
        {missing && <p className={s.help}>{missing}</p>}
        <label className={s.label}>Motivo del cambio
          <input className={s.input} required minLength={5} maxLength={200} placeholder="Ej.: llegó mercadería nueva" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      </fieldset>
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      <div className={s.end}>
        <button type="button" className={s.btn} disabled={busy} onClick={onClose}>Cancelar</button>
        <button type="submit" className={s.btnPrimary} disabled={busy || !!missing || reason.trim().length < 5}>{busy ? "Guardando…" : "Guardar cambios"}</button>
      </div>
    </form>
  );
}
