"use client";

import { Children, cloneElement, isValidElement, type ReactNode, useEffect, useId, useRef, useState } from "react";

import { formatMoney } from "../../../lib/money";
import type { InitialAdmin, PlatformProduct, SubscriptionState, TenantSummary } from "../_lib/platform-api";
import s from "./platform.module.css";

export { s };
export const money = (n: number) => formatMoney(Math.round(n * 100) / 100);
const date = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d);
/** «1 de diciembre» (adds the year when it is not the current one). */
export const longDate = (d: string) => {
  const v = date(d);
  return v.toLocaleDateString("es-BO", { day: "numeric", month: "long", ...(v.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
};
/** «2 sep 2026» for table rows. */
export const shortDate = (d: string) => date(d).toLocaleDateString("es-BO", { day: "numeric", month: "short", year: "numeric" }).replace(".", "");

export const PRODUCT_LABEL: Record<PlatformProduct, string> = { COMMERCE: "Comercio", DELIVERY: "Delivery", LIVE: "Live" };
export const PRODUCT_HELP: Record<PlatformProduct, string> = {
  COMMERCE: "Tienda, pedidos y caja",
  DELIVERY: "Envíos con repartidores propios",
  LIVE: "Transmisiones y videos en vivo",
};
export const CATEGORY_LABEL: Record<string, string> = {
  COMIDA: "Comida", MERCADO: "Mercado", FARMACIA: "Farmacia", ROPA: "Ropa",
  TECNOLOGIA: "Tecnología", ELECTRODOMESTICOS: "Electrodomésticos", HOGAR: "Hogar", BELLEZA: "Belleza", OTROS: "Otros",
};

/** The state a business shows in the list (P1): subscription first, then setup. */
export type BusinessState = "OK" | "DUE_SOON" | "GRACE" | "SUSPENDED" | "INCOMPLETE" | "EXEMPT";
export const BUSINESS_STATE: Record<BusinessState, { label: string; chip: string; filter: string }> = {
  OK: { label: "Al día", chip: s.chipOk, filter: "Al día" },
  DUE_SOON: { label: "Vence pronto", chip: "", filter: "Vence pronto" },
  GRACE: { label: "En gracia", chip: s.chipBad, filter: "En gracia" },
  SUSPENDED: { label: "Suspendido", chip: s.chipDark, filter: "Suspendidos" },
  INCOMPLETE: { label: "Sin terminar", chip: s.chipNew, filter: "Sin terminar" },
  EXEMPT: { label: "Exento", chip: s.chipMuted, filter: "Exentos" },
};
export const SUBSCRIPTION_STATE: Record<SubscriptionState, BusinessState> = { ACTIVE: "OK", DUE_SOON: "DUE_SOON", GRACE: "GRACE", OVERDUE: "SUSPENDED" };

export function businessState(t: TenantSummary): BusinessState {
  if (t.status !== "ACTIVE") return "SUSPENDED";
  if (!t.hasAdmin || !t.products.length) return "INCOMPLETE";
  if (!t.subscription) return "EXEMPT";
  return SUBSCRIPTION_STATE[t.subscription.state];
}

export function initials(name: string) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter((w) => /^\p{Lu}/u.test(w));
  return (words.length ? words : name.split(/\s+/)).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "N";
}

const PATHS: Record<string, string[]> = {
  zap: ["M13 2 3 14h9l-1 8 10-12h-9l1-8z"],
  plus: ["M12 5v14", "M5 12h14"],
  alert: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 8v4", "M12 16h.01"],
  search: ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M21 21l-4.3-4.3"],
  more: ["M5 12h.01", "M12 12h.01", "M19 12h.01"],
  back: ["M19 12H5", "M12 19l-7-7 7-7"],
  x: ["M18 6 6 18", "M6 6l12 12"],
  store: ["M3 9l1.5-5h15L21 9", "M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z", "M5 13v8h14v-8"],
  chevron: ["M6 9l6 6 6-6"],
  check: ["M20 6 9 17l-5-5"],
  sheet: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M8 13h2", "M14 13h2", "M8 17h2", "M14 17h2"],
  lock: ["M5 11h14v10H5z", "M8 11V7a4 4 0 0 1 8 0v4"],
  circleCheck: ["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z", "M9 12l2 2 4-4"],
};
export function Icon({ name, size = 20 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {(PATHS[name] ?? []).map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

export function Switch({ checked, label, disabled, onChange }: { checked: boolean; label: string; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={s.switch} disabled={disabled} onClick={() => onChange(!checked)}>
      <span className={s.track} aria-hidden="true" />
    </button>
  );
}

/** A small action menu that closes with Escape or a click outside. */
export function Menu({ label, button, items }: { label: string; button: ReactNode; items: { label: string; onSelect: () => void; danger?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    ref.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div className={s.menuWrap} ref={ref}>
      <button type="button" className={typeof button === "string" ? s.btn : s.iconBtn} aria-label={typeof button === "string" ? undefined : label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {button}
      </button>
      {open && (
        <div role="menu" aria-label={label} className={s.menu}>
          {items.map((i) => (
            <button key={i.label} type="button" role="menuitem" className={`${s.menuItem} ${i.danger ? s.btnDanger : ""}`} onClick={() => { setOpen(false); i.onSelect(); }}>
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={s.btn} onClick={() => void navigator.clipboard?.writeText(value).then(() => setDone(true), () => undefined)}>
      {done ? "Copiado" : "Copiar"}
    </button>
  );
}

/** One-time credentials, the same card as Administración, Equipo. */
export function Credentials({ admin, after, onDone }: { admin: InitialAdmin; after?: ReactNode; onDone: () => void }) {
  return (
    <section className={s.credentials} aria-labelledby="credentials-title">
      <div>
        <h2 id="credentials-title" className={s.rowName}>Credenciales de {admin.displayName}</h2>
        <p className={s.help}>Entrégale estos datos. La clave temporal se muestra una sola vez; al entrar tendrá que elegir la suya.</p>
      </div>
      {[["Usuario", admin.userCode], ["Clave temporal", admin.temporaryPassword]].map(([label, value]) => (
        <div key={label} className={s.credRow}>
          <div className={s.grow}>
            <p className={s.label}>{label}</p>
            <p className={s.credValue}>{value}</p>
          </div>
          <CopyButton value={value} />
        </div>
      ))}
      <p className={s.help}>Entra en Administración de su sucursal {admin.branchCode} con el código de negocio {admin.tenantCode}.</p>
      {after}
      <div className={s.actions}>
        <button type="button" className={s.btnPrimary} onClick={onDone}>Listo, ya la entregué</button>
      </div>
    </section>
  );
}

/** Gives the field's control (or the control inside a wrapper such as an affix) its id and description. */
function wire(node: ReactNode, id: string, describedBy: string | undefined): ReactNode {
  if (!isValidElement<{ children?: ReactNode; id?: string; "aria-describedby"?: string }>(node)) return node;
  if (node.type === "input" || node.type === "select" || node.type === "textarea")
    return cloneElement(node, { id, "aria-describedby": describedBy });
  if (node.props.children === undefined) return node;
  return cloneElement(node, {}, Children.map(node.props.children, (c) => wire(c, id, describedBy)));
}

export function Field({ label, error, help, children }: { label: string; error?: string | null; help?: string; children: ReactNode }) {
  const id = useId();
  const note = error || help ? `${id}-note` : undefined;
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      {wire(children, id, note)}
      {error ? <span id={note} className={s.fieldError}>{error}</span> : help ? <span id={note} className={s.fieldHelp}>{help}</span> : null}
    </div>
  );
}
