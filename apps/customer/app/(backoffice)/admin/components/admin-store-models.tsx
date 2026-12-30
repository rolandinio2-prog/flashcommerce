"use client";

import { useEffect, useId, useRef, useState } from "react";

import type { HouseDish, StoreDesign, StoreDesignChange, StoreLayoutValue } from "../../../../lib/flash-api";
import { FileButton, Preview, STORE_LAYOUTS } from "./admin-catalog-setup";
import { CardHead } from "./admin-store-design";
import s from "./admin.module.css";
import t from "./admin-store-design.module.css";
import m from "./admin-store-models.module.css";

/**
 * Store models (design/modelos/fastpay-modelos.pen): choosing one (Fd5w9), Fogón with this store's data
 * (Zsl1X, QTGXu, dkl6v) and what Fogón adds to «Personaliza tu tienda» (W92ti, b7cPVr).
 * The sample photos exist only in these previews: nothing here sends them to the store.
 */

const MAX_DISHES = 3;
const SAMPLE = "/models/fogon/";
type Props = { design: StoreDesign; brand: string };

export function ModelThumb({ value, design, brand }: Props & { value: StoreLayoutValue }) {
  return <span className={m.thumb} aria-hidden="true">{value === "FOGON" ? <FogonPreview design={design} brand={brand} /> : <Preview value={value} />}</span>;
}

