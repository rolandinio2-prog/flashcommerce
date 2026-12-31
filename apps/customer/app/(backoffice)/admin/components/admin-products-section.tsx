"use client";

import { useCallback, useContext, useEffect, useMemo, useState } from "react";

import { type BranchCatalogProduct, getBranchCatalog, getProductCreationOptions, getProductSheet, saveProductSheet } from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import { NavIcon } from "../../ops/components/ops-strip";
import { CATALOG_CHANGED, Icon } from "./admin-catalog-setup";
import { AdminProductCreate, type LeaveGuard } from "./admin-product-lifecycle";
import AdminProductSheet from "./admin-product-sheet";
import { LOW_STOCK, units } from "./admin-product-stock";
import { AdminHead, AdminIcon, AdminPanel, AdminShellContext, usePhone } from "./admin-shell";
import a from "./admin-shell.module.css";
import p from "./admin-product-sheet.module.css";
import s from "./admin.module.css";

type Row = { product: BranchCatalogProduct; sizes: BranchCatalogProduct[] };
type StockState = "OUT" | "LOW" | null;

const distinct = (list: (string | null | undefined)[]) => [...new Set(list.filter((x): x is string => !!x))];
const isGarment = (row: Row) => row.sizes.length > 0 && row.sizes.every((x) => x.variant);
const isAvailable = (row: Row) => (row.sizes.length ? row.sizes.some((x) => x.available) : row.product.available);

function priceText(row: Row) {
  const prices = [...new Set((row.sizes.length ? row.sizes : [row.product]).map((x) => Number(x.price)))].sort((x, y) => x - y);
  const money = (n: number) => formatMoney(n, row.product.currency);
  return prices.length > 1 ? `${money(prices[0])} a ${money(prices[prices.length - 1])}` : money(prices[0]);
}
/** «Blusas. Tallas S, M, L, 2 colores.» */
function describe(row: Row) {
  const { category } = row.product;
  if (isGarment(row)) {
    const sizes = distinct(row.sizes.map((x) => x.size));
    const colors = distinct(row.sizes.map((x) => x.color)).length;
    return `${category}. ${sizes.length === 1 ? "Talla" : "Tallas"} ${sizes.join(", ")}${colors ? `, ${colors} ${colors === 1 ? "color" : "colores"}` : ""}.`;
  }
  return row.sizes.length ? `${category}. ${row.sizes.length} ${row.sizes.length === 1 ? "tamaño" : "tamaños"}.` : `${category}.`;
}
/** Stock of a row: own units, or the sum of its sizes; null when nothing tracks stock. */
function rowStock(row: Row): { units: number; state: StockState; soldOut: string | null } | null {
  const tracked = (row.sizes.length ? row.sizes : [row.product]).filter((x) => x.stock !== null && x.stock !== undefined);
  if (!tracked.length) return null;
  const total = tracked.reduce((n, x) => n + (x.stock ?? 0), 0);
  const out = row.sizes.length ? tracked.filter((x) => x.stock === 0) : [];
  const soldOut = !out.length || !total ? null : !isGarment(row) ? (out.length === 1 ? "1 tamaño agotado" : `${out.length} tamaños agotados`)
    : out.length === 1 && !out[0].color ? `Talla ${out[0].size} agotada` : out.length === 1 ? "1 talla agotada" : `${out.length} tallas agotadas`;
  return { units: total, state: total === 0 ? "OUT" : total <= LOW_STOCK ? "LOW" : null, soldOut };
}

