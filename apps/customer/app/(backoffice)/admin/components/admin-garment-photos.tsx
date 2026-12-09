"use client";

import { useEffect, useState } from "react";

import { type GarmentColor, getGarmentPhotos, saveGarmentPhotos } from "../../../../lib/flash-api";
import { FileButton, Icon } from "./admin-catalog-setup";
import s from "./admin.module.css";
import v from "./admin-garment-variants.module.css";

/*
 * V2 clothing (Pencil «Administración, fotos de la prenda» FscXQ): up to 6 photos, the first is the cover.
 * Each photo may belong to one colour of the garment; in the store, choosing that colour shows its photo.
 */

type Photo = { imageId: string; url: string; color: string | null };
const message = (e: unknown) => (e instanceof Error ? e.message : "No se pudo completar. Revisa tu conexión y vuelve a intentar.");

export default function AdminGarmentPhotos({ productId, productName, onClose, onSaved }: {
  productId: string;
  productName: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [colors, setColors] = useState<GarmentColor[]>([]);
  const [max, setMax] = useState(6);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    getGarmentPhotos(productId, ctl.signal).then(
      (d) => { setPhotos(d.photos); setColors(d.colors); setMax(d.max); },
      (e: unknown) => { if (!ctl.signal.aborted) setError(message(e)); },
    );
    return () => ctl.abort();
  }, [productId]);

  if (!photos) return <div className={s.panel}>{error ? <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p> : <p role="status" className={s.help}>Cargando fotos…</p>}</div>;

  const move = (i: number, to: number) => {
    const next = [...photos];
    [next[i], next[to]] = [next[to], next[i]];
    setPhotos(next);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveGarmentPhotos(productId, photos.map(({ imageId, color }) => ({ imageId, color })));
      onSaved(`Las fotos de ${productName} quedaron guardadas.`);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={s.panel} aria-labelledby="photos-title" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className={s.cardHead}>
        <h2 id="photos-title" className={s.cardTitle}>Fotos de {productName}</h2>
        <p className={s.help}>
          Hasta {max} fotos; la primera es la portada.
          {colors.length > 0 && " Marca el color de cada foto: en la tienda, al elegir ese color se ve su foto. Una foto sin color sirve para todos."}
        </p>
      </div>
      <fieldset disabled={busy} className={v.photos}>
        <legend className="sr-only">Fotos</legend>
        {photos.map((p, i) => (
          <div key={p.imageId} className={v.photo}>
            <div className={v.photoImg}>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the API, already resized */}
              <img src={p.url} alt={`Foto ${i + 1} de ${productName}`} />
              {i === 0 && <span className={v.cover}>Portada</span>}
            </div>
            {colors.length > 0 && (
              <label className={v.photoColor}>
                <span className="sr-only">Color de la foto {i + 1}</span>
                <span className={v.dot} style={{ background: colors.find((c) => c.name === p.color)?.hex ?? "transparent", borderStyle: p.color ? "solid" : "dashed" }} aria-hidden="true" />
                <select className={v.select} value={p.color ?? ""} onChange={(e) => setPhotos(photos.map((x, n) => (n === i ? { ...x, color: e.target.value || null } : x)))}>
                  <option value="">Sin color</option>
                  {colors.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                </select>
              </label>
            )}
            <div className={v.photoActions}>
              <button type="button" className={v.iconBtn} aria-label={`Mover la foto ${i + 1} a la izquierda`} disabled={i === 0} onClick={() => move(i, i - 1)}><Icon name="left" /></button>
              <button type="button" className={v.iconBtn} aria-label={`Mover la foto ${i + 1} a la derecha`} disabled={i === photos.length - 1} onClick={() => move(i, i + 1)}><Icon name="right" /></button>
              <button type="button" className={v.iconBtn} aria-label={`Quitar la foto ${i + 1}`} onClick={() => setPhotos(photos.filter((_, n) => n !== i))}><Icon name="trash" /></button>
            </div>
          </div>
        ))}
        {photos.length < max && (
          <div className={v.photoAdd}>
            <Icon name="image" size={24} />
            <FileButton label="Agregar foto" className={v.add} disabled={busy}
              onUploaded={async (id) => { setPhotos((all) => [...(all ?? []), { imageId: id, url: `/api/v1/catalog/images/${id}`, color: null }]); }}
              onError={(e) => setError(message(e))} />
            <span className={s.help}>{max - photos.length === 1 ? "Queda 1" : `Quedan ${max - photos.length}`}</span>
          </div>
        )}
      </fieldset>
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      <div className={s.end}>
        <button type="button" className={s.btn} disabled={busy} onClick={onClose}>Cancelar</button>
        <button type="submit" className={s.btnPrimary} disabled={busy}>{busy ? "Guardando…" : "Guardar cambios"}</button>
      </div>
    </form>
  );
}
