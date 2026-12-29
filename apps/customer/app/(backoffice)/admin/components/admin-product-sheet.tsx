"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { type CatalogCategory, FlashApiError, type GarmentColor, type GarmentGrid, type GarmentPhoto, getCatalogCategories, getProductSheet, type ProductPresentation, type ProductSheet, type ProductSheetChange, saveProductSheet } from "../../../../lib/flash-api";
import { askConfirm } from "../../../_shared/confirm-dialog";
import { formatMoney } from "../../../../lib/money";
import { NavIcon } from "../../ops/components/ops-strip";
import { FileButton, Icon, RowMenu } from "./admin-catalog-setup";
import { AdminProductDelete, type LeaveGuard } from "./admin-product-lifecycle";
import { AdminStockAdjust, AdminStockMovements, MovementList, units, useMovements } from "./admin-product-stock";
import { AdminHead, AdminIcon, usePhone } from "./admin-shell";
import a from "./admin-shell.module.css";
import p from "./admin-product-sheet.module.css";
import s from "./admin.module.css";

/*
 * T8 «Administración, producto abierto» (apGYM, SCEve): photos, sizes, colours, stock and data of a product on
 * one page, saved together. Only what changed is sent, so a sale while the page is open never undoes stock.
 */

const key = (color: string | null, size: string) => `${color ?? ""}\u0000${size}`;
const shortPrice = (v: string) => (Number.isInteger(Number(v)) ? String(Number(v)) : Number(v).toFixed(2));
const typedPrice = (v: string) => v.replace(",", ".").replace(/[^\d.]/g, "").slice(0, 9);
const validPrice = (v: string) => /^\d{1,6}(\.\d{1,2})?$/.test(v) && Number(v) > 0;
const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

type Draft = {
  name: string; description: string; categoryId: string; price: string; available: boolean; photos: GarmentPhoto[];
  colors: GarmentColor[]; sizes: string[]; stock: Record<string, string>; sizePrice: Record<string, string>; presentations: ProductPresentation[];
};
function draftOf(d: ProductSheet): Draft {
  // One own price per size: taken from any colour of that size.
  const sizePrice: Record<string, string> = {};
  for (const c of d.variants.cells) if (c.price && !sizePrice[c.size]) sizePrice[c.size] = shortPrice(c.price);
  return {
    name: d.name, description: d.description, categoryId: d.categoryId, price: shortPrice(d.price), available: d.available, photos: d.photos,
    colors: d.variants.colors, sizes: d.variants.sizes, stock: Object.fromEntries(d.variants.cells.map((c) => [key(c.color, c.size), String(c.stock)])), sizePrice,
    presentations: d.presentations.map((x) => ({ ...x, price: shortPrice(x.price) })),
  };
}
const rowsOf = (d: Draft): (GarmentColor | null)[] => (d.colors.length ? d.colors : [null]);
const cellsOf = (d: Draft): GarmentGrid["cells"] => rowsOf(d).flatMap((c) => d.sizes.map((size) => ({
  color: c?.name ?? null, size, stock: Number(d.stock[key(c?.name ?? null, size)]) || 0, price: d.sizePrice[size] ? Number(d.sizePrice[size]).toFixed(2) : null,
})));
const gridOf = (d: Draft) => ({ colors: d.colors, sizes: d.sizes, cells: cellsOf(d) });
const colorTotal = (d: Draft, color: string | null) => d.sizes.reduce((n, z) => n + (Number(d.stock[key(color, z)]) || 0), 0);
const total = (d: Draft) => rowsOf(d).reduce((n, c) => n + colorTotal(d, c?.name ?? null), 0);

