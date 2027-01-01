"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

import {
  discardStoreDesignDraft,
  getStoreDesign,
  publishStoreDesign,
  saveStoreDesignDraft,
  type StoreDesign,
  type StoreDesignChange,
  type StoreDesignField,
  type StoreLayoutValue,
} from "../../../../lib/flash-api";
import { videosOps, type OpsVideo } from "../../../../lib/videos-api";
import { FileButton, STORE_LAYOUTS } from "./admin-catalog-setup";
import { ColeccionCards, EscaparateCards, FogonCards, ModelPicker, ModelPreview, ModelThumb, StorePreview, isPreviewed, type PreviewedModel } from "./admin-store-models";
import s from "./admin.module.css";
import t from "./admin-store-design.module.css";

/** T2 «Personaliza tu tienda» (design/marketplace/fastpay-marketplace.pen: vqJXY, pXA1x), on top of
    P3 «Tienda» (design/platform: V7FXm, HcaXW): brand, logo, cover, promotion, style, welcome message
    and contact, edited as a draft with a live preview and published together. */

const message = (e: unknown) => (e instanceof Error ? e.message : "No se pudo guardar. Revisa la conexión y vuelve a intentarlo.");
export const SWATCHES: [string, string][] = [["#7B2D8E", "Morado"], ["#1F4E9C", "Azul"], ["#0E7C66", "Verde"], ["#C2410C", "Naranja"], ["#141820", "Negro"]];
const HEX = /^#?[0-9a-fA-F]{6}$/;
const LABEL: Record<StoreDesignField, string> = {
  logoImageId: "logo", brandColor: "color", coverImageId: "portada", storeLayout: "modelo",
  welcomeMessage: "mensaje", visibleHours: "horarios", whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook",
  promoText: "promoción", promoEndsAt: "fin de la promoción",
  coverTitle: "título de la portada", houseDishes: "platos de la casa", storyTitle: "título de la historia", storyText: "historia", storyImageId: "foto de la historia",
  picksTitle: "título de los productos", picks: "productos para elegir", entriesTitle: "título de las categorías", entries: "categorías con foto",
  pieceTitle: "título de la pieza", pieceText: "texto de la pieza", pieceImageId: "foto de la pieza",
  noticeText: "aviso", noticeLink: "enlace del aviso", noticeCategoryId: "destino del aviso", showcaseTitle: "título de la vitrina", phrases: "frases", videosTitle: "título de los videos",
};
export const CARD_FIELDS: Record<string, StoreDesignField[]> = {
  brand: ["brandColor"], images: ["logoImageId", "coverImageId"], style: ["storeLayout"], message: ["welcomeMessage"],
  contact: ["visibleHours", "whatsapp", "instagram", "facebook"], promo: ["promoText", "promoEndsAt"],
  coverTitle: ["coverTitle"], dishes: ["houseDishes"], story: ["storyTitle", "storyText", "storyImageId"],
  picks: ["picksTitle", "picks"], entries: ["entriesTitle", "entries"], piece: ["pieceTitle", "pieceText", "pieceImageId"],
  notice: ["noticeText", "noticeLink", "noticeCategoryId"], showcase: ["showcaseTitle", "picks"], phrases: ["phrases"], videos: ["videosTitle"],
};
/** Bolivia has no daylight saving: the store's local time is always UTC-4. */
const toLocalInput = (iso: string | null) => (iso ? new Date(Date.parse(iso) - 4 * 3600_000).toISOString().slice(0, 16) : "");
const fromLocalInput = (v: string) => (v ? `${v}:00-04:00` : null);
const endsLabel = (iso: string) =>
  new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/La_Paz" })
    .format(new Date(iso)).replace(".", "");
const sentence = (items: string[]) => {
  const list = items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
  return list.charAt(0).toUpperCase() + list.slice(1);
};
const initialsOf = (name: string) => name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "FP";