/** T8 «Productos y precios» (yK52D, YCSEI, O3i7Y): the list, and one page with everything of a product. */
export default function AdminProductsSection({ storeHref, open, onOpen, guardRef }: { storeHref: string; open: string | null; onOpen: (id: string | null) => void; guardRef: LeaveGuard }) {
  const { go } = useContext(AdminShellContext);
  const [products, setProducts] = useState<BranchCatalogProduct[] | null>(null);
  /** A product always goes in a visible category: until there is one, «Nuevo producto» waits. Null while it loads. */
  const [canCreate, setCanCreate] = useState<boolean | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [stockFilter, setStockFilter] = useState<StockState>(null);
  const [switching, setSwitching] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const phone = usePhone();

  const load = useCallback(() => getBranchCatalog().then((r) => { setProducts(r.products); setError(null); }, () => setError("No pudimos cargar los productos. Verifica tu sesión de administrador y recarga la página.")), []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const ctrl = new AbortController();
    // If this check fails the form still opens: it loads the categories again and explains the problem.
    getProductCreationOptions(ctrl.signal).then((r) => setCanCreate(r.categories.length > 0), () => { if (!ctrl.signal.aborted) setCanCreate(true); });
    return () => ctrl.abort();
  }, []);

  const rows = useMemo<Row[]>(() => {
    const all = products ?? [];
    return all.filter((x) => !x.parentId).map((x) => ({ product: x, sizes: all.filter((c) => c.parentId === x.id) }));
  }, [products]);
  const categories = useMemo(() => distinct(rows.map((r) => r.product.category)), [rows]);
  const inCategory = rows.filter((r) => !category || r.product.category === category);
  const tracked = rows.some((r) => rowStock(r) !== null);
  const needle = query.trim().toLocaleLowerCase("es");
  const visible = inCategory.filter((r) => (!stockFilter || rowStock(r)?.state === stockFilter) && `${r.product.name} ${r.product.category}`.toLocaleLowerCase("es").includes(needle));
  const soldOut = rows.filter((r) => rowStock(r)?.state === "OUT").length;

  function changed(message: string) {
    setNotice(message);
    void load();
    window.dispatchEvent(new Event(CATALOG_CHANGED));
  }

  if (open === "new") return <AdminProductCreate guardRef={guardRef} onBack={() => onOpen(null)} onCreated={(id, m) => { changed(m); onOpen(id); }} />;
  if (open) return <AdminProductSheet key={open} productId={open} storeHref={storeHref} guardRef={guardRef} notice={notice} onNotice={setNotice} onBack={() => { setNotice(null); onOpen(null); }} onSaved={changed} onDeleted={(m) => { changed(m); onOpen(null); }} />;

  const totals = `${rows.length} ${rows.length === 1 ? "producto" : "productos"}`;
  const filters: [StockState, string, number][] = [[null, "Todas", inCategory.length], ["LOW", "Quedan pocas", inCategory.filter((r) => rowStock(r)?.state === "LOW").length], ["OUT", "Agotadas", inCategory.filter((r) => rowStock(r)?.state === "OUT").length]];
  return (
    <>
      <AdminHead title="Productos y precios" detail="En Editar está todo lo de una prenda: fotos, tallas, stock y precio."
        compact={products ? `${totals}${soldOut ? `, ${soldOut} ${soldOut === 1 ? "agotado" : "agotados"}` : ""}.` : "Fotos, tallas, stock y precio."} phone={products ? totals : "Fotos, tallas, stock y precio"}
        actions={<button type="button" className={a.dark} aria-label="Nuevo producto" disabled={!canCreate} aria-describedby={canCreate === false ? "needs-category" : undefined} onClick={() => { setNotice(null); onOpen("new"); }}><NavIcon name="plus" size={18} /><span className={a.long}>Nuevo producto</span><span className={a.short}>Nuevo</span></button>} />
      {error && <p role="alert" className={`${s.notice} ${s.bad}`} style={{ marginBottom: 16 }}>{error}</p>}
      {notice && <p role="status" className={`${s.notice} ${s.ok}`} style={{ marginBottom: 16 }}>{notice}</p>}
      {canCreate === false && (
        <section className={p.card} style={{ marginBottom: 16 }} aria-labelledby="needs-category-title">
          <h2 id="needs-category-title">Primero crea una categoría</h2>
          <p id="needs-category" className={p.muted}>Cada producto va en una categoría. Cuando tengas al menos una encendida, se activa «Nuevo producto».</p>
          <div><button type="button" className={a.button} onClick={() => go("catalog")}>Ir a Categorías y tallas</button></div>
        </section>
      )}
      {products === null ? !error && <p role="status" className={p.muted}>Cargando productos…</p> : rows.length === 0 ? canCreate !== false && (
        <div className={p.card}><h2>Todavía no hay productos</h2><p className={p.muted}>Crea el primero con «Nuevo producto». Después agregas sus fotos, tallas y colores.</p></div>
      ) : (
        <>
          <div className={p.tools}>
            <label className={p.search}><NavIcon name="search" size={18} /><input type="search" placeholder="Nombre o categoría" aria-label="Buscar producto" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
            {tracked && (
              <div className={p.stockFilters} role="group" aria-label="Stock">
                {filters.map(([value, label, n]) => <button key={label} type="button" aria-pressed={stockFilter === value} onClick={() => setStockFilter(value)}>{label}, {n}</button>)}
              </div>
            )}
            {categories.length > 1 && (
              <label className={p.category} data-on={category ? "" : undefined}>
                <i className={p.slider}><AdminIcon name="sliders" size={20} /></i>
                <span>{category || <><span className={p.wide}>Todas las categorías</span><span className={p.medium}>Categoría</span></>}</span>
                <span className={p.down}><NavIcon name="chevron" size={16} /></span>
                <select aria-label="Categoría" value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="">Todas las categorías</option>
                  {categories.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
            )}
          </div>
          {visible.length === 0 ? <div className={p.card}><p className={p.muted}>No hay productos para esta búsqueda.</p></div> : phone ? (
            <ul className={p.cards}>
              {visible.map((row) => (
                <li key={row.product.id}>
                  <button type="button" aria-label={`Editar ${row.product.name}`} aria-describedby={`product-${row.product.id}`} onClick={() => { setNotice(null); onOpen(row.product.id); }}>
                    <Thumb url={row.product.imageUrl} />
                    <span id={`product-${row.product.id}`}><span className={p.name}>{row.product.name}</span><span className={p.price}>{priceText(row)}</span><PhoneStock row={row} /></span>
                    <NavIcon name="chevron" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className={p.tableCard}>
              <table className={p.table}>
                <thead><tr><th scope="col">Producto</th><th scope="col">Precio</th><th scope="col">Stock</th><th scope="col">Disponible</th><th scope="col"><span className="sr-only">Acciones</span></th></tr></thead>
                <tbody>
                  {visible.map((row) => {
                    const { product } = row, on = isAvailable(row), st = rowStock(row);
                    return (
                      <tr key={product.id}>
                        <td><div className={p.product}><Thumb url={product.imageUrl} /><div><p className={p.name}>{product.name}</p><p className={p.muted}>{describe(row)}</p></div></div></td>
                        <td className={p.price}>{priceText(row)}</td>
                        <td>
                          <p className={p.strong}>{st ? units(st.units) : "Sin control"}</p>
                          {!st ? <p className={p.small}>Se vende sin límite</p> : st.state === "OUT" ? <span className={`${p.chip} ${p.chipOut}`}>Agotado</span> : st.state === "LOW" ? <span className={p.chip}>Quedan pocas</span> : st.soldOut && <p className={p.small}>{st.soldOut}</p>}
                        </td>
                        <td><button type="button" role="switch" aria-checked={on} aria-label={`${product.name} disponible`} className={p.toggle} onClick={() => { setNotice(null); setSwitching(row); }}><span className={p.track} aria-hidden="true" /><span aria-hidden="true">{on ? "Sí" : "No"}</span></button></td>
                        <td><button type="button" className={a.button} aria-label={`Editar ${product.name}`} onClick={() => { setNotice(null); onOpen(product.id); }}>Editar</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className={p.foot}>Cada pedido aparta sus unidades, en la tienda y en Caja. Si se cancela o no se paga a tiempo, vuelven al stock.</p>
        </>
      )}
      {switching && <AvailabilityPanel row={switching} onClose={() => setSwitching(null)} onSaved={(m) => { setSwitching(null); changed(m); }} />}
    </>
  );
}

function Thumb({ url }: { url?: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- served by the API, already resized
  return <span className={p.thumb}>{url ? <img src={url} alt="" /> : <Icon name="image" />}</span>;
}

function PhoneStock({ row }: { row: Row }) {
  const st = rowStock(row);
  if (!isAvailable(row)) return <span className={`${p.muted} ${p.bad}`}>No disponible</span>;
  if (!st) return <span className={p.muted}>Sin control de stock</span>;
  if (st.state === "OUT") return <span className={`${p.muted} ${p.bad}`}>Agotado</span>;
  if (st.state === "LOW") return <span className={p.muted} style={{ color: "var(--tinta)", fontWeight: 600 }}>{st.units === 1 ? "Queda 1" : `Quedan ${st.units}`}</span>;
  return <span className={p.muted}>{units(st.units)}{st.soldOut ? `, ${st.soldOut.charAt(0).toLowerCase()}${st.soldOut.slice(1)}` : ""}</span>;
}

/** The switch of the list asks for the reason, which the audit of the branch keeps. */
function AvailabilityPanel({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: (message: string) => void }) {
  const { product } = row, next = !isAvailable(row);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (busy || reason.trim().length < 5) return;
    setBusy(true); setError(null);
    try {
      const { revision } = await getProductSheet(product.id);
      await saveProductSheet(product.id, { revision, reason, available: next });
      onSaved(next ? `${product.name} ya se puede pedir.` : `${product.name} ya no se puede pedir.`);
    } catch (e) { setError(e instanceof Error ? e.message : "No pudimos guardar. Recarga la página y revisa si el cambio quedó."); setBusy(false); }
  }
  return (
    <AdminPanel title={next ? `Encender ${product.name}` : `Apagar ${product.name}`} detail={next ? "Tus clientes podrán pedirlo en la tienda y en Caja." : "Se verá como agotado en la tienda y no se podrá vender en Caja."} busy={busy} onClose={onClose}
      actions={<><button type="button" className={a.button} disabled={busy} onClick={onClose}>Cancelar</button><button type="submit" form="availability" className={a.dark} disabled={busy || reason.trim().length < 5} aria-busy={busy}>{busy ? "Guardando…" : next ? "Encender" : "Apagar"}</button></>}>
      <form id="availability" className={a.stack} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <label className={p.field}>Motivo del cambio<input data-first required minLength={5} maxLength={200} disabled={busy} className={p.input} placeholder={next ? "Ej.: llegó mercadería nueva" : "Ej.: se acabó"} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      </form>
    </AdminPanel>
  );
}
