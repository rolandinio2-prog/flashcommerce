"use client";

import type { OfferedService, OperationsCapabilities, StaffSessionUser } from "../../../../lib/flash-api";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { assistantAvailable, messagesOps } from "../../../../lib/assistant-api";
import s from "./ops-w2.module.css";

/** P5: the business offers this service (an older API without `services` keeps every area). */
export const offers = (capabilities: OperationsCapabilities | null | undefined, service: OfferedService) =>
  capabilities?.services?.includes(service) ?? true;

export type OpsTab = "ORDERS" | "TABLES" | "RESERVATIONS" | "CASH" | "COURIER" | "FLEET" | "LIVE" | "VIDEOS" | "MESSAGES" | "LINKS";

export const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Administración",
  MANAGER: "Encargado",
  CASHIER: "Caja",
  KITCHEN: "Cocina",
  WAITER: "Mesero",
};

const NAV_ICON_PATHS: Record<string, string[]> = {
  orders: ["M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2", "M9 2h6v4H9z", "M9 12h6", "M9 16h6"],
  cash: ["M2 6h20v12H2z", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M6 12h.01", "M18 12h.01"],
  tables: ["M3 9h18", "M5 9v11", "M19 9v11", "M12 4v5"],
  calendar: ["M3 6h18v15H3z", "M16 3v4", "M8 3v4", "M3 11h18"],
  truck: ["M14 18V6H2v12h2", "M14 9h4l4 4v5h-2", "M9 18h6", "M6.5 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M17.5 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"],
  live: ["M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M16.2 7.8a6 6 0 0 1 0 8.4", "M7.8 16.2a6 6 0 0 1 0-8.4"],
  video: ["M2 6h14v12H2z", "M16 10l6-4v12l-6-4"],
  radar: ["M19.07 4.93A10 10 0 0 0 6.99 3.34", "M4 6h.01", "M2.29 9.62A10 10 0 1 0 21.31 8.35", "M16.24 7.76A6 6 0 1 0 8.23 16.67", "M12 18h.01", "M17.99 11.66A6 6 0 0 1 15.77 16.67", "M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "m13.41 10.59 5.66-5.66"],
  map: ["M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z", "M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"],
  settings: ["M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 14H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"],
  qr: ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M3 14h7v7H3z", "M14 14h3v3h-3z", "M20 14v.01", "M14 20h.01", "M20 20h1v1"],
  clock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 6v6l4 2"],
  chat: ["M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 21l2-5.8A8.5 8.5 0 1 1 21 11.5z"],
  timer: ["M10 2h4", "M12 14l3-3", "M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16z"],
  bag: ["M4 6h16a1 1 0 0 1 1 1v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a1 1 0 0 1 1-1z", "M3 9l3-6h12l3 6", "M16 12a4 4 0 0 1-8 0"],
  bike: ["M18.5 21a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M5.5 21a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2z", "M12 17.5V14l-3-3 4-3 2 3h2"],
  package: ["M21 8v8a2 2 0 0 1-1 1.7l-7 4a2 2 0 0 1-2 0l-7-4A2 2 0 0 1 3 16V8a2 2 0 0 1 1-1.7l7-4a2 2 0 0 1 2 0l7 4A2 2 0 0 1 21 8z", "M3.3 7L12 12l8.7-5", "M12 22V12", "M7.5 4.3l9 5.1"],
  phone: ["M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.4 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"],
  check: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M9 12l2 2 4-4"],
  alert: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 8v4", "M12 16h.01"],
  warning: ["M21.7 18l-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3z", "M12 9v4", "M12 17h.01"],
  pin: ["M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0z", "M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"],
  chevron: ["M9 18l6-6-6-6"],
  back: ["M12 19l-7-7 7-7", "M19 12H5"],
  filter: ["M21 4h-7", "M10 4H3", "M21 12h-9", "M8 12H3", "M21 20h-5", "M12 20H3", "M14 2v4", "M8 10v4", "M16 18v4"],
  menu: ["M4 6h16", "M4 12h16", "M4 18h16"],
  plus: ["M5 12h14", "M12 5v14"],
  minus: ["M5 12h14"],
  x: ["M18 6 6 18", "M6 6l12 12"],
  loader: ["M21 12a9 9 0 1 1-6.2-8.6"],
  logout: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "M16 17l5-5-5-5", "M21 12H9"],
  search: ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M21 21l-4.3-4.3"],
};

export function NavIcon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {(NAV_ICON_PATHS[name] ?? []).map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

function initials(text: string) {
  return text.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ ]/g, " ").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "FP";
}