const isUnreadable = ({ draft, minContrast }: StoreDesign) => !!draft.contrast && draft.contrast < minContrast;
const reasonNotToPublish = (design: StoreDesign) =>
  !design.changed.length ? "No hay cambios para publicar."
    : isUnreadable(design) ? "Para publicar, elige un color que se lea bien."
    : !design.draft.promoText !== !design.draft.promoEndsAt ? "Para publicar la promoción, escribe el título y la fecha de fin." : null;

/** Lucide «check» and «upload», as in the .pen. */
const ICONS = { tick: "M20 6 9 17l-5-5", upload: "M12 15V3M7 8l5-5 5 5M5 21h14" } as const;
export function Icon({ name, size }: { name: keyof typeof ICONS; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

function Pending({ design, card }: { design: StoreDesign; card: string }) {
  return CARD_FIELDS[card].some((f) => design.changed.includes(f)) ? <span className={`${s.chip} ${t.chipDraft}`}>Sin publicar</span> : null;
}

export function CardHead({ id, title, help, wideHelp, design, card }: { id: string; title: string; help?: ReactNode; wideHelp?: boolean; design: StoreDesign; card: string }) {
  return (
    <>
      <div className={t.titleRow}>
        <h2 id={id} className={t.cardTitle}>{title}</h2>
        <Pending design={design} card={card} />
      </div>
      {help && <p className={`${t.help} ${wideHelp ? t.wideOnly : ""}`}>{help}</p>}
    </>
  );
}

const CONTACT: { field: "visibleHours" | "whatsapp" | "instagram" | "facebook"; label: string; placeholder: string; max: number; show: (v: string) => string }[] = [
  { field: "visibleHours", label: "Horarios visibles", placeholder: "Lun a sáb de 11:00 a 22:00", max: 160, show: (v) => v },
  { field: "whatsapp", label: "WhatsApp", placeholder: "+591 70012345", max: 30, show: (v) => v.replace(/^\+591(\d{8})$/, "+591 $1") },
  { field: "instagram", label: "Instagram", placeholder: "@tunegocio", max: 120, show: (v) => `@${v}` },
  { field: "facebook", label: "Facebook", placeholder: "Nombre de la página o enlace", max: 160, show: (v) => v },
];

export default function AdminStoreDesign({ storeHref }: { storeHref: string }) {
  const [design, setDesign] = useState<StoreDesign | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hex, setHex] = useState("");
  const [otherColor, setOtherColor] = useState(false);
  const [welcome, setWelcome] = useState("");
  const [promo, setPromo] = useState({ text: "", ends: "" });
  const [promoOpen, setPromoOpen] = useState(false);
  const [editing, setEditing] = useState<{ field: StoreDesignField; value: string } | null>(null);
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [previewOpen, setPreviewOpen] = useState(false);
  /** Choosing a model takes the whole section: the list, then one of them with this store's data. */
  const [view, setView] = useState<"edit" | "models" | PreviewedModel>("edit");
  const hexInput = useRef<HTMLInputElement>(null);
  const changeModel = useRef<HTMLButtonElement>(null);
  const chosen = useRef<HTMLDivElement>(null);
  /** The save in progress: leaving a field by pressing «Publicar cambios» starts one, and publishing waits for it. */
  const saving = useRef<Promise<StoreDesign | null> | null>(null);
  const publishing = useRef(false);
  const lastView = useRef(view);
  useEffect(() => {
    // Back from the models: the focus goes to what changed, or to the button that opened them.
    if (view === "edit" && lastView.current !== "edit") {
      if (chosen.current) { window.scrollTo({ top: 0 }); chosen.current.focus({ preventScroll: true }); } else changeModel.current?.focus();
    }
    lastView.current = view;
  }, [view]);

  const adopt = (d: StoreDesign) => {
    setDesign(d);
    setHex(d.draft.brandColor ?? "");
    setWelcome(d.draft.welcomeMessage ?? "");
    setPromo({ text: d.draft.promoText ?? "", ends: toLocalInput(d.draft.promoEndsAt) });
  };
  useEffect(() => {
    const ctrl = new AbortController();
    getStoreDesign(ctrl.signal).then(adopt, (e: unknown) => { if (!ctrl.signal.aborted) setError(message(e)); });
    return () => ctrl.abort();
  }, []);

  // Escaparate shows the product videos. Without them (or without permission to see them) the preview uses samples.
  const [videos, setVideos] = useState<OpsVideo[] | null>(null);
  const offersVideos = design?.models.includes("ESCAPARATE") ?? false;
  useEffect(() => {
    if (!offersVideos) return;
    let stopped = false;
    videosOps.list().then((r) => { if (!stopped) setVideos(r.enabled ? r.videos.filter((v) => v.published && v.status === "READY" && v.playback) : []); }, () => undefined);
    return () => { stopped = true; };
  }, [offersVideos]);

  async function run(action: () => Promise<StoreDesign>, done?: string) {
    setBusy(true); setError(null); setNotice(null);
    try { const next = await action(); adopt(next); if (done) setNotice(done); return next; } catch (e) { setError(message(e)); return null; } finally { setBusy(false); }
  }
  const save = async (values: StoreDesignChange) => {
    const request = run(() => saveStoreDesignDraft(values));
    saving.current = request;
    const ok = Boolean(await request);
    if (saving.current === request) saving.current = null;
    return ok;
  };

  if (!design) return error ? <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p> : <p role="status" className={s.help}>Cargando tu tienda…</p>;

  const d = design.draft;
  const n = design.changed.length;
  const unreadable = isUnreadable(design);
  const blockReason = reasonNotToPublish(design);
  const brand = d.brandColor ?? "#D62828";
  const name = design.businessName;
  const fogon = d.storeLayout === "FOGON";
  const coleccion = d.storeLayout === "COLECCION";
  const escaparate = d.storeLayout === "ESCAPARATE";
  const previewed = isPreviewed(d.storeLayout) ? d.storeLayout : null;
  const coverHeight = fogon ? 760 : coleccion || escaparate ? 640 : 400;
  const model = STORE_LAYOUTS.find((l) => l.value === d.storeLayout) ?? STORE_LAYOUTS[0];
  const customColor = !!d.brandColor && !SWATCHES.some(([c]) => c === d.brandColor);
  const showHex = otherColor || customColor || unreadable;
  const publish = async () => {
    if (publishing.current || (busy && !saving.current)) return;
    publishing.current = true;
    try {
      const latest = saving.current ? await saving.current : design;
      if (latest && !reasonNotToPublish(latest)) await run(publishStoreDesign, "Listo, tu tienda ya muestra los cambios.");
    } finally { publishing.current = false; }
  };
  const publishButton = (className: string) => (
    <button type="button" className={className} aria-disabled={busy || !!blockReason} aria-describedby="publish-reason" onClick={() => void publish()}>Publicar cambios</button>
  );
  const discardButton = (className: string) => (
    <button type="button" className={className} disabled={busy} onClick={() => void run(discardStoreDesignDraft, "Descartaste los cambios. Volvió lo que está publicado.")}>Descartar</button>
  );
  const logo = (className: string) => (
    // eslint-disable-next-line @next/next/no-img-element -- served by the API
    <span className={className} style={{ background: brand }}>{d.logoUrl ? <img src={d.logoUrl} alt="" /> : initialsOf(name)}</span>
  );

  const chooseModel = (value: StoreLayoutValue) => {
    // Fogón starts with two dishes that already have a photo, so the store never opens empty.
    const first = value === "FOGON" && !d.houseDishes.length ? design.dishes.filter((x) => x.imageUrl).slice(0, 2).map((x) => ({ productId: x.id, fireImageId: null })) : [];
    // Colección and Escaparate too: products and categories that already have a photo.
    const withPhoto = <T extends { imageUrl: string | null }>(list: T[], max: number) => list.filter((x) => x.imageUrl).slice(0, max);
    const picks = (value === "COLECCION" || value === "ESCAPARATE") && !d.picks.length ? withPhoto(design.dishes, 4).map((x) => x.id) : [];
    const entries = value === "COLECCION" && !d.entries.length ? withPhoto(design.categories, 3).map((x) => ({ categoryId: x.id, imageId: null, phrase: null })) : [];
    void save({ storeLayout: value, ...(first.length ? { houseDishes: first } : {}), ...(picks.length ? { picks } : {}), ...(entries.length ? { entries } : {}) }).then((ok) => { if (ok) setView("edit"); });
  };
  if (view === "models") return <ModelPicker design={design} videos={videos} brand={brand} busy={busy} error={error} onBack={() => setView("edit")} onUse={chooseModel} onPreview={setView} />;
  if (view !== "edit") return <ModelPreview model={view} design={design} videos={videos} onColor={(brandColor) => void save({ brandColor })} brand={brand} busy={busy} error={error} onBack={() => setView("models")} onUse={() => chooseModel(view)} />;

  return (
    <div className={t.layout} style={{ ["--marca" as string]: brand }}>
      <div className={t.head}>
        <div className={s.grow}>
          <h2 className={t.title}>Personaliza tu tienda</h2>
          <p className={t.status}>{n ? "Cambios sin publicar" : "Tu tienda está al día"}</p>
        </div>
        <a href={storeHref} target="_blank" rel="noreferrer" className={`${t.btnSoft} ${t.wideOnly}`}>Ver mi tienda</a>
        <button type="button" className={`${t.btnSoft} ${t.narrowOnly}`} aria-expanded={previewOpen} aria-controls="store-preview" onClick={() => setPreviewOpen((o) => !o)}>Vista previa</button>
        {n > 0 && discardButton(`${t.btnSoft} ${t.wideOnly}`)}
        {publishButton(`${t.btnPublish} ${t.wideOnly}`)}
      </div>
      <p id="publish-reason" className={blockReason && n ? t.reason : "sr-only"}>
        {blockReason && n ? blockReason : n ? `${sentence(design.changed.map((f) => LABEL[f]))}. Tu tienda sigue como antes hasta que publiques.` : "Lo que cambies aquí se guarda como borrador hasta que lo publiques."}
      </p>
      {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}

      <div className={t.quick} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
        {d.coverUrl ? <img src={d.coverUrl} alt="" className={t.quickCover} /> : <span className={`${t.quickCover} ${t.coverEmpty}`} />}
        <div className={t.quickId}>
          {logo(t.quickLogo)}
          <p className={t.quickName}>{name}</p>
        </div>
      </div>

      <div className={t.columns}>
        <div className={t.stack}>
          {design.changed.includes("storeLayout") && (
            <div ref={chosen} tabIndex={-1} className={t.chosen}>
              <Icon name="tick" size={20} />
              <p><strong>Elegiste {model.name}</strong>Tus clientes lo verán cuando publiques. Mientras tanto, tu tienda sigue como estaba.</p>
            </div>
          )}
          <section className={t.card} aria-labelledby="style-title">
            <CardHead id="style-title" title="Modelo" design={design} card="style" />
            <div className={t.model}>
              <ModelThumb value={model.value} design={design} videos={videos} brand={brand} />
              <div className={s.grow}>
                <p className={s.itemName}>{model.name}</p>
                <p className={`${t.help} ${t.wideOnly}`}>{model.detail}</p>
              </div>
              <button ref={changeModel} type="button" className={t.btnSoft} onClick={() => setView("models")}>Cambiar<span className="sr-only"> modelo</span></button>
            </div>
          </section>

          <section className={t.card} aria-labelledby="brand-title">
            <CardHead id="brand-title" title="Color de tu marca" help={<>Se usa en botones, pestañas y promociones.<span className={t.wideOnly}>&nbsp;El rojo de FastPay queda para vivos y subastas.</span></>} design={design} card="brand" />
            <div className={t.swatches} role="group" aria-labelledby="brand-title" aria-describedby="color-note">
              {SWATCHES.map(([c, label]) => (
                <button key={c} type="button" className={t.swatch} style={{ background: c }} aria-pressed={d.brandColor === c} aria-label={label} title={c} disabled={busy} onClick={() => { setOtherColor(false); void save({ brandColor: c }); }}>
                  {d.brandColor === c && <Icon name="tick" size={20} />}
                </button>
              ))}
              <button type="button" className={t.btnSoft} aria-expanded={showHex} aria-pressed={customColor} onClick={() => { setOtherColor(true); requestAnimationFrame(() => hexInput.current?.focus()); }}>Otro</button>
              {showHex && (
                <input
                  ref={hexInput}
                  className={`${t.field} ${t.hex}`}
                  aria-label="Código del color"
                  aria-invalid={!!hex && !HEX.test(hex)}
                  placeholder="#7B2D8E"
                  maxLength={7}
                  value={hex}
                  onChange={(e) => setHex(e.target.value)}
                  onBlur={() => {
                    const v = hex.trim();
                    if (!v && d.brandColor) void save({ brandColor: null });
                    else if (HEX.test(v) && v.replace(/^#?/, "#").toUpperCase() !== d.brandColor) void save({ brandColor: v });
                  }}
                />
              )}
            </div>
            {!d.brandColor ? (
              <p id="color-note" className={t.help}>Sin color propio: tu tienda usa el rojo de FastPay.</p>
            ) : !unreadable ? (
              <p id="color-note" className={t.good}>Se lee bien en botones y precios ({d.contrast} a 1).</p>
            ) : (
              <div id="color-note" className={t.warn}>
                <p><strong>Este color no se lee bien.</strong> El texto blanco encima del botón y el color sobre fondo blanco quedan en {d.contrast} a 1; hace falta {design.minContrast} a 1.</p>
                <div className={s.row}>
                  {design.suggestedColor && (
                    <button type="button" className={s.btnPrimary} disabled={busy} onClick={() => void save({ brandColor: design.suggestedColor })}>
                      <span className={t.dot} style={{ background: design.suggestedColor }} aria-hidden="true" />Usar {design.suggestedColor}
                    </button>
                  )}
                  <button type="button" className={s.btn} onClick={() => { setOtherColor(true); requestAnimationFrame(() => { hexInput.current?.focus(); hexInput.current?.select(); }); }}>Elegir otro color</button>
                </div>
              </div>
            )}
          </section>

          <section className={t.card} aria-labelledby="images-title">
            <CardHead id="images-title" title="Logo y portada" design={design} card="images" />
            <div className={t.images}>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
              <span className={t.imgLogo} style={{ background: brand }}>{d.logoUrl ? <img src={d.logoUrl} alt="Logo del negocio" /> : initialsOf(name)}</span>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
              {d.coverUrl ? <img src={d.coverUrl} alt="Portada actual" className={t.imgCover} /> : <span className={`${t.imgCover} ${t.coverEmpty}`} aria-hidden="true" />}
            </div>
            <div className={t.imageRows}>
              <div className={t.imageRow}>
                <div className={t.imageText}>
                  <p className={s.itemName}>Logo</p>
                  <p className={t.detail}>Cuadrado, de 400 × 400 px</p>
                </div>
                <FileButton className={t.btnSoft} icon={<span className={t.wideOnly}><Icon name="upload" size={16} /></span>} label={d.logoUrl ? "Cambiar logo" : "Subir logo"} disabled={busy} onError={(e) => setError(message(e))} onUploaded={async (id) => { await save({ logoImageId: id }); }} />
                {d.logoImageId && <button type="button" className={t.btnLink} disabled={busy} aria-label="Quitar logo" onClick={() => void save({ logoImageId: null })}>Quitar</button>}
              </div>
              <div className={t.imageRow}>
                <div className={t.imageText}>
                  <p className={s.itemName}>Portada</p>
                  <p className={t.detail}>1440 × {coverHeight} px, hasta 5 MB</p>
                </div>
                <FileButton className={t.btnSoft} icon={<span className={t.wideOnly}><Icon name="upload" size={16} /></span>} label={d.coverUrl ? "Cambiar portada" : "Subir portada"} disabled={busy} onError={(e) => setError(message(e))} onUploaded={async (id) => { await save({ coverImageId: id }); }} />
                {d.coverImageId && <button type="button" className={t.btnLink} disabled={busy} aria-label="Quitar portada" onClick={() => void save({ coverImageId: null })}>Quitar</button>}
              </div>
            </div>
            <p className={`${t.detail} ${t.wideOnly}`}>Portada de 1440 × {coverHeight} px. JPG o PNG de hasta 5 MB.</p>
          </section>

          {fogon && <FogonCards design={design} busy={busy} save={save} onError={(e) => setError(message(e))} />}
          {coleccion && <ColeccionCards design={design} busy={busy} save={save} onError={(e) => setError(message(e))} />}
          {escaparate && <EscaparateCards design={design} videos={videos} busy={busy} save={save} />}

          <section className={t.card} aria-labelledby="promo-title">
            <CardHead id="promo-title" title="Promoción" help="Aparece arriba en tu tienda y en el inicio de FastPay." wideHelp design={design} card="promo" />
            <div className={`${t.imageRow} ${t.narrowOnly}`}>
              <div className={t.imageText}>
                <p className={s.itemName}>{d.promoText || "Sin promoción"}</p>
                {d.promoEndsAt && <p className={t.detail}>Termina el {endsLabel(d.promoEndsAt)}</p>}
              </div>
              <button type="button" className={t.btnSoft} aria-expanded={promoOpen} aria-controls="promo-form" onClick={() => setPromoOpen((o) => !o)}>{d.promoText ? "Editar" : "Agregar"}</button>
            </div>
            <form
              id="promo-form"
              className={`${t.promoForm} ${promoOpen ? t.promoOpen : ""}`}
              onSubmit={(e) => {
                e.preventDefault();
                void save({ promoText: promo.text, promoEndsAt: fromLocalInput(promo.ends) }).then((ok) => { if (ok) { setPromoOpen(false); setNotice("Guardaste la promoción. Publica los cambios para mostrarla."); } });
              }}
            >
              <label className={t.labelled}>
                <span className={t.label}>Título</span>
                <input className={t.field} maxLength={80} placeholder="2x1 en jeans este viernes" value={promo.text} onChange={(e) => setPromo({ ...promo, text: e.target.value })} />
              </label>
              <label className={t.labelled}>
                <span className={t.label}>Termina</span>
                <input className={`${t.field} ${t.num}`} type="datetime-local" value={promo.ends} onChange={(e) => setPromo({ ...promo, ends: e.target.value })} />
              </label>
              <div className={s.row}>
                <button type="submit" className={s.btnPrimary} disabled={busy}>Guardar promoción</button>
                {(d.promoText || d.promoEndsAt) && <button type="button" className={s.btn} disabled={busy} onClick={() => void save({ promoText: null, promoEndsAt: null })}>Quitar promoción</button>}
              </div>
            </form>
          </section>

          <section className={t.card} aria-labelledby="welcome-title">
            <CardHead id="welcome-title" title="Mensaje de bienvenida" help={fogon ? "En computadora va debajo del título de la portada. En celular no aparece." : coleccion || escaparate ? "Va debajo del título de la portada." : "Se muestra debajo del nombre de tu tienda."} design={design} card="message" />
            <textarea
              className={`${t.field} ${t.textarea}`}
              aria-labelledby="welcome-title"
              aria-describedby="welcome-count"
              maxLength={120}
              rows={3}
              placeholder={fogon ? "Cortes del día y yuca recién frita" : "Ropa para mujer y jeans a medida"}
              value={welcome}
              onChange={(e) => setWelcome(e.target.value)}
              onBlur={() => { if ((welcome.trim() || null) !== d.welcomeMessage) void save({ welcomeMessage: welcome }); }}
            />
            <p id="welcome-count" className={t.detail}>{welcome.length} de 120 letras</p>
          </section>

          <section className={t.card} aria-labelledby="contact-title">
            <CardHead id="contact-title" title="Horarios y contacto" help="Se muestran en la tienda. Los horarios de atención de la sucursal no cambian aquí." design={design} card="contact" />
            <ul className={t.contactList}>
              {CONTACT.map((c) => {
                const value = d[c.field];
                const open = editing?.field === c.field;
                return (
                  <li key={c.field} className={t.contactRow}>
                    {open ? (
                      <form className={`${s.row} ${s.grow}`} onSubmit={(e) => { e.preventDefault(); void save({ [c.field]: editing.value }).then((ok) => ok && setEditing(null)); }}>
                        <label className={`${t.labelled} ${s.grow}`}>
                          <span className={t.label}>{c.label}</span>
                          <input className={t.field} autoFocus maxLength={c.max} placeholder={c.placeholder} value={editing.value} onChange={(e) => setEditing({ field: c.field, value: e.target.value })} />
                        </label>
                        <button type="submit" className={s.btnPrimary} disabled={busy}>Guardar</button>
                        <button type="button" className={s.btn} onClick={() => setEditing(null)}>Cancelar</button>
                      </form>
                    ) : (
                      <>
                        <div className={t.imageText}>
                          <p className={s.itemName}>{c.label}</p>
                          <p className={t.detail}>{value ? c.show(value) : "Sin agregar"}</p>
                        </div>
                        <button type="button" className={t.btnSoft} aria-label={`${value ? "Editar" : "Agregar"} ${c.label.toLowerCase()}`} onClick={() => setEditing({ field: c.field, value: value ? c.show(value) : "" })}>{value ? "Editar" : "Agregar"}</button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <section id="store-preview" className={`${t.previewCol} ${previewOpen ? t.previewOpen : ""}`} aria-labelledby="preview-title">
          <div className={t.previewHead}>
            <h2 id="preview-title" className={t.cardTitle}>Vista previa</h2>
            <div className={t.deviceTabs} role="group" aria-label="Ver en">
              <button type="button" aria-pressed={device === "desktop"} onClick={() => setDevice("desktop")}>Computadora</button>
              <button type="button" aria-pressed={device === "phone"} onClick={() => setDevice("phone")}>Celular</button>
            </div>
          </div>
          {previewed && <p className={t.help}>{escaparate ? "Las fotos y los videos de ejemplo" : "Las fotos de ejemplo"} se ven solo aquí. No se publican.</p>}
          {previewed ? <StorePreview model={previewed} design={design} videos={videos} brand={brand} phone={device === "phone"} /> : <div className={`${t.frame} ${device === "phone" ? t.framePhone : ""}`} aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
            {d.coverUrl ? <img src={d.coverUrl} alt="" className={t.frameCover} /> : <span className={`${t.frameCover} ${t.coverEmpty}`} />}
            <div className={t.identity}>
              {logo(t.idLogo)}
              <div className={t.idText}>
                <p className={t.idName}>{name}</p>
                {d.welcomeMessage && <p className={t.idDesc}>{d.welcomeMessage}</p>}
              </div>
              <span className={t.follow}>Seguir tienda</span>
            </div>
            {d.promoText && (
              <div className={t.promoWrap}>
                <div className={t.band}>
                  <p className={t.bandTitle}>{d.promoText}</p>
                  {d.promoEndsAt && <p className={t.bandText}>Termina el {endsLabel(d.promoEndsAt)}</p>}
                </div>
              </div>
            )}
          </div>}
          {!previewed && <p className={t.help}>{n ? "Así verán tu tienda tus clientes cuando publiques los cambios." : "Así ven hoy tu tienda tus clientes."}</p>}
        </section>
      </div>

      <div className={`${t.bottomBar} ${t.narrowOnly}`}>
        {n > 0 && discardButton(t.btnSoft)}
        {publishButton(t.btnPublishFull)}
      </div>
    </div>
  );
}
