"use client";

import { type RefObject, useEffect, useRef, useState } from "react";

import { createBranchProduct, deleteBranchProduct, getProductCreationOptions, getProductDeletion, type ProductCategoryOption, type ProductCreation, type ProductDeletion } from "../../../../lib/flash-api";
import { askConfirm } from "../../../_shared/confirm-dialog";
import { formatMoney } from "../../../../lib/money";
import { NavIcon } from "../../ops/components/ops-strip";
import { AdminHead, AdminPanel } from "./admin-shell";
import a from "./admin-shell.module.css";
import p from "./admin-product-sheet.module.css";
import s from "./admin.module.css";

const problem = (cause: unknown) => `${cause instanceof Error ? cause.message : "No pudimos confirmar el resultado."} Puedes revisar la lista de productos o repetir esta misma solicitud; no se duplicará.`;
const money = (v: string) => v.replace(",", ".").replace(/[^\d.]/g, "").slice(0, 9);
/** `true` when the open form may be left now; a promise when the person is being asked. */
export type LeaveGuard = RefObject<(() => true | Promise<boolean>) | null>;

/** T8: a new product on its own page. Photos, sizes and colours are added in its sheet, which opens next. */
export function AdminProductCreate({ guardRef, onBack, onCreated }: { guardRef: LeaveGuard; onBack: () => void; onCreated: (id: string, message: string) => void }) {
  const [categories, setCategories] = useState<ProductCategoryOption[] | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [price, setPrice] = useState("");
  const [available, setAvailable] = useState(false);
  const [presentations, setPresentations] = useState<{ label: string; price: string }[]>([]);
  const [trackStock, setTrackStock] = useState(false);
  const [stock, setStock] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The same request is sent again after a failure, so a lost answer never creates two products.
  const [retry, setRetry] = useState<ProductCreation | null>(null);
  const flight = useRef(false);

  useEffect(() => {
    const ctrl = new AbortController();
    getProductCreationOptions(ctrl.signal).then((r) => setCategories(r.categories), () => { if (!ctrl.signal.aborted) setError("No pudimos cargar las categorías. Recarga la página."); });
    return () => ctrl.abort();
  }, []);
  const dirty = !!(name || description || categoryId || price || reason || retry);
  useEffect(() => {
    guardRef.current = () => !dirty || askConfirm({ title: "¿Salir sin crear el producto?", body: "Perderás lo que escribiste.", ok: "Salir sin crear", cancel: "Seguir editando", danger: true });
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { guardRef.current = null; window.removeEventListener("beforeunload", warn); };
  }, [dirty, guardRef]);

  const category = categories?.find((c) => c.id === categoryId);
  function chooseCategory(id: string) {
    setCategoryId(id);
    const next = categories?.find((c) => c.id === id);
    if (next?.fixedPrice) setPrice(next.fixedPrice);
    else if (category?.fixedPrice) setPrice("");
    setPresentations(next?.requiresSizes ? [{ label: "", price: "" }] : []);
  }
  const editPresentation = (i: number, change: Partial<{ label: string; price: string }>) => setPresentations((all) => all.map((x, n) => (n === i ? { ...x, ...change } : x)));

  async function submit() {
    if (flight.current) return;
    const body = retry ?? { requestId: crypto.randomUUID(), name, description, categoryId, price: presentations.length ? presentations[0].price : price, available, presentations, reason, stock: trackStock && !presentations.length ? Number(stock) : null };
    flight.current = true; setBusy(true); setError(null); setRetry(body);
    try {
      const r = await createBranchProduct(body);
      guardRef.current = null;
      onCreated(r.id, `Creamos ${body.name}. Ahora agrega sus fotos y, si tiene, sus tallas y colores.`);
    } catch (cause) { setError(problem(cause)); }
    finally { flight.current = false; setBusy(false); }
  }

  return (
    <form className={p.withBar} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <AdminHead title="Nuevo producto" detail="Al crearlo se abre su página para agregar fotos, tallas y colores." phone="Después agregas fotos y tallas" back={{ label: "Productos y precios", onClick: onBack }} />
      {error && <p role="alert" className={`${s.notice} ${s.bad}`} style={{ marginBottom: 16 }}>{error}</p>}
      {retry && !busy && <p className={p.muted} style={{ marginBottom: 16 }}>Para corregir algún dato, <button type="button" className={p.link} onClick={() => { setRetry(null); setError(null); }}>edita y envía otra solicitud</button></p>}
      <fieldset disabled={busy || !!retry} className={p.main} style={{ border: 0, margin: 0, padding: "0 0 16px" }}>
        <section className={p.card} aria-labelledby="new-data">
          <h2 id="new-data">Datos</h2>
          <label className={p.field}>Nombre<input required maxLength={85} className={p.input} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <div className={p.two}>
            <label className={p.field}>Categoría
              <select required className={p.input} value={categoryId} disabled={!categories} onChange={(e) => chooseCategory(e.target.value)}>
                <option value="">{categories ? "Elige una" : "Cargando…"}</option>
                {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            {!presentations.length && <label className={p.field}>Precio (Bs)<input required inputMode="decimal" readOnly={Boolean(category?.fixedPrice)} className={p.input} value={price} onChange={(e) => setPrice(money(e.target.value))} /></label>}
          </div>
          {categories?.length === 0 && <p className={p.muted}>Todavía no tienes categorías. Crea la primera en «Categorías y tallas».</p>}
          {category?.fixedPrice && <p className={p.muted}>Salsas: dos incluidas y {formatMoney(Number(category.fixedPrice))} por cada adicional.</p>}
          <label className={p.field}>Descripción (opcional)<textarea maxLength={1000} className={p.input} value={description} onChange={(e) => setDescription(e.target.value.replace(/[\r\n]+/g, " "))} /></label>
          <label className={p.checkRow}><input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} /><span><strong>Disponible</strong><br /><span className={p.muted}>Tus clientes pueden pedirlo desde ahora. Si falta la foto o el stock, enciéndelo después.</span></span></label>
        </section>
        {category && !category.fixedPrice && (
          <section className={p.card} aria-labelledby="new-presentations">
            <div><h2 id="new-presentations">Tamaños con su precio</h2><p className={p.muted}>Para lo que se vende en más de un tamaño, como mediano y grande. Las tallas de ropa van después, en su página.</p>{category.requiresSizes && <p className={p.muted}>En esta categoría se elige el arroz, así que cada producto necesita al menos un tamaño.</p>}</div>
            {presentations.map((x, i) => (
              <div key={i} className={p.offer}>
                <label className={p.field}>Tamaño<input required maxLength={60} className={p.input} value={x.label} onChange={(e) => editPresentation(i, { label: e.target.value })} /></label>
                <label className={p.field}>Precio (Bs)<input required inputMode="decimal" className={p.input} value={x.price} onChange={(e) => editPresentation(i, { price: money(e.target.value) })} /></label>
                <button type="button" className={a.button} aria-label={`Quitar el tamaño ${x.label || i + 1}`} disabled={category.requiresSizes && presentations.length === 1} onClick={() => setPresentations((all) => all.filter((_, n) => n !== i))}>Quitar</button>
              </div>
            ))}
            <div><button type="button" className={a.button} disabled={presentations.length >= 12} onClick={() => setPresentations((all) => [...all, { label: "", price: "" }])}><NavIcon name="plus" size={18} />Agregar tamaño</button></div>
          </section>
        )}
        {!presentations.length && (
          <section className={p.card} aria-labelledby="new-stock">
            <h2 id="new-stock">Stock</h2>
            <label className={p.checkRow}><input type="checkbox" checked={trackStock} onChange={(e) => setTrackStock(e.target.checked)} /><span><strong>Controlar stock</strong><br /><span className={p.muted}>Cada pedido aparta unidades. Con 0 se muestra agotado. Si tiene tallas o colores, el stock va en cada una.</span></span></label>
            {trackStock && <label className={p.field}>Unidades que tienes hoy<input required inputMode="numeric" maxLength={5} pattern="[0-9]{1,5}" className={p.input} value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, ""))} /></label>}
          </section>
        )}
      </fieldset>
      <div className={p.saveBar}>
        <label className={p.field}>Motivo<input required minLength={5} maxLength={200} disabled={busy || !!retry} className={p.input} placeholder="Ej.: llegó mercadería nueva" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <button type="button" className={a.button} disabled={busy} onClick={onBack}>Cancelar</button>
        <button type="submit" className={a.dark} disabled={busy || !categories?.length} aria-busy={busy}>{busy ? "Creando…" : retry ? "Repetir la misma solicitud" : "Crear producto"}</button>
      </div>
    </form>
  );
}

