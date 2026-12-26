"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  type BranchCatalogProduct,
  getBranchCatalog,
  saveBranchCatalogProduct,
  setCatalogProductImage,
} from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import { CATALOG_CHANGED, FileButton, Icon, RowMenu } from "./admin-catalog-setup";
import AdminGarmentPhotos from "./admin-garment-photos";
import AdminGarmentVariants from "./admin-garment-variants";
import AdminProductLifecycle from "./admin-product-lifecycle";
import { AdminStockAdjust, AdminStockMovements, LOW_STOCK, units } from "./admin-product-stock";
import s from "./admin.module.css";

type Row = { product: BranchCatalogProduct; sizes: BranchCatalogProduct[] };
type Draft = { id: string; label: string; price: string; available: boolean; revision: string; priceLocked: boolean };

const sizeLabel = (parent: BranchCatalogProduct, child: BranchCatalogProduct) =>
  child.name.startsWith(parent.name) ? child.name.slice(parent.name.length).replace(/^[^\p{L}\p{N}]+/u, "") || child.name : child.name;

const isGarment = (row: Row) => row.sizes.length > 0 && row.sizes.every((p) => p.variant);
function priceText(row: Row) {
  if (isGarment(row)) {
    const prices = [...new Set(row.sizes.map((p) => Number(p.price)))].sort((a, b) => a - b);
    const money = prices.map((n) => formatMoney(n, row.product.currency)).join(" a ");
    return `${prices.length > 1 ? money : formatMoney(Number(row.product.price), row.product.currency)}, ${row.sizes.length} tallas y colores`;
  }
  const list = row.sizes.length ? row.sizes : [row.product];
  return list.map((p) => `${row.sizes.length ? sizeLabel(row.product, p) + " " : ""}${formatMoney(Number(p.price), p.currency)}`).join(", ");
}
/** Stock of a row: own units, or the sum of its sizes; null when nothing tracks stock. */
function rowStock(row: Row) {
  const list = row.sizes.length ? row.sizes : [row.product];
  const tracked = list.filter((p) => p.stock !== null && p.stock !== undefined);
  if (!tracked.length) return null;
  return { units: tracked.reduce((n, p) => n + (p.stock ?? 0), 0), soldOut: row.sizes.length ? tracked.filter((p) => p.stock === 0).length : 0 };
}
type StockState = "OUT" | "LOW" | null;
function stockState(row: Row): StockState {
  const st = rowStock(row);
  if (!st) return null;
  if (st.units === 0) return "OUT";
  return st.units <= LOW_STOCK ? "LOW" : null;
}
const isAvailable = (row: Row) => (row.sizes.length ? row.sizes.some((p) => p.available) : row.product.available);