/** The logo of the business, or its initials on its colour. */
export function StoreMark({ store, tenantCode }: { store: OperationsCapabilities["store"]; tenantCode: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- served by the API with its own size and cache
  if (store?.logoUrl) return <img className={s.logo} src={store.logoUrl} alt="" />;
  return <span className={s.logo} style={store?.brandColor ? { background: store.brandColor } : undefined} aria-hidden="true">{initials(store?.name ?? tenantCode)}</span>;
}

/** Title of a page of Ops; on a phone it is a bar with the logo and the name of the store. */
export function PageTitle({ title, detail, store, tenantCode, branchCode }: { title: string; detail: string; store: OperationsCapabilities["store"]; tenantCode: string; branchCode: string }) {
  return <div className={s.pageTitle}>
    <span className={s.phoneOnly}><StoreMark store={store} tenantCode={tenantCode} /></span>
    <div>
      <h1 className={s.title}>{title}</h1>
      <p className={s.subtitle}><span className={s.wideOnly}>{detail}</span><span className={s.phoneOnly}>{store?.name ?? tenantCode}, {store?.branchName ?? branchCode}</span></p>
    </div>
  </div>;
}

/**
 * W2 «Ops Franja»: the light side strip shared by Ops and Seguimiento. With `onSelect` the
 * sections switch in place (Ops); without it they are links to /ops?tab=… (other pages).
 */
export default function OpsStrip({ tenantCode, branchCode, operator, capabilities, ordersCount, active, onSelect, onLogout }: {
  tenantCode: string;
  branchCode: string;
  operator: StaffSessionUser;
  capabilities: OperationsCapabilities | null;
  ordersCount: number;
  active: OpsTab | "TRACKING" | "ADMIN";
  onSelect?: (tab: OpsTab) => void;
  onLogout: () => void;
}) {
  const hasDrivers = capabilities?.products?.includes("DELIVERY") ?? true;
  // Buyer chat (design/chat/PLAN.md): «Mensajes» while the assistant is on, with the chats waiting for a person.
  const canReply = capabilities?.permissions.includes("messages.reply") ?? false;
  const [chatOn, setChatOn] = useState(false);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const more = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (moreOpen) more.current?.showModal(); }, [moreOpen]);
  useEffect(() => {
    if (!canReply) return;
    const ctrl = new AbortController();
    const poll = () => messagesOps.unread(ctrl.signal).then((r) => setUnreadMessages(r.unread), () => undefined);
    assistantAvailable(ctrl.signal).then((r) => { setChatOn(r.available); if (r.available) void poll(); }, () => undefined);
    const t = window.setInterval(() => void poll(), 20_000);
    return () => { ctrl.abort(); window.clearInterval(t); };
  }, [canReply]);
  const store = capabilities?.store;
  const sections = [
    { tab: "ORDERS" as const, label: "Pedidos", icon: "orders", show: true, count: ordersCount },
    { tab: "CASH" as const, label: "Caja", icon: "cash", show: capabilities?.permissions.includes("payments.read") ?? false },
    { tab: "TABLES" as const, label: "Mesas", icon: "tables", show: (capabilities?.permissions.includes("tables.read") ?? false) && offers(capabilities, "DINE_IN") },
    { tab: "RESERVATIONS" as const, label: "Reservas", icon: "calendar", show: (capabilities?.permissions.includes("reservations.read") ?? false) && offers(capabilities, "RESERVATIONS") },
    { tab: "COURIER" as const, label: "Envíos", icon: "truck", show: (capabilities?.permissions.includes("courier.read") ?? false) && (capabilities?.products?.includes("DELIVERY") ?? true) },
    { tab: "FLEET" as const, label: "Flota", icon: "radar", show: (operator.role === "ADMIN" || operator.role === "MANAGER") && (capabilities?.permissions.includes("delivery.read") ?? false) && (capabilities?.products?.includes("DELIVERY") ?? false) },
    { tab: "LIVE" as const, label: "En vivo", icon: "live", show: (capabilities?.permissions.includes("live.manage") ?? false) && (capabilities?.products?.includes("LIVE") ?? false) },
    { tab: "MESSAGES" as const, label: "Mensajes", icon: "chat", show: chatOn && (capabilities?.permissions.includes("messages.reply") ?? false), count: unreadMessages },
    { tab: "VIDEOS" as const, label: "Videos", icon: "video", show: (capabilities?.permissions.includes("videos.manage") ?? false) && (capabilities?.products?.includes("COMMERCE") ?? true) },
  ].filter((item) => item.show);
  // The phone bar holds three sections: selling live comes before the shipments of the store.
  const third = sections.find((item) => item.tab === "LIVE") ?? sections.find((item) => item.tab !== "ORDERS" && item.tab !== "CASH");
  const bar = sections.filter((item) => item.tab === "ORDERS" || item.tab === "CASH" || item === third);
  const rest = sections.filter((item) => !bar.includes(item));
  const showTracking = (operator.role === "ADMIN" || operator.role === "MANAGER" || operator.role === "CASHIER") && (hasDrivers || offers(capabilities, "DELIVERY"));
  // A MANAGER only handles FastPay drivers in Administración.
  const showAdmin = operator.role === "ADMIN" || (operator.role === "MANAGER" && hasDrivers);
  const showLinks = operator.role === "ADMIN" || operator.role === "MANAGER";
  const restUnread = rest.some((item) => item.tab === "MESSAGES" && item.count);
  const go = (tab: OpsTab, className: string, label: string, inner: ReactNode) => onSelect
    ? <button key={tab} type="button" aria-label={label} aria-current={active === tab ? "page" : undefined} onClick={() => { setMoreOpen(false); onSelect(tab); }} className={className}>{inner}</button>
    : <a key={tab} href={tab === "ORDERS" ? "/ops" : `/ops?tab=${tab}`} aria-label={label} className={className}>{inner}</a>;
  const spoken = (item: (typeof sections)[number]) => item.count ? `${item.label}, ${item.count} activos` : item.label;
  const row = (icon: string, label: string, count?: number) => <><span className={s.navIcon}><NavIcon name={icon} />{label}</span>{count ? <span className={s.count} aria-hidden="true">{count}</span> : null}</>;
  return (
    <>
    <aside className={s.franja} aria-label="Operaciones">
      <div className={s.brand}>
        <StoreMark store={store} tenantCode={tenantCode} />
        <div>
          <p className={s.brandName}>{store?.branchName ?? branchCode}</p>
          <p className={s.brandBranch}>{store?.name ?? tenantCode}</p>
        </div>
      </div>

      <nav className={s.nav} aria-label="Secciones">
        {sections.map((item) => go(item.tab, s.navItem, spoken(item), row(item.icon, item.label, item.count)))}
      </nav>

      <nav className={s.navSecondary} aria-label="Otras páginas">
        {showTracking && <a href="/tracking" aria-current={active === "TRACKING" ? "page" : undefined} className={s.navItem}>{row("map", "Seguimiento")}</a>}
        {showAdmin && <a href="/admin" aria-current={active === "ADMIN" ? "page" : undefined} className={s.navItem}>{row("settings", "Administración")}</a>}
      </nav>

      {showLinks && <div className={s.navFoot}>{go("LINKS", s.navItem, "Enlaces y QR", row("qr", "Enlaces y QR"))}</div>}

      <div className={s.user}>
        <div>
          <p className={s.userName}>{operator.displayName}</p>
          <p className={s.userRole}>{ROLE_LABELS[operator.role] ?? operator.role}</p>
        </div>
        <button type="button" onClick={onLogout} className={s.logout} aria-label="Cerrar sesión" title="Cerrar sesión">
          <NavIcon name="logout" />
        </button>
      </div>
    </aside>
    {/* T7: on a phone, the three sections of every day and «Más» for the rest. */}
    <nav className={s.bar} aria-label="Secciones">
      {bar.map((item) => go(item.tab, s.barItem, spoken(item), <><NavIcon name={item.icon} size={22} /><span>{item.label}{item.count ? `, ${item.count}` : ""}</span></>))}
      <button type="button" className={s.barItem} aria-haspopup="dialog" aria-expanded={moreOpen} data-current={active !== "ORDERS" && !bar.some((item) => item.tab === active) || undefined} onClick={() => setMoreOpen(true)}>
        <NavIcon name="menu" size={22} /><span>Más{restUnread ? `, ${unreadMessages}` : ""}</span>
      </button>
    </nav>
    {moreOpen && <dialog ref={more} className={s.moreSheet} aria-label="Más secciones" onClose={() => setMoreOpen(false)} onMouseDown={(event) => { if (event.target === event.currentTarget) more.current?.close(); }}>
      <div className={s.moreHead}><div><p className={s.userName}>{operator.displayName}</p><p className={s.userRole}>{ROLE_LABELS[operator.role] ?? operator.role}</p></div>
        <button type="button" className={s.moreLogout} onClick={onLogout}>Cerrar sesión</button>
        <button type="button" className={s.panelClose} aria-label="Cerrar" onClick={() => more.current?.close()}><NavIcon name="x" /></button></div>
      {rest.map((item) => go(item.tab, s.navItem, spoken(item), row(item.icon, item.label, item.count)))}
      {showTracking && <a href="/tracking" className={s.navItem} aria-current={active === "TRACKING" ? "page" : undefined}>{row("map", "Seguimiento")}</a>}
      {showAdmin && <a href="/admin" className={s.navItem} aria-current={active === "ADMIN" ? "page" : undefined}>{row("settings", "Administración")}</a>}
      {showLinks && go("LINKS", s.navItem, "Enlaces y QR", row("qr", "Enlaces y QR"))}
    </dialog>}
    </>
  );
}
