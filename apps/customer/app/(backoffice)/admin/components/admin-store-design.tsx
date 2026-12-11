"use client";

import { useEffect, useRef, useState } from "react";

import {
  type BranchCatalogProduct,
  discardStoreDesignDraft,
  getBranchCatalog,
  getStoreDesign,
  publishStoreDesign,
  saveStoreDesignDraft,
  type StoreDesign,
  type StoreDesignField,
} from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import { FileButton, Preview, STORE_LAYOUTS } from "./admin-catalog-setup";
import s from "./admin.module.css";
import t from "./admin-store-design.module.css";

/* P3 «Tienda» (design/platform, page «P3 Tienda»): brand, cover, style, welcome message and contact,
   edited as a draft with a live preview and published together. */

const message = (e: unknown) => (e instanceof Error ? e.message : "No se pudo guardar. Revisa la conexión y vuelve a intentarlo.");
const SWATCHES: [string, string][] = [["#C8102E", "Rojo"], ["#1F4FD1", "Azul"], ["#0A7A45", "Verde"], ["#6D28D9", "Morado"], ["#B45309", "Naranja oscuro"], ["#0F766E", "Verde azulado"], ["#141820", "Negro"]];
const HEX = /^#?[0-9a-fA-F]{6}$/;
const LABEL: Record<StoreDesignField, string> = {
  logoImageId: "logo", brandColor: "color", coverImageId: "portada", storeLayout: "estilo",
  welcomeMessage: "mensaje", visibleHours: "horarios", whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook",
  promoText: "promoción", promoEndsAt: "fin de la promoción",
};
const CARD_FIELDS: Record<string, StoreDesignField[]> = {
  brand: ["logoImageId", "brandColor"], cover: ["coverImageId"], style: ["storeLayout"], message: ["welcomeMessage"],
  contact: ["visibleHours", "whatsapp", "instagram", "facebook"], promo: ["promoText", "promoEndsAt"],
};
/** Bolivia has no daylight saving: the store's local time is always UTC-4. */
const toLocalInput = (iso: string | null) => (iso ? new Date(Date.parse(iso) - 4 * 3600_000).toISOString().slice(0, 16) : "");
const fromLocalInput = (v: string) => (v ? `${v}:00-04:00` : null);
const sentence = (items: string[]) => {
  const list = items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
  return list.charAt(0).toUpperCase() + list.slice(1);
};
const initialsOf = (name: string) => name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "FP";

function Pending({ design, card }: { design: StoreDesign; card: string }) {
  return CARD_FIELDS[card].some((f) => design.changed.includes(f)) ? <span className={`${s.chip} ${t.chipDraft}`}>Sin publicar</span> : null;
}

function CardHead({ id, title, help, design, card }: { id: string; title: string; help?: string; design: StoreDesign; card: string }) {
  return (
    <div className={s.cardHead}>
      <div className={t.titleRow}>
        <h2 id={id} className={s.cardTitle}>{title}</h2>
        <Pending design={design} card={card} />
      </div>
      {help && <p className={s.help}>{help}</p>}
    </div>
  );
}

const CONTACT: { field: "visibleHours" | "whatsapp" | "instagram" | "facebook"; label: string; placeholder: string; max: number; show: (v: string) => string }[] = [
  { field: "visibleHours", label: "Horarios visibles", placeholder: "Lun a sáb de 11:00 a 22:00", max: 160, show: (v) => v },
  { field: "whatsapp", label: "WhatsApp", placeholder: "+591 70012345", max: 30, show: (v) => v.replace(/^\+591(\d{8})$/, "+591 $1") },
  { field: "instagram", label: "Instagram", placeholder: "@tunegocio", max: 120, show: (v) => `@${v}` },
  { field: "facebook", label: "Facebook", placeholder: "Nombre de la página o enlace", max: 160, show: (v) => v },
];

