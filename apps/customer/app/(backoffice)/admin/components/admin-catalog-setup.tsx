"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  type CatalogCategory,
  createCatalogCategory,
  getCatalogBranding,
  getCatalogCategories,
  setCatalogLogo,
  setStoreLayout,
  type StoreLayoutValue,
  updateCatalogCategory,
  uploadCatalogImage,
} from "../../../../lib/flash-api";
import { resizeImage } from "../../../../lib/image-resize";
import s from "./admin.module.css";

const message = (e: unknown) => (e instanceof Error ? e.message : "No se pudo guardar. Revisa la conexión y vuelve a intentarlo.");
/** Fired after a product is created or deleted, so other lists refresh. */
export const CATALOG_CHANGED = "flash:catalog-changed";

const ICONS: Record<string, string[]> = {
  more: ["M5 12h.01", "M12 12h.01", "M19 12h.01"],
  eye: ["M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"],
  eyeOff: ["M3 3l18 18", "M10.6 6.1A9.8 9.8 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.9", "M6.6 6.6A17 17 0 0 0 2 12s3.6 6 10 6a9.7 9.7 0 0 0 5.4-1.6"],
  search: ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M21 21l-4.3-4.3"],
  plus: ["M12 5v14", "M5 12h14"],
  image: ["M3 5h18v14H3z", "M8.5 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z", "M21 15l-5-5L5 19"],
  pencil: ["M17 3l4 4L7 21H3v-4z"],
  up: ["M12 19V5", "M5 12l7-7 7 7"],
  down: ["M12 5v14", "M19 12l-7 7-7-7"],
  trash: ["M3 6h18", "M8 6V4h8v2", "M6 6l1 14h10l1-14"],
  x: ["M18 6L6 18", "M6 6l12 12"],
};