/** What to send: only the parts that are different from what the server gave. */
function changesOf(data: ProductSheet, d: Draft): Omit<ProductSheetChange, "revision" | "reason"> {
  const before = draftOf(data), out: Omit<ProductSheetChange, "revision" | "reason"> = {};
  if (d.name.trim() !== before.name) out.name = d.name.trim();
  if (d.description.trim() !== before.description) out.description = d.description.trim();
  if (d.categoryId !== before.categoryId) out.categoryId = d.categoryId;
  if (Number(d.price) !== Number(before.price)) out.price = Number(d.price).toFixed(2);
  if (d.available !== before.available) out.available = d.available;
  if (!same(d.photos, before.photos)) out.photos = d.photos.map(({ imageId, color }) => ({ imageId, color }));
  if (!same(gridOf(d), gridOf(before))) out.variants = { revision: data.variants.revision, ...gridOf(d) };
  if (!same(d.presentations, before.presentations)) out.presentations = d.presentations.map((x) => ({ id: x.id, price: Number(x.price).toFixed(2), available: x.available }));
  return out;
}
/** The first thing to correct before saving. */
function invalid(d: Draft, hadSizes: boolean): string | null {
  if (!d.name.trim()) return "Escribe el nombre del producto.";
  if (!validPrice(d.price)) return "Revisa el precio. Ejemplo: 30 o 30.50.";
  const size = d.sizes.find((z) => d.sizePrice[z] && !validPrice(d.sizePrice[z]));
  if (size) return `Revisa el precio de la talla ${size}.`;
  const offer = d.presentations.find((x) => !validPrice(x.price));
  if (offer) return `Revisa el precio de ${offer.label}.`;
  if ((hadSizes || d.colors.length > 0) && !d.sizes.length) return "Agrega al menos una talla.";
  return null;
}

