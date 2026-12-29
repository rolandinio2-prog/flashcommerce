"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import {
  createStoreContact,
  getStoreContact,
  getStoreContacts,
  updateStoreContact,
  type StoreContactDetail,
  type StoreContactFilter,
  type StoreContactSummary,
} from "../../../../lib/flash-api";
import { formatMoney } from "@/lib/money";
import { useStorePromotions } from "@/lib/store-promotions";
import { Icon } from "./admin-catalog-setup";
import s from "./admin.module.css";

const fail = (e: unknown, fallback: string) => (e instanceof Error && e.message && !e.message.startsWith("Flash API error") ? e.message : fallback);
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const phoneLabel = (p: string) => `+591 ${p[0]} ${p.slice(1, 4)} ${p.slice(4)}`;
const short = new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "short", timeZone: "America/La_Paz" });
const long = new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "long", timeZone: "America/La_Paz" });
const shortDate = (iso: string) => short.format(new Date(iso)).replace(".", "");
const TYPE: Record<string, string> = { DELIVERY: "delivery", TAKEAWAY: "retiro en tienda", PICKUP: "retiro en tienda", DINE_IN: "en el local", SHIPPING: "envío nacional" };
const SOURCE: Record<string, string> = { CHECKOUT: "en el checkout", ACCOUNT: "en Mi cuenta" };
const MSG: Record<string, string> = { QUEUED: "en cola", SENT: "enviado", DELIVERED: "entregado", READ: "leído", FAILED: "falló, no se descontó del cupo", SKIPPED: "no se envió" };
const ordersLabel = (n: number) => (n === 1 ? "1 pedido" : `${n} pedidos`);

type Form = { firstName: string; lastName: string; phone: string; email: string; tags: string; note: string };
const EMPTY: Form = { firstName: "", lastName: "", phone: "", email: "", tags: "", note: "" };