/** One photo of the preview: the store's own or, while it is missing, a labelled sample. */
function Photo({ src, sample, className }: { src: string | null; sample: string; className?: string }) {
  return (
    <span className={`${m.photo} ${className ?? ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- served by the API or a small local sample */}
      <img src={src ?? SAMPLE + sample} alt="" loading="lazy" />
      {!src && <span className={m.sample}>Foto de ejemplo</span>}
    </span>
  );
}

export function FogonPreview({ design, brand, phone = false }: Props & { phone?: boolean }) {
  const d = design.draft;
  const chosen = d.houseDishes.flatMap((x) => {
    const dish = design.dishes.find((p) => p.id === x.productId);
    return dish ? [{ name: dish.name, served: dish.imageUrl, fire: x.fireImageUrl }] : [];
  });
  const own = chosen.length ? chosen : design.dishes.filter((x) => x.imageUrl).slice(0, 2).map((x) => ({ name: x.name, served: x.imageUrl, fire: null }));
  const dishes = own.length ? own : [{ name: "Tu plato de la casa", served: null, fire: null }, { name: "Otro plato", served: null, fire: null }];
  return (
    <div className={`${m.stage} ${phone ? m.phone : ""}`} aria-hidden="true">
      <div className={m.store} style={{ ["--marca" as string]: brand }}>
        <div className={m.cover}>
          <Photo src={d.coverUrl} sample="portada.webp" className={m.coverPhoto} />
          <div className={m.coverText}>
            {d.coverTitle && <p className={m.name}>{design.businessName}</p>}
            <p className={m.title}>{d.coverTitle ?? design.businessName}</p>
            {d.welcomeMessage && <p className={m.text}>{d.welcomeMessage}</p>}
            <span className={m.button}>Ver la carta</span>
          </div>
        </div>
        <p className={m.heading}>Del fuego a tu plato</p>
        {dishes.map((x, i) => (
          <div key={x.name + i} className={m.dish}>
            <Photo src={x.fire} sample={`fuego-${(i % 2) + 1}.webp`} />
            <div className={m.dishCard}><p>{x.name}</p><span className={m.button}>Agregar</span></div>
            <Photo src={x.served} sample={`servido-${(i % 2) + 1}.webp`} />
          </div>
        ))}
        <div className={m.story}>
          <Photo src={d.storyImageUrl} sample="historia.webp" />
          <div><p className={m.storyTitle}>{d.storyTitle ?? "Nuestra historia"}</p><p className={m.text}>{d.storyText ?? "Aquí cuentas la historia de tu negocio."}</p></div>
        </div>
      </div>
    </div>
  );
}

function Head({ title, detail, onBack, children }: { title: string; detail: string; onBack: () => void; children?: React.ReactNode }) {
  // The button that opened this view is gone: the title takes the focus, so the new view is announced.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { window.scrollTo({ top: 0 }); heading.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className={t.head}>
      <button type="button" className={m.back} aria-label="Volver" onClick={onBack}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
      </button>
      <div className={m.headText}>
        <h2 ref={heading} tabIndex={-1} className={t.title}>{title}</h2>
        <p className={t.status}>{detail}</p>
      </div>
      {children}
    </div>
  );
}

type PickProps = Props & { busy: boolean; error: string | null; onBack: () => void };

/** The finished models the server offers this business (`design.models`). */
export function ModelPicker({ design, brand, busy, error, onBack, onUse, onPreview }: PickProps & { onUse: (value: StoreLayoutValue) => void; onPreview: () => void }) {
  const models = design.models.flatMap((v) => STORE_LAYOUTS.find((l) => l.value === v) ?? []);
  const inUse = design.draft.storeLayout;
  // Vitrina is what every store starts with: only then the first proposal comes picked.
  const [picked, setPicked] = useState<StoreLayoutValue>(inUse === "VITRINA" ? design.models[0] : inUse);
  return (
    <div className={t.layout}>
      <Head title="Elige el modelo de tu tienda" detail={design.businessName} onBack={onBack} />
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      <fieldset className={m.models} disabled={busy}>
        <legend className="sr-only">Modelos de tienda</legend>
        {models.map((l) => (
          <div key={l.value} className={`${m.option} ${picked === l.value ? m.picked : ""}`}>
            <label className={m.choice}>
              <ModelThumb value={l.value} design={design} brand={brand} />
              <span className={m.optionName}>{l.name}{inUse === l.value && <span className={`${s.chip} ${m.inUse}`}>En uso</span>}
                <span className={m.radio}>{picked === l.value && <span aria-hidden="true">Elegido</span>}<input type="radio" name="store-model" value={l.value} checked={picked === l.value} onChange={() => setPicked(l.value)} /></span>
              </span>
              <span className={t.help}>{l.detail}</span>
            </label>
            {picked === l.value && (
              <div className={s.row}>
                <button type="button" className={t.btnPublish} disabled={busy} onClick={() => (inUse === l.value ? onBack() : onUse(l.value))}>{inUse === l.value ? `Seguir con ${l.name}` : `Usar ${l.name}`}</button>
                {l.value === "FOGON" && <button type="button" className={t.btnSoft} onClick={onPreview}>Ver con mi tienda</button>}
              </div>
            )}
          </div>
        ))}
      </fieldset>
      <p className={t.help}>Puedes cambiar de modelo cuando quieras: tus productos, precios y pedidos no se tocan.</p>
    </div>
  );
}

export function ModelPreview({ design, brand, busy, error, onBack, onUse }: PickProps & { onUse: () => void }) {
  const [phone, setPhone] = useState(false);
  const d = design.draft;
  const checks: [boolean, string][] = [
    [Boolean(d.coverUrl), d.coverUrl ? "Portada: usamos la tuya" : "Te falta la foto de portada"],
    [design.dishes.some((x) => x.imageUrl), design.dishes.some((x) => x.imageUrl) ? "Platos: usamos las fotos de tus productos" : "Te faltan las fotos de tus platos"],
    [d.houseDishes.some((x) => x.fireImageUrl), d.houseDishes.some((x) => x.fireImageUrl) ? "Platos en el fuego: usamos las tuyas" : "Te faltan fotos de tus platos en el fuego"],
    [Boolean(d.storyImageUrl), d.storyImageUrl ? "Tu historia: usamos tu foto" : "Te falta la foto de tu historia, si quieres contarla"],
  ];
  return (
    <div className={t.layout}>
      <Head title="Modelo Fogón" detail={`Así se ve ${design.businessName}`} onBack={onBack}>
        <div className={t.deviceTabs} role="group" aria-label="Ver en">
          <button type="button" aria-pressed={!phone} onClick={() => setPhone(false)}>Computadora</button>
          <button type="button" aria-pressed={phone} onClick={() => setPhone(true)}>Celular</button>
        </div>
        <button type="button" className={t.btnPublish} disabled={busy} onClick={onUse}>Usar Fogón</button>
      </Head>
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      <div className={m.previewColumns}>
        <section className={t.card} aria-labelledby="model-photos">
          <h3 id="model-photos" className={t.cardTitle}>Tus fotos</h3>
          <ul className={m.checks}>{checks.map(([ok, label]) => <li key={label} className={ok ? m.ok : undefined}>{label}</li>)}</ul>
          <p className={t.help}>Las que faltan se ven con fotos de ejemplo, que no se publican. Súbelas después de elegir el modelo.</p>
          <p className={t.help}>Un plato con una sola foto la muestra más ancha. Sin foto, va en la carta.</p>
        </section>
        <FogonPreview design={design} brand={brand} phone={phone} />
      </div>
    </div>
  );
}

/** A text of the draft: saved when leaving the field. */
function TextField({ label, value, max, rows, placeholder, onSave }: { label: string; value: string | null; max: number; rows?: number; placeholder: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value ?? "");
  const id = useId();
  const props = {
    id, "aria-describedby": `${id}-count`,
    maxLength: max, placeholder, value: text,
    onChange: (e: { target: { value: string } }) => setText(e.target.value),
    onBlur: () => { if ((text.trim() || null) !== value) onSave(text); },
  };
  return (
    <div className={t.labelled}>
      <label htmlFor={id} className={t.label}>{label}</label>
      {rows ? <textarea className={`${t.field} ${t.textarea}`} rows={rows} {...props} /> : <input className={t.field} {...props} />}
      <span id={`${id}-count`} className={t.detail}>{text.length} de {max} letras</span>
    </div>
  );
}

export function FogonCards({ design, busy, save, onError }: { design: StoreDesign; busy: boolean; save: (v: StoreDesignChange) => Promise<boolean>; onError: (e: unknown) => void }) {
  const d = design.draft;
  const list: HouseDish[] = d.houseDishes.map(({ productId, fireImageId }) => ({ productId, fireImageId }));
  const free = design.dishes.filter((x) => !list.some((h) => h.productId === x.id));
  const setFire = (productId: string, fireImageId: string | null) => save({ houseDishes: list.map((h) => (h.productId === productId ? { productId, fireImageId } : h)) });
  return (
    <>
      <section className={t.card} aria-labelledby="cover-title-title">
        <CardHead id="cover-title-title" title="Título de la portada" help="Lo primero que leen tus clientes. Si lo dejas vacío, va el nombre de tu tienda." design={design} card="coverTitle" />
        <TextField key={`t:${d.coverTitle}`} label="Título" value={d.coverTitle} max={60} placeholder="Carne a la brasa, cortada al momento" onSave={(v) => void save({ coverTitle: v })} />
      </section>

      <section className={t.card} aria-labelledby="dishes-title">
        <CardHead id="dishes-title" title="Platos de la casa" help={`Elige hasta ${MAX_DISHES} platos de tu carta. La foto servida es la de tu producto. Con una sola foto, el plato se ve más ancho.`} design={design} card="dishes" />
        {d.houseDishes.map((h) => {
          const dish = design.dishes.find((x) => x.id === h.productId);
          const name = dish?.name ?? "Producto que ya no está en tu carta";
          return (
            <div key={h.productId} className={m.edit}>
              <div className={m.editHead}>
                <p className={s.itemName}>{name}</p>
                <button type="button" className={t.btnLink} disabled={busy} aria-label={`Quitar ${name}`} onClick={() => void save({ houseDishes: list.filter((x) => x.productId !== h.productId) })}>Quitar</button>
              </div>
              {dish && (
                <div className={m.slots}>
                  <div>
                    {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
                    {h.fireImageUrl ? <img src={h.fireImageUrl} alt={`${name} en el fuego`} /> : <span className={m.empty}>Sin foto</span>}
                    <p className={t.detail}>En el fuego</p>
                    <div className={s.row}>
                      <FileButton className={t.btnSoft} label={h.fireImageUrl ? `Cambiar foto` : "Subir foto"} describe={`de ${name} en el fuego`} disabled={busy} onError={onError} onUploaded={async (id) => { await setFire(h.productId, id); }} />
                      {h.fireImageUrl && <button type="button" className={t.btnLink} disabled={busy} aria-label={`Quitar la foto de ${name} en el fuego`} onClick={() => void setFire(h.productId, null)}>Quitar</button>}
                    </div>
                  </div>
                  <div>
                    {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
                    {dish.imageUrl ? <img src={dish.imageUrl} alt={`${name}, servido`} /> : <span className={m.empty}>Sin foto</span>}
                    <p className={t.detail}>Servido. Se cambia en Productos.</p>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {!design.dishes.length ? <p className={t.help}>Agrega primero tus productos.</p>
          : list.length >= MAX_DISHES ? <p className={t.help}>Ya elegiste {MAX_DISHES} platos. Quita uno para poner otro.</p>
          : free.length > 0 && (
            <label className={t.labelled}>
              <span className={t.label}>{list.length ? "Agregar otro plato" : "Agregar un plato"}</span>
              <select className={t.field} value="" disabled={busy} onChange={(e) => { if (e.target.value) void save({ houseDishes: [...list, { productId: e.target.value, fireImageId: null }] }); }}>
                <option value="">Elige un plato</option>
                {free.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
          )}
      </section>

      <section className={t.card} aria-labelledby="story-title">
        <CardHead id="story-title" title="Nuestra historia" help="Si dejas vacíos el título y el texto, no aparece en tu tienda." design={design} card="story" />
        {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
        {d.storyImageUrl && <img src={d.storyImageUrl} alt="Foto de tu historia" className={m.storyPhoto} />}
        <div className={s.row}>
          <FileButton className={t.btnSoft} label={d.storyImageUrl ? "Cambiar foto" : "Subir foto"} describe="de tu historia" disabled={busy} onError={onError} onUploaded={async (id) => { await save({ storyImageId: id }); }} />
          {d.storyImageUrl && <button type="button" className={t.btnLink} disabled={busy} aria-label="Quitar la foto de tu historia" onClick={() => void save({ storyImageId: null })}>Quitar</button>}
        </div>
        <TextField key={`st:${d.storyTitle}`} label="Título de la historia" value={d.storyTitle} max={80} placeholder="Tres generaciones junto al fuego" onSave={(v) => void save({ storyTitle: v })} />
        <TextField key={`sx:${d.storyText}`} label="Tu historia" value={d.storyText} max={400} rows={4} placeholder="Cómo empezó tu negocio y qué lo hace distinto" onSave={(v) => void save({ storyText: v })} />
      </section>
    </>
  );
}