export default function AdminProductSheet({ productId, storeHref, guardRef, notice, onNotice, onBack, onSaved, onDeleted }: {
  productId: string; storeHref: string; guardRef: LeaveGuard; notice: string | null; onNotice: (message: string | null) => void;
  onBack: () => void; onSaved: (message: string) => void; onDeleted: (message: string) => void;
}) {
  const [data, setData] = useState<ProductSheet | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [panel, setPanel] = useState<"stock" | "movements" | "delete" | null>(null);
  const [gridOpen, setGridOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const reasonField = useRef<HTMLInputElement>(null);
  const movements = useMovements(productId, version);
  const phone = usePhone();

  const load = useCallback((signal?: AbortSignal) => getProductSheet(productId, signal).then(
    (d) => { setData(d); setDraft(draftOf(d)); setReason(""); setError(null); setStale(false); },
    (e: unknown) => { if (!signal?.aborted) setError(e instanceof Error ? e.message : "No pudimos cargar el producto. Recarga la página."); },
  ), [productId]);
  useEffect(() => {
    const ctrl = new AbortController();
    void load(ctrl.signal);
    getCatalogCategories(ctrl.signal).then((r) => setCategories(r.categories), () => undefined);
    window.scrollTo(0, 0);
    return () => ctrl.abort();
  }, [load]);

  const changes = useMemo(() => (data && draft ? changesOf(data, draft) : {}), [data, draft]);
  const dirty = Object.keys(changes).length > 0;
  useEffect(() => {
    guardRef.current = () => !dirty || askConfirm({ title: "¿Salir sin guardar?", body: "Perderás los cambios de este producto.", ok: "Salir sin guardar", cancel: "Seguir editando", danger: true });
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { guardRef.current = null; window.removeEventListener("beforeunload", warn); };
  }, [dirty, guardRef]);

  const back = { label: "Productos y precios", onClick: onBack };
  if (!data || !draft) return (
    <>
      <AdminHead title="Producto" detail="Fotos, tallas, stock y precio." back={back} />
      {error ? <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p> : <p role="status" className={p.muted}>Cargando producto…</p>}
    </>
  );

  const edit = (change: Partial<Draft>) => { onNotice(null); setDraft((d) => d && { ...d, ...change }); };
  const hasSizes = draft.sizes.length > 0 || gridOpen;
  const stock = draft.presentations.length ? null : draft.sizes.length ? total(draft) : data.stock;
  const summary = stock === null ? "Sin control de stock" : units(stock);

  async function save() {
    if (!data || !draft || busy || !dirty) return;
    const problem = invalid(draft, data.variants.sizes.length > 0);
    if (problem) { setError(problem); return; }
    if (reason.trim().length < 5) { setError("Escribe el motivo del cambio, con 5 letras o más. Queda en el registro de la sucursal."); reasonField.current?.focus(); return; }
    setBusy(true); setError(null);
    try {
      await saveProductSheet(productId, { revision: data.revision, reason: reason.trim(), ...changes });
      await load();
      setGridOpen(false);
      setVersion((n) => n + 1);
      onSaved(`Guardamos los cambios de ${draft.name.trim()}.`);
      window.scrollTo(0, 0);
    } catch (e) {
      setStale(e instanceof FlashApiError && e.status === 409);
      setError(e instanceof Error && e.message ? e.message : "No pudimos guardar. Recarga la página y revisa si el cambio quedó.");
    } finally { setBusy(false); }
  }
  /** Units adjusted on their own: only the stock moves, what is being edited stays. */
  async function adjusted(message: string) {
    setPanel(null); setVersion((n) => n + 1);
    try {
      const d = await getProductSheet(productId);
      setData((old) => old && { ...old, stock: d.stock, variants: { ...old.variants, revision: d.variants.revision } });
    } catch { setStale(true); setError("El ajuste se guardó, pero no pudimos mostrar el stock nuevo. Recarga el producto."); }
    onSaved(message);
  }

  const availability = (
    <section className={p.card} aria-labelledby="sheet-available">
      <div className={p.cardTop}>
        <div><h2 id="sheet-available">Disponible</h2>{phone && <p className={p.muted}>{draft.available ? "Se ve en la tienda y en Caja." : "Se ve como agotada."}</p>}</div>
        <button type="button" role="switch" aria-checked={draft.available} aria-labelledby="sheet-available" className={p.toggle} disabled={busy}
          onClick={() => edit({ available: !draft.available, presentations: draft.presentations.map((x) => ({ ...x, available: !draft.available })) })}><span className={p.track} aria-hidden="true" /></button>
      </div>
      {!phone && <p className={p.muted}>Tus clientes pueden pedirla. Si la apagas, se ve como agotada.</p>}
    </section>
  );
  const stockCard = draft.presentations.length ? (
    <Presentations draft={draft} edit={edit} locked={data.priceLocked} />
  ) : !hasSizes ? (
    <section className={p.card} aria-labelledby="sheet-stock">
      <div className={p.cardTop}><h2 id="sheet-stock">Stock</h2><p>{summary}</p></div>
      <p className={p.muted}>{data.stock === null ? "Se vende sin límite. Ajusta el stock para que cada pedido descuente sus unidades." : "Cada pedido aparta sus unidades. Con 0 se muestra agotado."}</p>
      <div className={p.rowGroup}>
        <button type="button" className={a.button} onClick={() => setPanel("stock")}><Icon name="box" />Ajustar stock</button>
        {!data.priceLocked && <button type="button" className={a.button} onClick={() => setGridOpen(true)}><NavIcon name="plus" size={18} />Agregar tallas o colores</button>}
      </div>
    </section>
  ) : phone && !gridOpen ? <PhoneStock draft={draft} edit={edit} onGrid={() => { setGridOpen(true); window.scrollTo(0, 0); }} /> : <SizeGrid draft={draft} edit={edit} />;

  const bar = (
    <div className={p.saveBar}>
      <label className={p.field}>Motivo del cambio<input ref={reasonField} className={p.input} maxLength={200} placeholder="Ej.: llegó mercadería nueva" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <button type="button" className={a.button} disabled={busy || !dirty} onClick={() => { setDraft(draftOf(data)); setReason(""); setError(null); setGridOpen(false); }}>Descartar</button>
      <button type="submit" className={a.dark} disabled={busy || !dirty} aria-busy={busy}>{busy ? "Guardando…" : "Guardar cambios"}</button>
    </div>
  );
  const messages = <>
    {error && <div role="alert" className={`${s.notice} ${s.bad}`} style={{ marginBottom: 16 }}>{error}{stale && <> <button type="button" className={p.link} onClick={() => { setVersion((n) => n + 1); void load(); }}>Recargar el producto</button></>}</div>}
    {notice && !error && <p role="status" className={`${s.notice} ${s.ok}`} style={{ marginBottom: 16 }}>{notice}</p>}
  </>;

  // On a phone the sizes, colours and own prices are a screen of their own; everything is still saved together.
  if (phone && gridOpen) return (
    <form className={p.withBar} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <AdminHead title="Tallas, colores y precios" detail={data.name} phone={data.name} back={{ label: data.name, onClick: () => setGridOpen(false) }} />
      {messages}
      <SizeGrid draft={draft} edit={edit} />
      {bar}
    </form>
  );

  return (
    <>
    <form className={p.withBar} noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <AdminHead title={data.name} detail={`${summary}. ${data.available ? "Se ve en la tienda y en Caja." : "No se puede pedir."}`} phone={summary} back={back}
        actions={<a className={a.button} href={`${storeHref}?producto=${encodeURIComponent(productId)}`} target="_blank" rel="noopener" aria-label="Ver en la tienda"><AdminIcon name="external" /><span className={a.long}>Ver en la tienda</span></a>} />
      {messages}
      <div className={p.sheet}>
        <div className={p.main}>
          {phone && availability}
          {stockCard}
          <Photos draft={draft} edit={edit} max={data.maxPhotos} name={data.name} onError={(e) => setError(e instanceof Error ? e.message : "No se pudo subir la foto. Prueba con una imagen JPG o PNG.")} />
          <section className={p.card} aria-labelledby="sheet-data">
            <h2 id="sheet-data">Datos</h2>
            <label className={p.field}>Nombre<input className={p.input} maxLength={85} value={draft.name} onChange={(e) => edit({ name: e.target.value })} /></label>
            <div className={p.two}>
              <label className={p.field}>Categoría
                <select className={p.input} value={draft.categoryId} disabled={data.priceLocked || !categories.length} onChange={(e) => edit({ categoryId: e.target.value })}>
                  {!categories.length && <option value={draft.categoryId}>Cargando…</option>}
                  {categories.filter((c) => c.active || c.id === data.categoryId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              {!draft.presentations.length && <label className={p.field}>Precio (Bs)<input className={p.input} inputMode="decimal" readOnly={data.priceLocked} aria-invalid={!validPrice(draft.price)} value={draft.price} onChange={(e) => edit({ price: typedPrice(e.target.value) })} /></label>}
            </div>
            {data.priceLocked && <p className={p.muted}>Salsas: dos incluidas y Bs 7 por cada adicional.</p>}
            <label className={p.field}>Descripción (opcional)<textarea className={p.input} maxLength={1000} value={draft.description} onChange={(e) => edit({ description: e.target.value.replace(/[\r\n]+/g, " ") })} /></label>
          </section>
          {phone && <>
            <button type="button" className={p.plainRow} onClick={() => setPanel("movements")}><Icon name="history" /><span>Movimientos de stock</span><NavIcon name="chevron" size={18} /></button>
            <button type="button" className={p.plainRow} data-danger onClick={() => setPanel("delete")}><Icon name="trash" /><span>Eliminar producto</span></button>
          </>}
        </div>
        {!phone && (
          <div className={p.side}>
            {availability}
            <section className={p.card} aria-labelledby="sheet-movements">
              <h2 id="sheet-movements">Últimos movimientos</h2>
              <MovementList movements={movements} limit={3} />
              {(movements.list?.length ?? 0) > 0 && <button type="button" className={a.button} onClick={() => setPanel("movements")}>Ver todos los movimientos</button>}
            </section>
            <section className={p.card} aria-labelledby="sheet-delete">
              <h2 id="sheet-delete">Eliminar producto</h2>
              <p className={p.muted}>Deja de verse en la tienda y en Caja. Los pedidos y ventas anteriores se conservan.</p>
              <button type="button" className={`${a.button} ${a.danger}`} onClick={() => setPanel("delete")}><Icon name="trash" />Eliminar producto</button>
            </section>
          </div>
        )}
      </div>
      {bar}
    </form>
    {/* The panels hold their own forms, so they stay out of this one. */}
    {panel === "stock" && <AdminStockAdjust productId={productId} name={data.name} stock={data.stock} onClose={() => setPanel(null)} onSaved={(m) => void adjusted(m)} />}
    {panel === "movements" && <AdminStockMovements name={data.name} movements={movements} onClose={() => setPanel(null)} />}
    {panel === "delete" && <AdminProductDelete productId={productId} name={data.name} onClose={() => setPanel(null)} onDeleted={(m) => { guardRef.current = null; onDeleted(m); }} />}
    </>
  );
}

type Editing = { draft: Draft; edit: (change: Partial<Draft>) => void };
const Dot = ({ hex }: { hex?: string | null }) => <span className={p.dot} style={{ background: hex ?? "var(--blanco)" }} aria-hidden="true" />;
const cleanName = (v: string) => v.trim().replace(/\s+/g, " ");
const units5 = (v: string) => v.replace(/\D/g, "").slice(0, 5);

/** «Tallas, colores y stock»: one box per colour and size, and an optional own price per size. */
function SizeGrid({ draft, edit }: Editing) {
  const { colors, sizes, stock, sizePrice } = draft;
  const [newColor, setNewColor] = useState<{ name: string; hex: string } | null>(null);
  const [newSize, setNewSize] = useState<string | null>(sizes.length ? null : "");
  const price = validPrice(draft.price) ? formatMoney(Number(draft.price), "BOB") : "Precio";
  function addColor() {
    const name = cleanName(newColor?.name ?? "");
    if (!newColor || !name || colors.some((c) => c.name.toLocaleLowerCase("es") === name.toLocaleLowerCase("es"))) return;
    // The first colour takes over the stock typed while the garment had sizes only.
    const next = colors.length ? stock : Object.fromEntries(Object.entries(stock).map(([k, v]) => [k.startsWith("\u0000") ? name + k : k, v]));
    edit({ colors: [...colors, { name, hex: newColor.hex }], stock: next });
    setNewColor(null);
  }
  function addSize() {
    const size = cleanName(newSize ?? "").toLocaleUpperCase("es");
    if (!size || sizes.some((z) => z.toLocaleLowerCase("es") === size.toLocaleLowerCase("es"))) return;
    edit({ sizes: [...sizes, size] });
    setNewSize("");
  }
  const onEnter = (action: () => void) => (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); action(); } };
  return (
    <section className={p.card} aria-labelledby="sheet-sizes">
      <div className={p.cardTop}><h2 id="sheet-sizes">Tallas, colores y stock</h2><p>Stock total: {total(draft)}</p></div>
      <div className={p.rowGroup} role="group" aria-label="Colores">
        {colors.map((c) => <span key={c.name} className={p.tag}><Dot hex={c.hex} />{c.name}<button type="button" aria-label={`Quitar el color ${c.name}`} onClick={() => edit({ colors: colors.filter((x) => x !== c), photos: draft.photos.map((x) => (x.color === c.name ? { ...x, color: null } : x)) })}><NavIcon name="x" size={16} /></button></span>)}
        {newColor ? (
          <span className={p.adder}>
            <input type="color" className={p.picker} aria-label="Muestra del color nuevo" value={newColor.hex} onChange={(e) => setNewColor({ ...newColor, hex: e.target.value })} />
            <input type="text" autoFocus className={p.input} placeholder="Ej.: Celeste" maxLength={40} aria-label="Nombre del color nuevo" value={newColor.name} onChange={(e) => setNewColor({ ...newColor, name: e.target.value })} onKeyDown={onEnter(addColor)} />
            <button type="button" className={a.button} onClick={addColor}>Agregar</button>
          </span>
        ) : <button type="button" className={p.link} onClick={() => setNewColor({ name: "", hex: "#9DB9D6" })}><NavIcon name="plus" size={18} />Agregar color</button>}
      </div>
      <div className={p.rowGroup} role="group" aria-label="Tallas">
        {sizes.map((z) => <span key={z} className={p.tag}>{z}<button type="button" aria-label={`Quitar la talla ${z}`} onClick={() => edit({ sizes: sizes.filter((x) => x !== z) })}><NavIcon name="x" size={16} /></button></span>)}
        {newSize !== null ? (
          <span className={p.adder}>
            <input type="text" className={p.input} placeholder="Ej.: M o 38" maxLength={20} aria-label="Talla nueva" value={newSize} onChange={(e) => setNewSize(e.target.value)} onKeyDown={onEnter(addSize)} />
            <button type="button" className={a.button} onClick={addSize}>Agregar</button>
          </span>
        ) : <button type="button" className={p.link} onClick={() => setNewSize("")}><NavIcon name="plus" size={18} />Agregar talla</button>}
      </div>
      {sizes.length > 0 && (
        <div className={p.gridWrap}>
          <table className={p.grid}>
            <caption className="sr-only">Precio y stock por color y talla</caption>
            <thead><tr><th scope="col">Color</th>{sizes.map((z) => <th key={z} scope="col">Talla {z}</th>)}</tr></thead>
            <tbody>
              <tr>
                <th scope="row">Precio</th>
                {sizes.map((z) => <td key={z}><input className={p.cell} inputMode="decimal" placeholder={price} aria-label={`Precio de la talla ${z}, vacío: ${price}`} aria-invalid={!!sizePrice[z] && !validPrice(sizePrice[z])} value={sizePrice[z] ?? ""} onChange={(e) => edit({ sizePrice: { ...sizePrice, [z]: typedPrice(e.target.value) } })} /></td>)}
              </tr>
              {rowsOf(draft).map((c) => (
                <tr key={c?.name ?? "-"}>
                  <th scope="row"><span className={p.rowName}>{c && <Dot hex={c.hex} />}{c?.name ?? "Stock"}</span></th>
                  {sizes.map((z) => {
                    const k = key(c?.name ?? null, z), out = !Number(stock[k]);
                    return (
                      <td key={z}><div className={p.cellWrap}>
                        <input className={p.cell} inputMode="numeric" data-out={out || undefined} placeholder="0" value={stock[k] ?? ""} aria-label={`Stock de ${c ? `${c.name}, ` : ""}talla ${z}${out ? " (agotada)" : ""}`} onChange={(e) => edit({ stock: { ...stock, [k]: units5(e.target.value) } })} />
                        {out && <span className={p.outWord} aria-hidden="true">0, agotada</span>}
                      </div></td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className={p.muted}>En 0, la tienda muestra la talla tachada y no se puede pedir. Escribe un precio solo si esa talla cuesta distinto.</p>
    </section>
  );
}

/** SCEve «Tallas y stock»: on a phone, one colour at a time with − and +. */
function PhoneStock({ draft, edit, onGrid }: Editing & { onGrid: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const color = draft.colors.find((c) => c.name === picked) ?? draft.colors[0] ?? null;
  return (
    <section className={p.card} aria-labelledby="sheet-sizes">
      <div className={p.cardTop}><h2 id="sheet-sizes">Tallas y stock</h2><p>Total: {total(draft)}</p></div>
      {draft.colors.length > 0 && (
        <div className={p.colorTabs} role="group" aria-label="Color">
          {draft.colors.map((c) => <button key={c.name} type="button" aria-pressed={c === color} onClick={() => setPicked(c.name)}><Dot hex={c.hex} />{c.name}, {colorTotal(draft, c.name)}</button>)}
        </div>
      )}
      <div>
        {draft.sizes.map((z) => {
          const k = key(color?.name ?? null, z), n = Number(draft.stock[k]) || 0;
          const set = (value: string) => edit({ stock: { ...draft.stock, [k]: value } });
          const label = `${color ? `${color.name}, ` : ""}talla ${z}`;
          return (
            <div key={z} className={p.stepRow}>
              <div><p className={p.name}>Talla {z}</p>{n ? <p className={p.muted}>{validPrice(draft.sizePrice[z] || draft.price) ? formatMoney(Number(draft.sizePrice[z] || draft.price), "BOB") : ""}</p> : <p className={`${p.muted} ${p.bad}`}>Agotada</p>}</div>
              <div className={p.stepper}>
                <button type="button" aria-label={`Quitar una de ${label}`} disabled={n === 0} onClick={() => set(String(n - 1))}><NavIcon name="minus" size={18} /></button>
                <input inputMode="numeric" aria-label={`Stock de ${label}`} placeholder="0" value={draft.stock[k] ?? ""} onChange={(e) => set(units5(e.target.value))} />
                <button type="button" aria-label={`Sumar una a ${label}`} disabled={n >= 99999} onClick={() => set(String(n + 1))}><NavIcon name="plus" size={18} /></button>
              </div>
            </div>
          );
        })}
      </div>
      <button type="button" className={a.button} onClick={onGrid}>Cambiar tallas, colores y precios</button>
    </section>
  );
}

/** A product sold in sizes with their own price (not clothing). */
function Presentations({ draft, edit, locked }: Editing & { locked: boolean }) {
  const change = (id: string, value: Partial<ProductPresentation>) => {
    const presentations = draft.presentations.map((x) => (x.id === id ? { ...x, ...value } : x));
    edit({ presentations, available: presentations.some((x) => x.available) });
  };
  return (
    <section className={p.card} aria-labelledby="sheet-offers">
      <h2 id="sheet-offers">Tamaños y precios</h2>
      {draft.presentations.map((x) => (
        <div key={x.id} className={p.offer}>
          <p className={p.name}>{x.label}</p>
          <label className={p.field}>Precio (Bs)<input className={p.input} inputMode="decimal" readOnly={locked} aria-label={`Precio de ${x.label}`} aria-invalid={!validPrice(x.price)} value={x.price} onChange={(e) => change(x.id, { price: typedPrice(e.target.value) })} /></label>
          <button type="button" role="switch" aria-checked={x.available} aria-label={`${x.label} disponible`} className={p.toggle} onClick={() => change(x.id, { available: !x.available })}><span className={p.track} aria-hidden="true" /><span aria-hidden="true">{x.available ? "Sí" : "No"}</span></button>
        </div>
      ))}
    </section>
  );
}

function Photos({ draft, edit, max, name, onError }: Editing & { max: number; name: string; onError: (e: unknown) => void }) {
  const { photos, colors } = draft;
  const [dragging, setDragging] = useState<number | null>(null);
  // An upload can end after another change: it adds to the photos of that moment.
  const latest = useRef(photos);
  useEffect(() => { latest.current = photos; }, [photos]);
  const move = (from: number, to: number) => {
    const next = [...photos];
    next.splice(to, 0, ...next.splice(from, 1));
    edit({ photos: next });
  };
  return (
    <section className={p.card} aria-labelledby="sheet-photos">
      <div className={p.cardTop}><h2 id="sheet-photos">Fotos</h2><p className={p.muted}>{photos.length} de {max}</p></div>
      <ul className={p.photos}>
        {photos.map((x, i) => (
          <li key={x.imageId} className={p.photo} data-dragging={dragging === i || undefined} onDragOver={(e) => { if (dragging !== null) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (dragging !== null && dragging !== i) move(dragging, i); setDragging(null); }}>
            <div className={p.picture} draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDragging(i); }} onDragEnd={() => setDragging(null)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the API, already resized */}
              <img src={x.url} alt={`Foto ${i + 1} de ${name}`} draggable={false} />
              {i === 0 && <span className={p.cover}>Portada</span>}
              <div className={p.photoMenu}><RowMenu label={`Más acciones de la foto ${i + 1}`} items={[
                { label: "Mover antes", icon: "left", disabled: i === 0, onSelect: () => move(i, i - 1) },
                { label: "Mover después", icon: "right", disabled: i === photos.length - 1, onSelect: () => move(i, i + 1) },
                { label: "Quitar foto", icon: "trash", danger: true, onSelect: () => edit({ photos: photos.filter((_, n) => n !== i) }) },
              ]} /></div>
            </div>
            {colors.length > 0 && (
              <select className={p.input} aria-label={`Color de la foto ${i + 1}`} value={x.color ?? ""} onChange={(e) => edit({ photos: photos.map((y, n) => (n === i ? { ...y, color: e.target.value || null } : y)) })}>
                <option value="">Todos</option>
                {colors.map((c) => <option key={c.name}>{c.name}</option>)}
              </select>
            )}
          </li>
        ))}
        {photos.length < max && (
          <li><FileButton label="Agregar foto" className={p.addPhoto} icon={<NavIcon name="plus" size={24} />} onUploaded={async (id) => { if (!latest.current.some((x) => x.imageId === id)) edit({ photos: [...latest.current, { imageId: id, url: `/api/v1/catalog/images/${id}`, color: null }] }); }} onError={onError} /></li>
        )}
      </ul>
      <p className={p.muted}>La primera es la portada. En los tres puntos cambias el orden o quitas la foto.{colors.length > 0 && " Elige el color que muestra cada una."}</p>
    </section>
  );
}