function ContactCard({ phone, promos, onClose, onChanged }: { phone: string; promos: boolean; onClose: () => void; onChanged: () => void }) {
  const [contact, setContact] = useState<StoreContactDetail | null>(null);
  const [note, setNote] = useState("");
  const [tag, setTag] = useState("");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const focused = useRef(false);

  useEffect(() => {
    const ctrl = new AbortController();
    getStoreContact(phone, ctrl.signal).then(
      (c) => { setContact(c); setNote(c.note ?? ""); },
      (e: unknown) => { if (!ctrl.signal.aborted) setError(fail(e, "No pudimos abrir el contacto. Recarga la página.")); },
    );
    return () => ctrl.abort();
  }, [phone]);

  async function save(input: { tags?: string[]; note?: string }) {
    setBusy(true); setError(null); setSaved(false);
    try {
      const c = await updateStoreContact(phone, input);
      setContact(c); setNote(c.note ?? "");
      if (input.note !== undefined) setSaved(true);
      onChanged();
      return true;
    } catch (e) {
      setError(fail(e, "No se pudo guardar. Revisa la conexión y vuelve a intentarlo."));
      return false;
    } finally { setBusy(false); }
  }

  async function addTag(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!contact || !tag.trim()) return;
    if (await save({ tags: [...contact.tags, tag.trim()] })) { setTag(""); setAdding(false); }
  }

  return (
    <section className={s.card} aria-labelledby="contact-title" style={{ gap: 16 }}>
      <div className={s.row} style={{ flexWrap: "nowrap" }}>
        <span className={s.avatar} aria-hidden="true" style={{ width: 44, height: 44 }}>{contact ? initials(contact.name) : ""}</span>
        <div className={s.grow}>
          <h2 id="contact-title" className={s.cardTitle} tabIndex={-1} ref={(el) => { if (el && !focused.current) { focused.current = true; el.focus(); el.scrollIntoView({ block: "nearest" }); } }}>{contact?.name ?? "Contacto"}</h2>
          {contact && <p className={s.help}>{phoneLabel(contact.phone)}, {ordersLabel(contact.orders)}</p>}
        </div>
        <button type="button" className={s.btn} aria-label="Cerrar ficha" onClick={onClose} style={{ border: 0, padding: 0, width: 44 }}><Icon name="x" /></button>
      </div>
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      {!contact ? (!error && <p role="status" className={s.help}>Cargando contacto…</p>) : (
        <>
          {contact.email && <p className={s.help}>{contact.email}</p>}
          <div className={s.cardHead} style={{ gap: 8 }}>
            <h3 className={s.help} style={{ fontWeight: 600 }}>Etiquetas</h3>
            <div className={s.row} style={{ gap: 6 }}>
              {contact.tags.map((t) => (
                <button key={t} type="button" className={s.btn} disabled={busy} aria-label={`Quitar etiqueta ${t}`} style={{ fontWeight: 500, fontSize: 13 }}
                  onClick={() => void save({ tags: contact.tags.filter((x) => x !== t) })}>
                  {t}<Icon name="x" />
                </button>
              ))}
              {adding ? (
                <form className={s.row} style={{ gap: 6, flexWrap: "nowrap" }} onSubmit={(e) => void addTag(e)}>
                  <input className={s.input} autoFocus maxLength={30} aria-label="Nueva etiqueta" placeholder="Ej.: Frecuente" value={tag} onChange={(e) => setTag(e.target.value)} style={{ width: 160 }} />
                  <button type="submit" className={s.btn} disabled={busy || !tag.trim()}>Agregar</button>
                </form>
              ) : contact.tags.length < 10 && (
                <button type="button" className={s.btn} style={{ border: 0, color: "var(--primario-texto)" }} onClick={() => setAdding(true)}><Icon name="plus" />Agregar etiqueta</button>
              )}
            </div>
          </div>
          <form className={s.cardHead} style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); void save({ note }); }}>
            <label className={s.label} style={{ color: "var(--piedra)", fontWeight: 600 }}>Nota
              <textarea className={s.input} rows={3} maxLength={500} value={note} onChange={(e) => { setNote(e.target.value); setSaved(false); }} style={{ padding: "10px 14px", resize: "vertical", color: "var(--tinta)", fontWeight: 400 }} />
            </label>
            <div className={s.end} style={{ alignItems: "center" }}>
              {saved && <span role="status" className={s.help}>Nota guardada.</span>}
              <button type="submit" className={s.btn} disabled={busy || note === (contact.note ?? "")}>Guardar nota</button>
            </div>
          </form>
          {promos && (
            <div className={s.cardHead} style={{ gap: 8 }}>
              <h3 className={s.help} style={{ fontWeight: 600 }}>Promociones</h3>
              <p className={s.help} style={{ color: "var(--tinta)" }}>
                {contact.promotions
                  ? `Con permiso desde el ${long.format(new Date(contact.promotions.since))}, ${SOURCE[contact.promotions.source] ?? "en el checkout"}.`
                  : "Sin permiso para promociones. Te lo puede dar en su próximo pedido."}
              </p>
            </div>
          )}
          <div className={s.cardHead} style={{ gap: 0 }}>
            <h3 className={s.help} style={{ fontWeight: 600, marginBottom: 8 }}>Historial</h3>
            {[...(promos ? contact.messages.map((m) => ({ at: m.sentAt, m, h: null })) : []), ...contact.history.map((h) => ({ at: h.createdAt, m: null, h }))]
              .sort((a, b) => b.at.localeCompare(a.at)).map(({ m, h }) => m ? (
              <div key={"m" + m.title + m.sentAt} className={s.row} style={{ flexWrap: "nowrap", padding: "8px 0", borderTop: "1px solid var(--linea)", alignItems: "flex-start" }}>
                <span className={s.avatar} aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 8 }}><Icon name="chat" /></span>
                <div className={s.grow}>
                  <p className={s.itemName} style={{ fontWeight: 500 }}>Promoción «{m.title}»</p>
                  <p className={s.help}>{long.format(new Date(m.sentAt))}, {MSG[m.status] ?? "enviado"}</p>
                </div>
              </div>
            ) : h && (
              <div key={h.orderNumber} className={s.row} style={{ flexWrap: "nowrap", padding: "8px 0", borderTop: "1px solid var(--linea)", alignItems: "flex-start" }}>
                <span className={s.avatar} aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 8 }}><Icon name="bag" /></span>
                <div className={s.grow}>
                  <p className={`${s.itemName} ${s.tabular}`} style={{ fontWeight: 500 }}>Pedido #{h.orderNumber}, {formatMoney(h.total)}</p>
                  <p className={s.help}>{[long.format(new Date(h.createdAt)), h.status === "CANCELLED" ? "cancelado" : TYPE[h.orderType]].filter(Boolean).join(", ")}</p>
                </div>
              </div>
            ))}
            {contact.history.length === 0 && (
              <p className={s.help}>{contact.addedByStore ? "Todavía no compró. Verás sus pedidos aquí si compra con este celular." : "Sin pedidos."}</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** CRM «Contactos» (design fastpay-web.pen: q1PmT, Er6U9, O4CZmO). The promotion permission shows once promotions are on (stage 2). */
export default function AdminContacts() {
  const promos = useStorePromotions().enabled;
  const [filter, setFilter] = useState<StoreContactFilter>("ALL");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<{ counts: { all: number; withPermission: number; inactive60: number }; total: number; contacts: StoreContactSummary[] } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      getStoreContacts(filter, query, ctrl.signal).then(
        (r) => { setData(r); setError(null); },
        (e: unknown) => { if (!ctrl.signal.aborted) setError(fail(e, "No pudimos cargar tus contactos. Verifica tu sesión y recarga la página.")); },
      );
    }, query ? 250 : 0);
    return () => { window.clearTimeout(timer); ctrl.abort(); };
  }, [filter, query, version]);

  const set = (key: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null); setNotice(null);
    if (!form.firstName.trim() || !form.lastName.trim()) { setFormError("Escribe el nombre y el apellido."); return; }
    const tags = form.tags.split(",").map((t) => t.trim()).filter(Boolean);
    setBusy(true);
    try {
      const created = await createStoreContact({
        firstName: form.firstName, lastName: form.lastName, phone: form.phone,
        email: form.email.trim() || undefined, tags: tags.length ? tags : undefined, note: form.note.trim() || undefined,
      });
      setForm(EMPTY);
      setNotice(`${created.name} está en tus contactos.`);
      reload();
    } catch (err) {
      setFormError(fail(err, "No se pudo agregar. Revisa la conexión y vuelve a intentarlo."));
    } finally { setBusy(false); }
  }

  const contacts = data?.contacts ?? [];

  return (
    <div className={`${s.grid} ${s.gridTeam}`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
        <div className={s.row} style={{ justifyContent: "space-between" }}>
          <div className={s.filters} role="group" aria-label="Filtrar contactos">
            <button type="button" className={s.filter} aria-pressed={filter === "ALL"} onClick={() => setFilter("ALL")}>Todos{data ? `, ${data.counts.all}` : ""}</button>
            {promos && <button type="button" className={s.filter} aria-pressed={filter === "WITH_PERMISSION"} onClick={() => setFilter("WITH_PERMISSION")}>Con permiso{data ? `, ${data.counts.withPermission}` : ""}</button>}
            <button type="button" className={s.filter} aria-pressed={filter === "INACTIVE_60"} onClick={() => setFilter("INACTIVE_60")}>Sin compras en 60 días{data ? `, ${data.counts.inactive60}` : ""}</button>
          </div>
          <label className={s.searchBox}>
            <Icon name="search" />
            <input type="search" className={s.search} placeholder="Buscar contacto" aria-label="Buscar contacto por nombre, celular o etiqueta" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        {!data ? (!error && <p role="status" className={s.help}>Cargando contactos…</p>) : contacts.length === 0 ? (
          <div className={s.card}>
            <p className={s.help}>
              {query ? "Ningún contacto coincide con la búsqueda." : filter === "INACTIVE_60" ? "Todos tus contactos compraron en los últimos 60 días." : filter === "WITH_PERMISSION" ? "Ningún contacto te dio permiso para promociones todavía. Lo dan con la casilla del checkout." : "Todavía no tienes contactos. Aparecen solos cuando alguien te compra, o agrégalos con el formulario."}
            </p>
          </div>
        ) : (
          <div className={`${s.tableWrap} ${s.phoneCards}`}>
            <table className={s.table}>
              <thead>
                <tr><th>Contacto</th><th>Última compra</th><th>Pedidos</th>{promos && <th>Promociones</th>}<th>Etiquetas</th></tr>
              </thead>
              <tbody>
                {contacts.map((c) => (
                  <tr key={c.phone} style={selected === c.phone ? { background: "var(--fondo)" } : undefined}>
                    <td>
                      <button type="button" className={s.rowPick} data-contact={c.phone} aria-pressed={selected === c.phone} onClick={() => setSelected(c.phone)}>
                        <span className={s.avatar} aria-hidden="true" style={selected === c.phone ? { background: "var(--blanco)" } : undefined}>{initials(c.name)}</span>
                        <span>
                          <span className={s.itemName} style={{ display: "block" }}>{c.name}</span>
                          <span className={s.help} style={{ display: "block" }}>{phoneLabel(c.phone)}</span>
                        </span>
                      </button>
                    </td>
                    <td data-label="Última compra">{c.lastOrderAt ? shortDate(c.lastOrderAt) : <span className={s.help}>Sin compras</span>}</td>
                    <td data-label="Pedidos" className={s.tabular}>{c.orders}</td>
                    {promos && <td data-label="Promociones">{c.permission ? <span className={`${s.chip} ${s.chipOk}`}>Con permiso</span> : <span className={`${s.chip} ${s.chipMuted}`}>Sin permiso</span>}</td>}
                    <td data-label="Etiquetas">{c.tags.length ? <span className={s.row} style={{ gap: 6 }}>{c.tags.map((t) => <span key={t} className={`${s.chip} ${s.chipMuted}`} style={{ fontWeight: 500, color: "var(--tinta)", background: selected === c.phone ? "var(--blanco)" : undefined }}>{t}</span>)}</span> : <span className={s.help}>Sin etiquetas</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > contacts.length && <p className={s.help}>Mostramos {contacts.length} de {data.total}. Busca por nombre, celular o etiqueta para encontrar al resto.</p>}
      </div>

      {selected ? (
        <ContactCard key={selected} phone={selected} promos={promos} onClose={() => { const was = selected; setSelected(null); window.requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`button[data-contact="${was}"]`)?.focus()); }} onChanged={reload} />
      ) : (
        <form className={s.card} aria-labelledby="contact-form-title" onSubmit={(e) => void submit(e)} style={{ gap: 12 }}>
          <div className={s.cardHead}>
            <h2 id="contact-form-title" className={s.cardTitle}>Agregar contacto</h2>
            <p className={s.help}>Guarda a quien te escribió o te visitó para darle seguimiento.</p>
          </div>
          {formError && <p role="alert" className={`${s.notice} ${s.bad}`}>{formError}</p>}
          {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}
          <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
            <label className={s.label}>Nombre<input className={s.input} required maxLength={60} autoComplete="off" value={form.firstName} onChange={set("firstName")} /></label>
            <label className={s.label}>Apellido<input className={s.input} required maxLength={60} autoComplete="off" value={form.lastName} onChange={set("lastName")} /></label>
            <label className={s.label}>Celular<input className={s.input} required inputMode="tel" placeholder="7 000 0000" value={form.phone} onChange={set("phone")} /></label>
            <label className={s.label}>Correo (opcional)<input className={s.input} type="email" maxLength={254} placeholder="nombre@correo.com" value={form.email} onChange={set("email")} /></label>
            <label className={s.label}>Etiquetas (opcional)<input className={s.input} placeholder="Ej.: Frecuente, Feria" value={form.tags} onChange={set("tags")} /></label>
            <label className={s.label}>Nota (opcional)<textarea className={s.input} rows={3} maxLength={500} placeholder="Ej.: Preguntó por tallas grandes" value={form.note} onChange={set("note")} style={{ padding: "10px 14px", resize: "vertical" }} /></label>
            <p className={s.help}>Solo verás sus pedidos si compra con este celular.</p>
          </fieldset>
          <button type="submit" className={s.btnPrimary} disabled={busy} style={{ width: "100%" }}>{busy ? "Agregando…" : "Agregar contacto"}</button>
        </form>
      )}
    </div>
  );
}