/** «Eliminar producto»: first it checks the orders, carts and branches that use it. */
export function AdminProductDelete({ productId, name, onClose, onDeleted }: { productId: string; name: string; onClose: () => void; onDeleted: (message: string) => void }) {
  const [check, setCheck] = useState<ProductDeletion | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState<{ requestId: string; revision: string; reason: string } | null>(null);
  const flight = useRef(false);
  useEffect(() => {
    const ctrl = new AbortController();
    getProductDeletion(productId, ctrl.signal).then(setCheck, (e: unknown) => { if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : "No pudimos revisar el producto. Cierra y vuelve a intentarlo."); });
    return () => ctrl.abort();
  }, [productId]);

  async function submit() {
    if (!check || flight.current) return;
    const body = retry ?? { requestId: crypto.randomUUID(), revision: check.revision, reason };
    flight.current = true; setBusy(true); setError(null); setRetry(body);
    try { await deleteBranchProduct(productId, body); onDeleted(`Eliminamos ${name}. Los pedidos y ventas anteriores se conservan.`); }
    catch (cause) { setError(problem(cause)); }
    finally { flight.current = false; setBusy(false); }
  }

  const canDelete = check?.canDelete === true;
  return (
    <AdminPanel title={`Eliminar ${name}`} detail="Deja de verse en la tienda y en Caja. Los pedidos y ventas anteriores se conservan." busy={busy} onClose={onClose}
      actions={<>
        <button type="button" className={a.button} disabled={busy} onClick={onClose}>{check && !canDelete ? "Cerrar" : "Cancelar"}</button>
        {canDelete && <button type="submit" form="delete-product" className={s.btnDanger} disabled={busy || (!retry && (!confirmed || reason.trim().length < 5))} aria-busy={busy}>{busy ? "Eliminando…" : retry ? "Repetir la misma solicitud" : "Eliminar producto"}</button>}
      </>}>
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      {!check && !error && <p role="status" className={p.muted}>Revisando pedidos, carritos y otras sucursales…</p>}
      {check && !canDelete && (
        <div role="status" className={`${s.notice} ${s.bad}`}><strong>Todavía no se puede eliminar</strong><ul className={p.reasons}>{check.reasons.map((r) => <li key={r}>{r}</li>)}</ul></div>
      )}
      {check && canDelete && (
        <form id="delete-product" className={a.stack} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {check.count > 1 && <p className={p.muted}>También se eliminan sus {check.count - 1} tallas, colores o tamaños.</p>}
          <label className={p.checkRow}><input type="checkbox" required checked={confirmed} disabled={busy || !!retry} onChange={(e) => setConfirmed(e.target.checked)} /><span>Entiendo que no se puede deshacer.</span></label>
          <label className={p.field}>Motivo<input required minLength={5} maxLength={200} className={p.input} disabled={busy || !!retry} placeholder="Ej.: ya no lo vendemos" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        </form>
      )}
    </AdminPanel>
  );
}