export function Icon({ name, size = 18 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** A «…» button with a small menu; closes on Escape, outside click or after an action. */
export function RowMenu({ label, items }: { label: string; items: { label: string; icon: keyof typeof ICONS; danger?: boolean; disabled?: boolean; onSelect: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className={s.menuWrap} ref={wrap}>
      <button type="button" className={s.iconBtn} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="more" />
      </button>
      {open && (
        <div className={s.menu} role="menu">
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" disabled={it.disabled} className={`${s.menuItem} ${it.danger ? s.menuDanger : ""}`} onClick={() => { setOpen(false); it.onSelect(); }}>
              <Icon name={it.icon} />{it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A real file input styled as a button (tests can fill it); resizes and uploads, then hands back the image id. */
export function FileButton({ label, className, disabled, onUploaded, onError }: { label: string; className?: string; disabled?: boolean; onUploaded: (id: string) => Promise<void>; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className={`${className ?? s.btn} ${busy || disabled ? s.disabledLabel : ""}`}>
      {busy ? "Subiendo…" : label}
      <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={label} disabled={busy || disabled}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          try { await onUploaded((await uploadCatalogImage(await resizeImage(file))).id); } catch (err) { onError(err); } finally { setBusy(false); }
        }} />
    </label>
  );
}

const STORE_LAYOUTS: { value: StoreLayoutValue; name: string; detail: string }[] = [
  { value: "VITRINA", name: "Vitrina", detail: "Portada oscura con tu producto estrella y fotos grandes." },
  { value: "MOSTRADOR", name: "Mostrador", detail: "Foto a todo el ancho, menú en lista y el pedido siempre a la vista." },
  { value: "LIBRETA", name: "Libreta", detail: "Categorías a la izquierda, tarjetas de productos y el pedido a la derecha." },
];

function Preview({ value }: { value: StoreLayoutValue }) {
  if (value === "VITRINA") return (
    <span className={s.preview} aria-hidden="true"><span className={s.pDark} /><span className={s.previewRow}><span className={s.pb} /><span className={s.pThin} /><span className={s.pThin} /></span></span>
  );
  if (value === "MOSTRADOR") return (
    <span className={s.preview} aria-hidden="true"><span className={s.pStone} /><span className={s.previewRow}><span className={s.previewCol}><span className={s.pb} /><span className={s.pb} /><span className={s.pb} /></span><span className={s.pOrder} /></span></span>
  );
  return (
    <span className={s.preview} aria-hidden="true"><span className={s.previewRow}><span className={s.pSide} /><span className={s.previewCol}><span className={s.previewRow}><span className={s.pb} /><span className={s.pb} /></span><span className={s.previewRow}><span className={s.pb} /><span className={s.pb} /></span></span><span className={s.pOrder} /></span></span>
  );
}

function LogoAndStyle({ tenantCode }: { tenantCode: string }) {
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [saved, setSaved] = useState<StoreLayoutValue | undefined>(undefined);
  const [layout, setLayout] = useState<StoreLayoutValue | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getCatalogBranding().then((b) => { setLogo(b.logoUrl); setSaved(b.storeLayout ?? "VITRINA"); setLayout(b.storeLayout ?? "VITRINA"); }, (e: unknown) => setError(message(e)));
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(null); setNotice(null);
    try { await action(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }

  const initials = tenantCode.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase() || "FP";
  return (
    <section className={s.card} aria-labelledby="logo-style-title">
      <div className={s.cardHead}>
        <h2 id="logo-style-title" className={s.cardTitle}>Logo y estilo de la tienda</h2>
        <p className={s.help}>Cómo ven tu tienda los compradores en una computadora. En el celular se ve igual con cualquier estilo.</p>
      </div>
      <div className={s.row}>
        {/* eslint-disable-next-line @next/next/no-img-element -- served by the API, already resized */}
        <span className={s.logo}>{logo ? <img src={logo} alt="Logo del negocio" /> : initials}</span>
        <div className={s.grow}>
          <p className={s.itemName}>Logo del negocio</p>
          <p className={s.help}>{logo ? "PNG o JPG cuadrado. Se reduce antes de subir." : "Todavía no tienes logo. Mientras tanto mostramos tus iniciales."}</p>
        </div>
        {logo && <button type="button" className={s.btn} disabled={busy} onClick={() => void run(async () => setLogo((await setCatalogLogo(null)).logoUrl))}>Quitar logo</button>}
        <FileButton label={logo ? "Cambiar logo" : "Subir logo"} disabled={busy} onError={(e) => setError(message(e))} onUploaded={async (id) => { setError(null); setNotice(null); setLogo((await setCatalogLogo(id)).logoUrl); }} />
      </div>
      <fieldset className={s.styles} disabled={layout === undefined || busy}>
        <legend className="sr-only">Estilo de la tienda</legend>
        {STORE_LAYOUTS.map((l) => (
          <label key={l.value} className={s.styleOption}>
            <input type="radio" name="store-layout" value={l.value} checked={layout === l.value} onChange={() => { setLayout(l.value); setNotice(null); }} className="sr-only" />
            <Preview value={l.value} />
            <span className={s.styleName}>{l.name}{saved === l.value && <span className={`${s.chip} ${s.chipOk}`}>En uso</span>}</span>
            <span className={s.help}>{l.detail}</span>
          </label>
        ))}
      </fieldset>
      <div className={s.row}>
        <p className={`${s.help} ${s.grow}`}>El estilo se aplica al guardar. Vitrina es la que usamos si no eliges otra.</p>
        <button type="button" className={s.btnPrimary} disabled={busy || !layout || layout === saved} onClick={() => void run(async () => {
          const value = (await setStoreLayout(layout!)).storeLayout;
          setSaved(value); setLayout(value);
          setNotice(`Tu tienda en computadora ahora usa el estilo ${STORE_LAYOUTS.find((x) => x.value === value)?.name}.`);
        })}>Guardar estilo</button>
      </div>
      {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
    </section>
  );
}

function Categories() {
  const [list, setList] = useState<CatalogCategory[] | null>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => getCatalogCategories().then((r) => setList(r.categories), (e: unknown) => setError(message(e))), []);
  useEffect(() => { void load(); }, [load]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await action(); await load(); window.dispatchEvent(new Event(CATALOG_CHANGED)); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }

  return (
    <section className={s.card} aria-labelledby="categories-title">
      <div className={s.cardHead}>
        <h2 id="categories-title" className={s.cardTitle}>Categorías</h2>
        <p className={s.help}>Una categoría oculta no aparece en la tienda; sus productos se conservan.</p>
      </div>
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      {list === null ? <p role="status" className={s.help}>Cargando categorías…</p> : list.length === 0 ? (
        <p className={s.help}>Todavía no hay categorías. Crea la primera para poder cargar productos.</p>
      ) : (
        <ul className={s.list}>
          {list.map((c, i) => (
            <li key={c.id} className={s.listItem}>
              {editing?.id === c.id ? (
                <form className={`${s.row} ${s.grow}`} onSubmit={(e) => { e.preventDefault(); void run(async () => { await updateCatalogCategory(c.id, { name: editing.name }); setEditing(null); }); }}>
                  <input className={`${s.input} ${s.grow}`} autoFocus required maxLength={60} aria-label="Nombre de la categoría" value={editing.name} onChange={(e) => setEditing({ id: c.id, name: e.target.value })} />
                  <button type="submit" className={s.btnPrimary} disabled={busy}>Guardar</button>
                  <button type="button" className={s.btn} onClick={() => setEditing(null)}>Cancelar</button>
                </form>
              ) : (
                <>
                  <div className={s.grow}>
                    <p className={`${s.itemName} ${c.active ? "" : s.itemMuted}`}>{c.name}</p>
                    <p className={s.help}>{c.productCount ? `${c.productCount} ${c.productCount === 1 ? "producto" : "productos"}` : "Sin productos"}</p>
                  </div>
                  <button type="button" className={s.btn} disabled={busy} aria-pressed={c.active} aria-label={`${c.name}: ${c.active ? "visible, toca para ocultar" : "oculta, toca para mostrar"}`} onClick={() => void run(() => updateCatalogCategory(c.id, { active: !c.active }))}>
                    <Icon name={c.active ? "eye" : "eyeOff"} />{c.active ? "Visible" : "Oculta"}
                  </button>
                  <RowMenu label={`Más acciones de ${c.name}`} items={[
                    { label: "Renombrar", icon: "pencil", onSelect: () => setEditing({ id: c.id, name: c.name }) },
                    { label: "Subir", icon: "up", disabled: busy || i === 0, onSelect: () => void run(() => updateCatalogCategory(c.id, { move: "up" })) },
                    { label: "Bajar", icon: "down", disabled: busy || i === list.length - 1, onSelect: () => void run(() => updateCatalogCategory(c.id, { move: "down" })) },
                  ]} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <form className={s.row} onSubmit={(e) => { e.preventDefault(); void run(async () => { await createCatalogCategory(name); setName(""); }); }}>
        <input className={`${s.input} ${s.grow}`} required maxLength={60} placeholder="Nombre de la categoría" aria-label="Nueva categoría" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className={s.btn} disabled={busy || !name.trim()}>Agregar</button>
      </form>
    </section>
  );
}

/** W4 «Catálogo»: logo, store style and categories. Product photos moved to «Productos y precios». */
export default function AdminCatalogSetup({ tenantCode }: { tenantCode: string }) {
  return (
    <div className={`${s.grid} ${s.gridCatalog}`}>
      <LogoAndStyle tenantCode={tenantCode} />
      <Categories />
    </div>
  );
}
