"use client";

import { useCallback, useEffect, useState } from "react";

import {
  type BranchCatalogProduct,
  type CatalogCategory,
  createCatalogCategory,
  getBranchCatalog,
  getCatalogBranding,
  getCatalogCategories,
  setCatalogLogo,
  setCatalogProductImage,
  updateCatalogCategory,
  uploadCatalogImage,
} from "../../../../lib/flash-api";
import { resizeImage } from "../../../../lib/image-resize";

const button = "rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm font-bold disabled:opacity-40";
const field = "rounded-xl border border-zinc-300 bg-white p-2 text-base";
const message = (e: unknown) => (e instanceof Error ? e.message : "Ocurrió un error.");
/** Fired by the product panel after a product is created or deleted, so the photo list refreshes. */
export const CATALOG_CHANGED = "flash:catalog-changed";

/** Picks a file, resizes it in the browser and uploads it; returns the stored image id. */
function PhotoButton({ label, disabled, onUploaded }: { label: string; disabled?: boolean; onUploaded: (id: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col">
      <label className={`${button} cursor-pointer text-center ${busy || disabled ? "pointer-events-none opacity-40" : ""}`}>
        {busy ? "Subiendo…" : label}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          aria-label={label}
          disabled={busy || disabled}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setBusy(true);
            setError(null);
            try {
              const image = await uploadCatalogImage(await resizeImage(file));
              await onUploaded(image.id);
            } catch (err) {
              setError(message(err));
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {error && <small role="alert" className="mt-1 text-red-700">{error}</small>}
    </span>
  );
}

function Logo() {
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getCatalogBranding().then((b) => setLogo(b.logoUrl), (e: unknown) => setError(message(e)));
  }, []);
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50">
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- served by the API, already resized
          <img src={logo} alt="Logo del negocio" className="h-full w-full object-contain" />
        ) : (
          <span className="text-xs text-zinc-400">Sin logo</span>
        )}
      </div>
      <PhotoButton label={logo ? "Cambiar logo" : "Subir logo"} onUploaded={async (id) => setLogo((await setCatalogLogo(id)).logoUrl)} />
      {logo && <button type="button" className={button} onClick={() => void setCatalogLogo(null).then((r) => setLogo(r.logoUrl), (e: unknown) => setError(message(e)))}>Quitar logo</button>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

function Categories({ onChanged }: { onChanged: () => void }) {
  const [list, setList] = useState<CatalogCategory[]>([]);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => getCatalogCategories().then((r) => setList(r.categories), (e: unknown) => setError(message(e))), []);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
      onChanged();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await createCatalogCategory(name);
            setName("");
          });
        }}
      >
        <input className={`${field} min-w-60 flex-1`} required maxLength={60} placeholder="Ej.: Blusas, Pantalones, Accesorios" aria-label="Nueva categoría" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className={button} disabled={busy || !name.trim()}>Agregar categoría</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {list.length === 0 ? (
        <p className="text-sm text-zinc-500">Todavía no hay categorías. Crea la primera para poder cargar productos.</p>
      ) : (
        <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
          {list.map((c, i) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 p-3">
              {editing?.id === c.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      await updateCatalogCategory(c.id, { name: editing.name });
                      setEditing(null);
                    });
                  }}
                >
                  <input className={`${field} flex-1`} autoFocus required maxLength={60} aria-label="Nombre de la categoría" value={editing.name} onChange={(e) => setEditing({ id: c.id, name: e.target.value })} />
                  <button type="submit" className={button} disabled={busy}>Guardar</button>
                  <button type="button" className={button} onClick={() => setEditing(null)}>Cancelar</button>
                </form>
              ) : (
                <>
                  <span className={`flex-1 font-bold ${c.active ? "" : "text-zinc-400 line-through"}`}>
                    {c.name} <span className="text-xs font-normal text-zinc-500">· {c.productCount} productos</span>
                  </span>
                  <button type="button" className={button} disabled={busy || i === 0} aria-label={`Subir ${c.name}`} onClick={() => void run(() => updateCatalogCategory(c.id, { move: "up" }))}>↑</button>
                  <button type="button" className={button} disabled={busy || i === list.length - 1} aria-label={`Bajar ${c.name}`} onClick={() => void run(() => updateCatalogCategory(c.id, { move: "down" }))}>↓</button>
                  <button type="button" className={button} disabled={busy} onClick={() => setEditing({ id: c.id, name: c.name })}>Renombrar</button>
                  <button type="button" className={button} disabled={busy} onClick={() => void run(() => updateCatalogCategory(c.id, { active: !c.active }))}>{c.active ? "Ocultar" : "Mostrar"}</button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-zinc-500">Una categoría oculta no aparece en la tienda ni para crear productos; sus productos se conservan.</p>
    </div>
  );
}

function ProductPhotos({ revision }: { revision: number }) {
  const [products, setProducts] = useState<BranchCatalogProduct[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => getBranchCatalog().then((r) => setProducts(r.products.filter((p) => !p.parentId)), (e: unknown) => setError(message(e))), []);
  useEffect(() => {
    void load();
  }, [load, revision]);
  useEffect(() => {
    const refresh = () => void load();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    window.addEventListener(CATALOG_CHANGED, refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(CATALOG_CHANGED, refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);
  const set = async (id: string, imageId: string | null) => {
    setError(null);
    try {
      await setCatalogProductImage(id, imageId);
      await load();
    } catch (e) {
      setError(message(e));
    }
  };
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {products.length === 0 ? (
        <p className="text-sm text-zinc-500">Sin productos todavía. Créalos con «Nuevo producto» en «Operación de la sucursal», más abajo.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {products.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-xl border border-zinc-200 p-3">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-50">
                {p.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- served by the API, already resized
                  <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" />
                ) : (
                  <span className="text-xs text-zinc-400">Sin foto</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{p.name}</p>
                <p className="text-xs text-zinc-500">{p.category}</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  <PhotoButton label={p.imageUrl ? "Cambiar foto" : "Subir foto"} onUploaded={(id) => set(p.id, id)} />
                  {p.imageUrl && <button type="button" className={button} onClick={() => void set(p.id, null)}>Quitar</button>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** R4c: what a new business needs to start selling: logo, categories and product photos. */
export default function AdminCatalogSetup() {
  const [revision, setRevision] = useState(0);
  return (
    <section className="my-6 space-y-6 rounded-2xl border border-zinc-200 bg-white p-5" aria-labelledby="catalog-setup-title">
      <div>
        <h2 id="catalog-setup-title" className="text-xl font-black">Catálogo de la tienda</h2>
        <p className="text-sm text-zinc-600">Logo, categorías y fotos de tus productos. Las fotos se reducen antes de subir.</p>
      </div>
      <div>
        <h3 className="mb-2 font-black">Logo</h3>
        <Logo />
      </div>
      <div>
        <h3 className="mb-2 font-black">Categorías</h3>
        <Categories onChanged={() => setRevision((r) => r + 1)} />
      </div>
      <div>
        <h3 className="mb-2 font-black">Fotos de productos</h3>
        <ProductPhotos revision={revision} />
      </div>
    </section>
  );
}
