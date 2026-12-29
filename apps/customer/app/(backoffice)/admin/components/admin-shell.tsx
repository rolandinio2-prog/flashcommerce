"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { getBranchCatalog, getCatalogCategories, getDeliveryAdminDrivers, getSettlements, getStaffDeliveryZones, getStaffUsers, type OperationsCapabilities } from "@/lib/flash-api";
import { formatMoney } from "@/lib/money";
import { NavIcon, StoreMark } from "../../ops/components/ops-strip";
import w2 from "../../ops/components/ops-w2.module.css";
import a from "./admin-shell.module.css";

export type Section = "catalog" | "products" | "store" | "branch" | "receipt" | "delivery" | "fleet" | "team" | "contacts" | "promotions" | "payouts" | "plan" | "settlements" | "tests";

type Info = {
  id: Section; group: "Productos" | "Tienda" | "Clientes" | "Dinero"; label: string; adminOnly: boolean; icon: string;
  /** Under the title of the section, and in the phone list. */
  detail: string; phone: string;
};
export const SECTIONS: Info[] = [
  { id: "products", group: "Productos", label: "Productos y precios", adminOnly: true, icon: "shirt", detail: "En Editar está todo lo de una prenda: fotos, tallas, stock y precio.", phone: "Fotos, tallas, stock y precio" },
  { id: "catalog", group: "Productos", label: "Categorías y tallas", adminOnly: true, icon: "ruler", detail: "El orden de esta lista es el orden en tu tienda. Elige una categoría para cargar sus medidas.", phone: "Orden y guía de tallas" },
  { id: "store", group: "Tienda", label: "Diseño de la tienda", adminOnly: true, icon: "palette", detail: "Logo, color, portada y redes de tu tienda.", phone: "Logo, color y portada" },
  { id: "branch", group: "Tienda", label: "Sucursal", adminOnly: true, icon: "store", detail: "Qué servicios das hoy y desde dónde salen tus pedidos.", phone: "Servicios y ubicación" },
  { id: "delivery", group: "Tienda", label: "Envíos", adminOnly: true, icon: "bike", detail: "Quién lleva tus pedidos, hasta dónde llegas y cuánto cobras.", phone: "Zonas y tarifas" },
  { id: "receipt", group: "Tienda", label: "Comprobante", adminOnly: true, icon: "receipt", detail: "Lo que imprimes en Caja y ven tus clientes en su pedido.", phone: "Lo que imprimes en Caja" },
  { id: "team", group: "Tienda", label: "Equipo", adminOnly: false, icon: "users", detail: "Quién entra a FastPay en tu tienda y qué puede hacer.", phone: "Personas y accesos" },
  { id: "fleet", group: "Clientes", label: "Tiendas que te contratan", adminOnly: true, icon: "store", detail: "Las tiendas que envían contigo y la tarifa que les cobras.", phone: "Solicitudes y tarifas" },
  { id: "contacts", group: "Clientes", label: "Contactos", adminOnly: false, icon: "contact", detail: "Quienes te compraron y quienes agregas tú.", phone: "Quienes te compraron" },
  { id: "promotions", group: "Clientes", label: "Promociones", adminOnly: false, icon: "megaphone", detail: "Mensajes a los clientes que aceptaron recibirlos.", phone: "Mensajes a tus clientes" },
  { id: "settlements", group: "Dinero", label: "Liquidaciones", adminOnly: true, icon: "landmark", detail: "Lo que vendes con QR, la comisión de FastPay y lo que depositamos en tu cuenta.", phone: "Ventas con QR" },
  { id: "payouts", group: "Dinero", label: "Cobros", adminOnly: true, icon: "qr", detail: "Los datos con los que cobras y recibes tus ventas.", phone: "Verificación y cuenta" },
  { id: "plan", group: "Dinero", label: "Mi plan", adminOnly: true, icon: "badge", detail: "Tu plan de FastPay y sus pagos.", phone: "Plan y pagos" },
  { id: "tests", group: "Dinero", label: "Pagos de prueba", adminOnly: true, icon: "flask", detail: "Marca como pagado un pedido con QR, sin mover dinero.", phone: "Sin mover dinero" },
];
const GROUPS = ["Productos", "Tienda", "Clientes", "Dinero"] as const;

const PHONE = "(max-width: 767px)";
const onPhoneChange = (change: () => void) => {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};
export const usePhone = () => useSyncExternalStore(onPhoneChange, () => window.matchMedia(PHONE).matches, () => false);

type Shell = { sections: Info[]; current: Section; go: (section: Section) => void; toIndex: () => void };
export const AdminShellContext = createContext<Shell>({ sections: [], current: "products", go: () => undefined, toIndex: () => undefined });

function Groups({ onPick }: { onPick?: () => void }) {
  const { sections, current, go } = useContext(AdminShellContext);
  return GROUPS.map((group) => {
    const items = sections.filter((x) => x.group === group);
    if (!items.length) return null;
    return (
      <div key={group} className={a.group} role="group" aria-label={group}>
        <p className={a.groupName}>{group}</p>
        {items.map((x) => <button key={x.id} type="button" className={a.item} aria-current={current === x.id ? "page" : undefined} onClick={() => { onPick?.(); go(x.id); }}>{x.label}</button>)}
      </div>
    );
  });
}