export default function AdminStoreDesign() {
  const [design, setDesign] = useState<StoreDesign | null>(null);
  const [products, setProducts] = useState<BranchCatalogProduct[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hex, setHex] = useState("");
  const [welcome, setWelcome] = useState("");
  const [promo, setPromo] = useState({ text: "", ends: "" });
  const [editing, setEditing] = useState<{ field: StoreDesignField; value: string } | null>(null);
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const hexInput = useRef<HTMLInputElement>(null);

  const adopt = (d: StoreDesign) => {
    setDesign(d);
    setHex(d.draft.brandColor ?? "");
    setWelcome(d.draft.welcomeMessage ?? "");
    setPromo({ text: d.draft.promoText ?? "", ends: toLocalInput(d.draft.promoEndsAt) });
  };
  useEffect(() => {
    getStoreDesign().then(adopt, (e: unknown) => setError(message(e)));
    getBranchCatalog().then((r) => setProducts(r.products.filter((p) => p.available && !p.parentId)), () => undefined);
  }, []);

  async function run(action: () => Promise<StoreDesign>, done?: string) {
    setBusy(true); setError(null); setNotice(null);
    try { adopt(await action()); if (done) setNotice(done); return true; } catch (e) { setError(message(e)); return false; } finally { setBusy(false); }
  }
  const save = (values: Partial<Record<StoreDesignField, string | null>>) => run(() => saveStoreDesignDraft(values));

  if (!design) return error ? <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p> : <p role="status" className={s.help}>Cargando tu tienda…</p>;

  const d = design.draft;
  const n = design.changed.length;
  const unreadable = !!d.contrast && d.contrast < design.minContrast;
  const promoIncomplete = !d.promoText !== !d.promoEndsAt;
  const blockReason = unreadable ? "Para publicar, elige un color que se lea bien." : promoIncomplete ? "Para publicar la promoción, escribe el texto y la fecha de fin." : null;
  const brand = d.brandColor ?? "#D62828";
  const name = design.businessName;

  return (
    <div className={t.layout}>
      <div className={t.publishBar} role="region" aria-label="Publicación">
        <div className={s.grow}>
          <p className={t.barTitle}>{n ? `Tienes ${n} ${n === 1 ? "cambio" : "cambios"} sin publicar` : "Tu tienda está al día"}</p>
          <p id="publish-reason" className={t.barHelp}>
            {blockReason ?? (n ? `${sentence(design.changed.map((f) => LABEL[f]))}. Tu tienda sigue como antes hasta que publiques.` : "Lo que cambies aquí se guarda como borrador hasta que lo publiques.")}
          </p>
        </div>
        {n > 0 && <button type="button" className={t.barBtn} disabled={busy} onClick={() => void run(discardStoreDesignDraft, "Descartaste los cambios. Volvió lo que está publicado.")}>Descartar</button>}
        {n > 0 && <button
          type="button"
          className={t.barPrimary}
          aria-disabled={busy || !!blockReason}
          aria-describedby="publish-reason"
          onClick={() => { if (!busy && n && !blockReason) void run(publishStoreDesign, "Listo, tu tienda ya muestra los cambios."); }}
        >
          Publicar cambios
        </button>}
      </div>
      {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}

      <div className={t.columns}>
        <div className={t.stack}>
          <section className={s.card} aria-labelledby="brand-title">
            <CardHead id="brand-title" title="Marca" design={design} card="brand" />
            <div className={s.row}>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
              <span className={s.logo}>{d.logoUrl ? <img src={d.logoUrl} alt="Logo del negocio" /> : initialsOf(name)}</span>
              <div className={s.grow}>
                <p className={s.itemName}>Logo</p>
                <p className={s.help}>PNG o JPG cuadrado. Se reduce antes de subir.</p>
              </div>
              {d.logoImageId && <button type="button" className={s.btn} disabled={busy} onClick={() => void save({ logoImageId: null })}>Quitar</button>}
              <FileButton label={d.logoUrl ? "Cambiar" : "Subir logo"} disabled={busy} onError={(e) => setError(message(e))} onUploaded={async (id) => { await save({ logoImageId: id }); }} />
            </div>
            <div className={t.colorField} role="group" aria-labelledby="color-label" aria-describedby="color-note">
              <p id="color-label" className={s.itemName}>Color de la marca</p>
              <div className={t.swatches}>
                {SWATCHES.map(([c, label]) => (
                  <button key={c} type="button" className={t.swatch} style={{ background: c }} aria-pressed={d.brandColor === c} aria-label={label} title={c} disabled={busy} onClick={() => void save({ brandColor: c })} />
                ))}
                <input
                  ref={hexInput}
                  className={`${s.input} ${t.hex}`}
                  aria-label="Código del color"
                  aria-invalid={!!hex && !HEX.test(hex)}
                  placeholder="#C8102E"
                  maxLength={7}
                  value={hex}
                  onChange={(e) => setHex(e.target.value)}
                  onBlur={() => {
                    const v = hex.trim();
                    if (!v && d.brandColor) void save({ brandColor: null });
                    else if (HEX.test(v) && v.replace(/^#?/, "#").toUpperCase() !== d.brandColor) void save({ brandColor: v });
                  }}
                />
              </div>
              {!d.brandColor ? (
                <p id="color-note" className={s.help}>Sin color propio: tu tienda usa el rojo de FastPay.</p>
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
                    <button type="button" className={s.btn} onClick={() => { hexInput.current?.focus(); hexInput.current?.select(); }}>Elegir otro color</button>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className={s.card} aria-labelledby="cover-title">
            <CardHead id="cover-title" title="Portada" help="La primera foto que ve el cliente en la computadora. Usa tu mejor plato, horizontal." design={design} card="cover" />
            <div className={s.row}>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
              {d.coverUrl ? <img src={d.coverUrl} alt="Portada actual" className={t.coverThumb} /> : <span className={`${t.coverThumb} ${t.coverEmpty}`} aria-hidden="true" />}
              <p className={`${s.help} ${s.grow}`}>{d.coverUrl ? "Se muestra arriba de tus productos." : "Sin portada: mostramos tu producto estrella."}</p>
              {d.coverImageId && <button type="button" className={s.btn} disabled={busy} onClick={() => void save({ coverImageId: null })}>Quitar</button>}
              <FileButton label={d.coverUrl ? "Cambiar" : "Subir portada"} disabled={busy} onError={(e) => setError(message(e))} onUploaded={async (id) => { await save({ coverImageId: id }); }} />
            </div>
          </section>

          <section className={s.card} aria-labelledby="style-title">
            <CardHead id="style-title" title="Estilo en la computadora" help="En el celular la tienda se ve igual con cualquier estilo." design={design} card="style" />
            <fieldset className={s.styles} disabled={busy}>
              <legend className="sr-only">Estilo de la tienda</legend>
              {STORE_LAYOUTS.map((l) => (
                <label key={l.value} className={s.styleOption}>
                  <input type="radio" name="store-layout" value={l.value} checked={d.storeLayout === l.value} onChange={() => void save({ storeLayout: l.value })} className="sr-only" />
                  <Preview value={l.value} />
                  <span className={s.styleName}>{l.name}</span>
                  <span className={s.help}>{l.detail}</span>
                </label>
              ))}
            </fieldset>
          </section>

          <section className={s.card} aria-labelledby="welcome-title">
            <CardHead id="welcome-title" title="Mensaje de bienvenida" design={design} card="message" />
            <textarea
              className={`${s.input} ${t.textarea}`}
              aria-labelledby="welcome-title"
              aria-describedby="welcome-count"
              maxLength={120}
              rows={3}
              placeholder="Lo que quieres que lean primero, por ejemplo: el pollo broaster de siempre, ahora con delivery."
              value={welcome}
              onChange={(e) => setWelcome(e.target.value)}
              onBlur={() => { if ((welcome.trim() || null) !== d.welcomeMessage) void save({ welcomeMessage: welcome }); }}
            />
            <p id="welcome-count" className={s.help}>{welcome.length} de 120 letras</p>
          </section>

          <section className={s.card} aria-labelledby="promo-title">
            <CardHead id="promo-title" title="Promoción" help="Se muestra arriba de tus productos hasta la fecha de fin." design={design} card="promo" />
            <form
              className={t.promoForm}
              onSubmit={(e) => {
                e.preventDefault();
                void save({ promoText: promo.text, promoEndsAt: fromLocalInput(promo.ends) }).then((ok) => ok && setNotice("Guardaste la promoción. Publica los cambios para mostrarla."));
              }}
            >
              <label className={s.grow}>
                <span className={t.contactLabel}>Texto</span>
                <input className={s.input} maxLength={80} placeholder="2x1 en jeans este viernes" value={promo.text} onChange={(e) => setPromo({ ...promo, text: e.target.value })} />
              </label>
              <label>
                <span className={t.contactLabel}>Termina</span>
                <input className={s.input} type="datetime-local" value={promo.ends} onChange={(e) => setPromo({ ...promo, ends: e.target.value })} />
              </label>
              <div className={s.row}>
                <button type="submit" className={s.btnPrimary} disabled={busy}>Guardar promoción</button>
                {(d.promoText || d.promoEndsAt) && <button type="button" className={s.btn} disabled={busy} onClick={() => void save({ promoText: null, promoEndsAt: null })}>Quitar</button>}
              </div>
            </form>
          </section>

          <section className={s.card} aria-labelledby="contact-title">
            <CardHead id="contact-title" title="Horarios y contacto" help="Se muestran en la tienda. Los horarios de atención de la sucursal no cambian aquí." design={design} card="contact" />
            <ul className={t.contactList}>
              {CONTACT.map((c) => {
                const value = d[c.field];
                const open = editing?.field === c.field;
                return (
                  <li key={c.field} className={t.contactRow}>
                    {open ? (
                      <form className={`${s.row} ${s.grow}`} onSubmit={(e) => { e.preventDefault(); void save({ [c.field]: editing.value }).then((ok) => ok && setEditing(null)); }}>
                        <label className={s.grow}>
                          <span className={t.contactLabel}>{c.label}</span>
                          <input className={s.input} autoFocus maxLength={c.max} placeholder={c.placeholder} value={editing.value} onChange={(e) => setEditing({ field: c.field, value: e.target.value })} />
                        </label>
                        <button type="submit" className={s.btnPrimary} disabled={busy}>Guardar</button>
                        <button type="button" className={s.btn} onClick={() => setEditing(null)}>Cancelar</button>
                      </form>
                    ) : (
                      <>
                        <div className={s.grow}>
                          <p className={t.contactLabel}>{c.label}</p>
                          <p className={value ? s.itemName : s.help}>{value ? c.show(value) : "Sin agregar"}</p>
                        </div>
                        <button type="button" className={s.btn} aria-label={`${value ? "Editar" : "Agregar"} ${c.label.toLowerCase()}`} onClick={() => setEditing({ field: c.field, value: value ? c.show(value) : "" })}>{value ? "Editar" : "Agregar"}</button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <section className={`${s.card} ${t.previewCard}`} aria-labelledby="preview-title">
          <div className={t.titleRow}>
            <div className={s.grow}>
              <h2 id="preview-title" className={s.cardTitle}>Vista previa del borrador</h2>
              <p className={s.help}>{n ? "Así se verá cuando publiques. Los clientes todavía ven la versión anterior." : "Así ven hoy tu tienda tus clientes."}</p>
            </div>
            <div className={t.deviceTabs} role="group" aria-label="Ver en">
              <button type="button" aria-pressed={device === "desktop"} onClick={() => setDevice("desktop")}>Computadora</button>
              <button type="button" aria-pressed={device === "phone"} onClick={() => setDevice("phone")}>Celular</button>
            </div>
          </div>
          <div className={`${t.frame} ${device === "phone" ? t.framePhone : ""}`} aria-hidden="true" style={{ ["--marca" as string]: brand }}>
            {design.storeHost && <p className={t.host}>{design.storeHost}</p>}
            <div className={t.hero}>
              {d.coverUrl && device === "desktop" && (
                // eslint-disable-next-line @next/next/no-img-element -- served by the API
                <img src={d.coverUrl} alt="" className={t.heroPhoto} />
              )}
              <div className={t.heroText}>
                {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
                <span className={t.heroLogo}>{d.logoUrl ? <img src={d.logoUrl} alt="" /> : initialsOf(name)}</span>
                <p className={t.heroName}>{name}</p>
                {d.welcomeMessage && <p className={t.heroMessage}>{d.welcomeMessage}</p>}
                {d.visibleHours && <p className={t.heroHours}>{d.visibleHours}</p>}
                <span className={t.heroButton}>Ver productos</span>
              </div>
            </div>
            {d.promoText && <p className={t.promo}>{d.promoText}</p>}
            <div className={t.products}>
              {products.slice(0, 3).map((p) => (
                <div key={p.id} className={t.product}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
                  {p.imageUrl ? <img src={p.imageUrl} alt="" /> : <span className={t.productEmpty} />}
                  <p className={t.productName}>{p.name}</p>
                  <p className={t.productPrice}>{formatMoney(Number(p.price), p.currency)}</p>
                  <span className={t.productAdd}>+</span>
                </div>
              ))}
              {products.length === 0 && <p className={s.help}>Tus productos aparecerán aquí.</p>}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