/** W4 «Productos y precios»: table with photo, sizes and prices, availability, edit, photo and delete. */
export default function AdminProductsSection() {
  const [products, setProducts] = useState<BranchCatalogProduct[] | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [stockFilter, setStockFilter] = useState<StockState>(null);
  const [adjusting, setAdjusting] = useState<{ id: string; name: string; stock: number | null } | null>(null);
  const [movementsFor, setMovementsFor] = useState<Row | null>(null);
  const [editing, setEditing] = useState<{ row: Row; drafts: Draft[] } | null>(null);
  const [reason, setReason] = useState("");
  const [lifecycle, setLifecycle] = useState<{ product: BranchCatalogProduct | null } | null>(null);
  const [garment, setGarment] = useState<string | null>(null);
  const [photosFor, setPhotosFor] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => getBranchCatalog().then((r) => setProducts(r.products), () => setError("No pudimos cargar los productos. Verifica tu sesión de administrador y recarga la página.")), []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener(CATALOG_CHANGED, refresh);
    return () => window.removeEventListener(CATALOG_CHANGED, refresh);
  }, [load]);

  const rows = useMemo<Row[]>(() => {
    const all = products ?? [];
    return all.filter((p) => !p.parentId).map((p) => ({ product: p, sizes: all.filter((c) => c.parentId === p.id) }));
  }, [products]);
  const categories = useMemo(() => [...new Set(rows.map((r) => r.product.category))], [rows]);
  const tracked = rows.some((r) => rowStock(r) !== null);
  const visible = rows.filter((r) => (!category || r.product.category === category) && (!stockFilter || stockState(r) === stockFilter)
    && (r.product.name + " " + r.product.category).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  function openEdit(row: Row, available?: boolean) {
    const list = row.sizes.length ? row.sizes : [row.product];
    setEditing({ row, drafts: list.map((p) => ({ id: p.id, label: row.sizes.length ? sizeLabel(row.product, p) : "Precio", price: p.price, available: available ?? p.available, revision: p.revision, priceLocked: p.priceLocked })) });
    setReason(""); setNotice(null); setError(null);
  }

  async function saveEdit() {
    if (!editing || busy || reason.trim().length < 5) return;
    setBusy(true); setError(null);
    try {
      for (const d of editing.drafts) {
        const before = (products ?? []).find((p) => p.id === d.id);
        if (before && before.price === d.price && before.available === d.available) continue;
        await saveBranchCatalogProduct(d.id, { revision: d.revision, price: d.price, available: d.available, reason });
      }
      setNotice(`${editing.row.product.name} quedó guardado. Los pedidos anteriores conservan sus datos.`);
      setEditing(null); setReason("");
      await load();
    } catch {
      setError("No pudimos confirmar el guardado. Recarga la página y revisa si el cambio quedó antes de volver a guardar.");
    } finally { setBusy(false); }
  }

  function openAdjust(row: Row) {
    if (isGarment(row)) { setGarment(row.product.id); return; }
    setEditing(null); setNotice(null); setError(null);
    setAdjusting({ id: row.product.id, name: row.product.name, stock: row.product.stock ?? null });
  }

  async function setPhoto(product: BranchCatalogProduct, imageId: string | null) {
    setError(null); setNotice(null);
    await setCatalogProductImage(product.id, imageId);
    await load();
  }

  return (
    <div>
      <div className={s.toolbar}>
        <label className={s.searchBox}>
          <Icon name="search" />
          <input type="search" className={s.search} placeholder="Nombre o categoría" aria-label="Buscar producto" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {categories.length > 1 && (
          <div className={s.filters} role="group" aria-label="Categoría">
            <button type="button" className={s.filter} aria-pressed={category === null} onClick={() => setCategory(null)}>Todas, {rows.length}</button>
            {categories.map((c) => (
              <button key={c} type="button" className={s.filter} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}, {rows.filter((r) => r.product.category === c).length}</button>
            ))}
          </div>
        )}
        {tracked && (
          <div className={s.filters} role="group" aria-label="Stock">
            {([["LOW", "Quedan pocas"], ["OUT", "Agotadas"]] as const).map(([k, label]) => (
              <button key={k} type="button" className={s.filter} aria-pressed={stockFilter === k} onClick={() => setStockFilter(stockFilter === k ? null : k)}>{label}, {rows.filter((r) => stockState(r) === k).length}</button>
            ))}
          </div>
        )}
        <span className={s.spacer} />
        <button type="button" className={s.btnPrimary} disabled={busy || !!lifecycle} onClick={() => { setEditing(null); setLifecycle({ product: null }); }}>
          <Icon name="plus" />Nuevo producto
        </button>
      </div>

      {error && <p role="alert" className={`${s.notice} ${s.bad}`} style={{ marginBottom: 16 }}>{error}</p>}
      {notice && <p role="status" className={`${s.notice} ${s.ok}`} style={{ marginBottom: 16 }}>{notice}</p>}

      {lifecycle && (
        <AdminProductLifecycle product={lifecycle.product} onClose={() => setLifecycle(null)} onSaved={(m) => { setLifecycle(null); setNotice(m); void load(); window.dispatchEvent(new Event(CATALOG_CHANGED)); }} />
      )}

      {adjusting && (
        <AdminStockAdjust key={adjusting.id} productId={adjusting.id} name={adjusting.name} stock={adjusting.stock} onClose={() => setAdjusting(null)}
          onSaved={(m) => { setAdjusting(null); setMovementsFor(null); setNotice(m); void load(); window.dispatchEvent(new Event(CATALOG_CHANGED)); }} />
      )}
      {movementsFor && !adjusting && (
        <AdminStockMovements key={movementsFor.product.id} productId={movementsFor.product.id} onClose={() => setMovementsFor(null)}
          onAdjust={movementsFor.sizes.length ? null : () => openAdjust(movementsFor)} />
      )}

      {photosFor && (
        <AdminGarmentPhotos key={photosFor.id} productId={photosFor.id} productName={photosFor.name} onClose={() => setPhotosFor(null)}
          onSaved={(m) => { setPhotosFor(null); setNotice(m); void load(); window.dispatchEvent(new Event(CATALOG_CHANGED)); }} />
      )}
      {garment && (
        <AdminGarmentVariants key={garment} productId={garment} onClose={() => setGarment(null)}
          onSaved={(m) => { setGarment(null); setNotice(m); void load(); window.dispatchEvent(new Event(CATALOG_CHANGED)); }} />
      )}

      {editing && (
        <form className={s.panel} aria-labelledby="edit-product-title" onSubmit={(e) => { e.preventDefault(); void saveEdit(); }}>
          <div className={s.cardHead}>
            <h2 id="edit-product-title" className={s.cardTitle}>Editar {editing.row.product.name}</h2>
            <p className={s.help}>{editing.row.product.category}. Los precios van en bolivianos.</p>
          </div>
          <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
            {editing.drafts.map((d, i) => (
              <div key={d.id} className={s.priceRow}>
                <span className={s.itemName}>{d.label}</span>
                <label className={s.label}>Precio (Bs)
                  <input className={s.input} required inputMode="decimal" readOnly={d.priceLocked} value={d.price}
                    onChange={(e) => setEditing({ ...editing, drafts: editing.drafts.map((x, n) => n === i ? { ...x, price: e.target.value.replace(",", ".") } : x) })} />
                </label>
                <label className={s.check}>
                  <input type="checkbox" checked={d.available} onChange={(e) => setEditing({ ...editing, drafts: editing.drafts.map((x, n) => n === i ? { ...x, available: e.target.checked } : x) })} />
                  Disponible
                </label>
              </div>
            ))}
            {editing.drafts.some((d) => d.priceLocked) && <p className={s.help}>Salsas: dos incluidas y Bs 7 por cada adicional.</p>}
            <label className={s.label}>Motivo del cambio
              <input className={s.input} required minLength={5} maxLength={200} placeholder="Ej.: subió el precio del pollo" value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <p className={s.help}>No incluyas datos personales. El cambio se registra para esta sucursal.</p>
          </fieldset>
          <div className={s.end}>
            <button type="button" className={s.btn} disabled={busy} onClick={() => setEditing(null)}>Cancelar</button>
            <button type="submit" className={s.btnPrimary} disabled={busy || reason.trim().length < 5}>{busy ? "Guardando…" : "Guardar cambios"}</button>
          </div>
        </form>
      )}

      {products === null && !error ? <p role="status" className={s.help}>Cargando productos…</p> : rows.length === 0 ? (
        <div className={s.card}><p className={s.help}>Todavía no hay productos. Crea el primero con «Nuevo producto».</p></div>
      ) : (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr><th>Foto</th><th>Producto</th><th>Categoría</th><th>Presentaciones y precios</th><th>Stock</th><th>Disponible</th><th><span className="sr-only">Acciones</span></th></tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const p = row.product;
                const on = isAvailable(row);
                return (
                  <tr key={p.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- served by the API, already resized */}
                    <td><span className={s.thumb}>{p.imageUrl ? <img src={p.imageUrl} alt="" /> : <Icon name="image" />}</span></td>
                    <td>
                      <p className={s.itemName}>{p.name}</p>
                      {!p.imageUrl && <p className={s.help}>Sin foto todavía.</p>}
                    </td>
                    <td>{p.category}</td>
                    <td>{priceText(row)}</td>
                    <td><StockCell row={row} /></td>
                    <td>
                      <button type="button" className={s.switchCell} title="Para cambiarlo te pedimos un motivo" aria-label={`${p.name}: ${on ? "disponible, toca para marcar agotado" : "agotado, toca para marcar disponible"}`} onClick={() => (isGarment(row) ? setGarment(p.id) : openEdit(row, !on))}>
                        <span className={`${s.switch} ${on ? s.switchOn : ""}`} aria-hidden="true" />
                        <span className={on ? "" : s.soldOut}>{on ? "Sí" : "Agotado"}</span>
                      </button>
                    </td>
                    <td>
                      <div className={s.rowActions}>
                        <button type="button" className={s.btn} aria-label={`Editar ${p.name}`} onClick={() => (isGarment(row) ? setGarment(p.id) : openEdit(row))}>{isGarment(row) ? "Tallas" : "Editar"}</button>
                        <FileButton label={p.imageUrl ? `Cambiar foto de ${p.name}` : `Subir foto de ${p.name}`} className={`${s.btn} sr-only`} onError={() => setError("No se pudo subir la foto. Prueba con una imagen JPG o PNG.")} onUploaded={(id) => setPhoto(p, id)} />
                        <RowMenu label={`Más acciones de ${p.name}`} items={[
                          { label: p.imageUrl ? "Cambiar foto" : "Subir foto", icon: "image", onSelect: () => (document.querySelector(`input[aria-label="${CSS.escape(`${p.imageUrl ? "Cambiar" : "Subir"} foto de ${p.name}`)}"]`) as HTMLInputElement | null)?.click() },
                          { label: "Galería de fotos", icon: "image" as const, onSelect: () => { setEditing(null); setGarment(null); setPhotosFor({ id: p.id, name: p.name }); } },
                          ...(row.sizes.length === 0 || isGarment(row) ? [{ label: "Tallas y colores", icon: "pencil" as const, onSelect: () => { setEditing(null); setGarment(p.id); } }] : []),
                          ...(isGarment(row) ? [{ label: "Precio de la prenda", icon: "pencil" as const, onSelect: () => { setGarment(null); setEditing({ row: { product: p, sizes: [] }, drafts: [{ id: p.id, label: "Precio", price: p.price, available: p.available, revision: p.revision, priceLocked: false }] }); setReason(""); } }] : []),
                          ...(row.sizes.length === 0 || isGarment(row) ? [{ label: "Ajustar stock", icon: "box" as const, onSelect: () => openAdjust(row) }] : []),
                          { label: "Movimientos de stock", icon: "history" as const, onSelect: () => { setEditing(null); setAdjusting(null); setMovementsFor(row); } },
                          ...(p.imageUrl ? [{ label: "Quitar foto", icon: "x" as const, onSelect: () => void setPhoto(p, null).catch(() => setError("No se pudo quitar la foto.")) }] : []),
                          { label: "Eliminar", icon: "trash", danger: true, onSelect: () => { setEditing(null); setLifecycle({ product: p }); } },
                        ]} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visible.length === 0 && <p className={s.help} style={{ padding: 20 }}>No hay productos para esta búsqueda.</p>}
        </div>
      )}
      <p className={s.help} style={{ marginTop: 16 }}>Un producto agotado sigue en la tienda pero no se puede pedir. Cada pedido aparta sus unidades, en la tienda y en Caja. Si se cancela o no se paga a tiempo, vuelven al stock.</p>
    </div>
  );
}

function StockCell({ row }: { row: Row }) {
  const st = rowStock(row);
  if (!st) return <div className={s.stockCell}><p className={s.stockOff}>Sin control de stock</p><span className={s.help}>Se vende sin límite</span></div>;
  const state = stockState(row);
  return (
    <div className={s.stockCell}>
      <p className={s.stockUnits}>{units(st.units)}</p>
      {st.soldOut > 0 && state !== "OUT" && <span className={s.help}>{st.soldOut === 1 ? "1 combinación agotada" : `${st.soldOut} combinaciones agotadas`}</span>}
      {state === "LOW" && <span className={s.stockChip}>Quedan pocas</span>}
      {state === "OUT" && <span className={`${s.stockChip} ${s.stockChipBad}`}>Agotado</span>}
    </div>
  );
}