/** T8: the sections in four groups, beside the strip on a wide screen. */
export function AdminColumn() {
  return <nav className={a.column} aria-label="Secciones de Administración"><Groups /></nav>;
}

/** Below 1280 px the same list opens from «Secciones». */
function SectionsMenu() {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return (
    <div className={a.sectionsMenu} ref={wrap}>
      <button ref={button} type="button" className={a.button} aria-expanded={open} onClick={() => setOpen(!open)}><NavIcon name="menu" size={18} />Secciones<span className={a.down}><NavIcon name="chevron" size={16} /></span></button>
      {open && <nav className={a.sectionsList} aria-label="Secciones de Administración"><Groups onPick={() => setOpen(false)} /></nav>}
    </div>
  );
}

/**
 * Title of a section. On a phone it is the white bar of Ops with a button to go back.
 * `back` is for a page inside a section: the link goes above the title on a wide screen.
 */
export function AdminHead({ title, detail, compact, phone, actions, back }: {
  title: string; detail: string; compact?: string; phone?: string; actions?: ReactNode;
  back?: { label: string; onClick: () => void };
}) {
  const { sections, toIndex } = useContext(AdminShellContext);
  return (
    <>
      {back && <button type="button" className={a.back} onClick={back.onClick}><NavIcon name="back" size={18} />{back.label}</button>}
      <header className={`${w2.head} ${a.head}`}>
        {(back || sections.length > 1) && <button type="button" className={a.phoneBack} aria-label={`Volver a ${back?.label ?? "Administración"}`} onClick={back?.onClick ?? toIndex}><NavIcon name="back" /></button>}
        <div className={a.titles}>
          <h1 className={w2.title}>{title}</h1>
          <p className={`${w2.subtitle} ${compact ? a.wide : a.notPhone}`}>{detail}</p>
          {compact && <p className={`${w2.subtitle} ${a.medium}`}>{compact}</p>}
          <p className={`${w2.subtitle} ${a.phone}`}>{phone ?? compact ?? detail}</p>
        </div>
        <div className={a.actions}>
          {!back && sections.length > 1 && <SectionsMenu />}
          {actions}
        </div>
      </header>
    </>
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What each row of the phone list says today; a row whose data does not load keeps its fixed text. */
function useFigures(on: boolean, sections: Info[], hasDrivers: boolean) {
  const [figures, setFigures] = useState<Partial<Record<Section, string>>>({});
  const wanted = sections.map((x) => x.id).join();
  useEffect(() => {
    if (!on) return;
    const ctrl = new AbortController();
    const has = (id: Section) => wanted.split(",").includes(id);
    const put = (id: Section, text: string) => { if (!ctrl.signal.aborted) setFigures((all) => ({ ...all, [id]: text })); };
    const none = () => undefined;
    if (has("products")) getBranchCatalog(ctrl.signal).then(({ products }) => {
      const roots = products.filter((p) => !p.parentId);
      const out = roots.filter((p) => {
        const sizes = products.filter((c) => c.parentId === p.id);
        const tracked = (sizes.length ? sizes : [p]).filter((x) => x.stock != null);
        return tracked.length > 0 && tracked.every((x) => x.stock === 0);
      }).length;
      put("products", count(roots.length, "producto", "productos") + (out ? `, ${count(out, "agotado", "agotados")}` : ""));
    }, none);
    if (has("catalog")) getCatalogCategories(ctrl.signal).then((r) => put("catalog", count(r.categories.length, "categoría", "categorías")), none);
    if (has("delivery")) getStaffDeliveryZones(ctrl.signal).then((r) => put("delivery", r.deliveryEnabled ? count(r.zones.filter((z) => z.active).length, "zona activa", "zonas activas") : "Apagados"), none);
    if (has("team")) void Promise.all([getStaffUsers().then((r) => r.users.length, () => null), hasDrivers ? getDeliveryAdminDrivers().then((r) => r.drivers.length, () => null) : null])
      .then(([people, drivers]) => {
        const text = [people === null ? "" : count(people, "persona", "personas"), drivers === null ? "" : count(drivers, "repartidor", "repartidores")].filter(Boolean).join(" y ");
        if (text) put("team", text);
      });
    if (has("settlements")) getSettlements(ctrl.signal).then((r) => {
      put("settlements", r.balance > 0 ? `${formatMoney(r.balance)} por depositar` : "Nada por depositar");
      put("payouts", (r.account ? { CONFIRMED: "Cuenta confirmada", PENDING: "Cuenta en revisión", REJECTED: "Revisa tu cuenta" }[r.account.status] : "Falta tu cuenta"));
    }, none);
    return () => ctrl.abort();
  }, [on, wanted, hasDrivers]);
  return figures;
}

/** T8 «Administración, índice, celular» (E337Cd): on a phone Administración is a list. */
export function AdminIndex({ store, tenantCode, branchCode, hasDrivers, children }: { store: OperationsCapabilities["store"]; tenantCode: string; branchCode: string; hasDrivers: boolean; children?: ReactNode }) {
  const { sections, go } = useContext(AdminShellContext);
  const figures = useFigures(true, sections, hasDrivers);
  return (
    <>
      <header className={`${w2.head} ${a.head} ${a.indexHead}`}>
        <StoreMark store={store} tenantCode={tenantCode} />
        <div className={a.titles}>
          <h1 className={w2.title}>Administración</h1>
          <p className={w2.subtitle}>{store?.name ?? tenantCode}, {store?.branchName ?? branchCode}</p>
        </div>
      </header>
      {children}
      <nav className={a.index} aria-label="Secciones de Administración">
        {GROUPS.map((group) => {
          const items = sections.filter((x) => x.group === group);
          if (!items.length) return null;
          return (
            <section key={group} aria-label={group}>
              <h2>{group}</h2>
              <ul>
                {items.map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => go(x.id)}>
                      <AdminIcon name={x.icon} size={20} />
                      <span><strong>{x.label}</strong><small>{figures[x.id] ?? x.phone}</small></span>
                      <NavIcon name="chevron" size={18} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </nav>
    </>
  );
}

const ICONS: Record<string, string[]> = {
  shirt: ["M20.4 3.5 16 2a4 4 0 0 1-8 0L3.6 3.5a2 2 0 0 0-1.3 2.2l.6 3.5a1 1 0 0 0 1 .8H6v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V10h2.1a1 1 0 0 0 1-.8l.6-3.5a2 2 0 0 0-1.3-2.2z"],
  ruler: ["M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.4 2.4 0 0 1 0-3.4l2.6-2.6a2.4 2.4 0 0 1 3.4 0z", "M14.5 12.5l2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2"],
  palette: ["M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4.5 4H15a2 2 0 0 0-1.5 3.3c.9 1 .2 2.7-1.5 2.7z", "M13.5 6.5h.01M17.5 10.5h.01M8.5 7.5h.01M6.5 12.5h.01"],
  store: ["M3 9l2-6h14l2 6", "M4 9v12h16V9", "M3 9h18", "M9 21v-7h6v7"],
  bike: ["M18.5 21a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M5.5 21a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2z", "M12 17.5V14l-3-3 4-3 2 3h2"],
  receipt: ["M4 2v20l3-2 2.5 2 2.5-2 2.5 2 2.5-2 3 2V2l-3 2-2.5-2L12 4 9.5 2 7 4z", "M8 9h8M8 14h6"],
  users: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"],
  contact: ["M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z", "M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M7 20a5 5 0 0 1 10 0", "M8 2v2M16 2v2"],
  megaphone: ["M3 11l18-5v12L3 14z", "M11.6 16.8a3 3 0 1 1-5.8-1.6"],
  landmark: ["M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M4 11h16L12 3z"],
  qr: ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M3 14h7v7H3z", "M14 14h3v3h-3z", "M20 14v.01M14 20h.01M20 20h1v1"],
  badge: ["M12 2l2.4 2 3.1-.2.9 3 2.6 1.7-1.1 2.9 1.1 2.9-2.6 1.7-.9 3-3.1-.2L12 21l-2.4-2.2-3.1.2-.9-3L3 14.3l1.1-2.9L3 8.5l2.6-1.7.9-3 3.1.2z", "M9 12l2 2 4-4"],
  flask: ["M9 3h6M10 3v6L4.6 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.4-2.5L14 9V3", "M7.5 15h9"],
  external: ["M15 3h6v6", "M10 14L21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"],
  download: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "M7 10l5 5 5-5", "M12 15V3"],
  grip: ["M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01"],
  sliders: ["M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"],
  camera: ["M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z", "M12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"],
};
export function AdminIcon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === "grip" ? 3 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {(ICONS[name] ?? []).map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** Black pill group for the views of a section («En la tienda, 4»). */
export function AdminViews<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className={a.views} role="group" aria-label={label}>
      {options.map((x) => <button key={x.value} type="button" aria-pressed={value === x.value} onClick={() => onChange(x.value)}>{x.label}</button>)}
    </div>
  );
}

/** T8 side panel (zthgU): a form that opens over the section; the whole screen on a phone. */
export function AdminPanel({ title, detail, busy, onClose, children, actions }: { title: string; detail?: string; busy: boolean; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("[data-first]")?.focus();
    return () => { dialog?.close(); if (opener?.isConnected) opener.focus(); };
  }, []);
  return (
    <dialog ref={ref} className={a.panel} aria-label={title}
      onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className={a.panelBody}>
        <div className={a.panelHead}><h2>{title}</h2><button type="button" className={a.iconButton} aria-label="Cerrar" disabled={busy} onClick={onClose}><NavIcon name="x" /></button></div>
        {detail && <p className={a.panelDetail}>{detail}</p>}
        {children}
      </div>
      {actions && <div className={a.panelActions}>{actions}</div>}
    </dialog>
  );
}
