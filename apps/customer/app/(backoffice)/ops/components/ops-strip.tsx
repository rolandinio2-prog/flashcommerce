"use client";

import type { OfferedService, OperationsCapabilities, StaffSessionUser } from "../../../../lib/flash-api";
import { useEffect, useState } from "react";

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
  useEffect(() => {
    if (!canReply) return;
    const ctrl = new AbortController();
    const poll = () => messagesOps.unread(ctrl.signal).then((r) => setUnreadMessages(r.unread), () => undefined);
    assistantAvailable(ctrl.signal).then((r) => { setChatOn(r.available); if (r.available) void poll(); }, () => undefined);
    const t = window.setInterval(() => void poll(), 20_000);
    return () => { ctrl.abort(); window.clearInterval(t); };
  }, [canReply]);
  return (
    <aside className={s.franja} aria-label="Operaciones">
      <div className={s.brand}>
        <span className={s.logo} aria-hidden="true">{initials(tenantCode)}</span>
        <div>
          <p className={s.brandName}>{tenantCode}</p>
          <p className={s.brandBranch}>Sucursal {branchCode}</p>
        </div>
      </div>

      <nav className={s.nav} aria-label="Secciones">
        {[
          { tab: "ORDERS" as const, label: "Pedidos", icon: "orders", show: true, count: ordersCount },
          { tab: "CASH" as const, label: "Caja", icon: "cash", show: capabilities?.permissions.includes("payments.read") ?? false },
          { tab: "TABLES" as const, label: "Mesas", icon: "tables", show: (capabilities?.permissions.includes("tables.read") ?? false) && offers(capabilities, "DINE_IN") },
          { tab: "RESERVATIONS" as const, label: "Reservas", icon: "calendar", show: (capabilities?.permissions.includes("reservations.read") ?? false) && offers(capabilities, "RESERVATIONS") },
          { tab: "COURIER" as const, label: "Envíos", icon: "truck", show: (capabilities?.permissions.includes("courier.read") ?? false) && (capabilities?.products?.includes("DELIVERY") ?? true) },
          { tab: "FLEET" as const, label: "Flota", icon: "radar", show: (operator.role === "ADMIN" || operator.role === "MANAGER") && (capabilities?.permissions.includes("delivery.read") ?? false) && (capabilities?.products?.includes("DELIVERY") ?? false) },
          { tab: "LIVE" as const, label: "En vivo", icon: "live", show: (capabilities?.permissions.includes("live.manage") ?? false) && (capabilities?.products?.includes("LIVE") ?? false) },
          { tab: "MESSAGES" as const, label: "Mensajes", icon: "chat", show: chatOn && (capabilities?.permissions.includes("messages.reply") ?? false), count: unreadMessages },
          { tab: "VIDEOS" as const, label: "Videos", icon: "video", show: (capabilities?.permissions.includes("videos.manage") ?? false) && (capabilities?.products?.includes("COMMERCE") ?? true) },
        ].filter((item) => item.show).map((item) => {
          const inner = (
            <>
              <span className={s.navIcon}><NavIcon name={item.icon} />{item.label}</span>
              {item.count ? <span className={s.count} aria-hidden="true">{item.count}</span> : null}
            </>
          );
          const label = item.count ? `${item.label}, ${item.count} activos` : item.label;
          return onSelect ? (
            <button key={item.tab} type="button" aria-label={label} aria-current={active === item.tab ? "page" : undefined} onClick={() => onSelect(item.tab)} className={s.navItem}>
              {inner}
            </button>
          ) : (
            <a key={item.tab} href={item.tab === "ORDERS" ? "/ops" : `/ops?tab=${item.tab}`} aria-label={label} className={s.navItem}>
              {inner}
            </a>
          );
        })}
      </nav>

      <nav className={s.navSecondary} aria-label="Otras páginas">
        {(operator.role === "ADMIN" || operator.role === "MANAGER" || operator.role === "CASHIER") && (hasDrivers || offers(capabilities, "DELIVERY")) && (
          <a href="/tracking" aria-current={active === "TRACKING" ? "page" : undefined} className={s.navItem}><span className={s.navIcon}><NavIcon name="map" />Seguimiento</span></a>
        )}
        {/* A MANAGER only handles FastPay drivers in Administración. */}
        {(operator.role === "ADMIN" || (operator.role === "MANAGER" && hasDrivers)) && (
          <a href="/admin" aria-current={active === "ADMIN" ? "page" : undefined} className={s.navItem}><span className={s.navIcon}><NavIcon name="settings" />Administración</span></a>
        )}
      </nav>

      {(operator.role === "ADMIN" || operator.role === "MANAGER") && (
        <div className={s.navFoot}>
          {onSelect ? (
            <button type="button" aria-current={active === "LINKS" ? "page" : undefined} onClick={() => onSelect("LINKS")} className={s.navItem}>
              <span className={s.navIcon}><NavIcon name="qr" />Enlaces y QR</span>
            </button>
          ) : (
            <a href="/ops?tab=LINKS" className={s.navItem}><span className={s.navIcon}><NavIcon name="qr" />Enlaces y QR</span></a>
          )}
        </div>
      )}

      <div className={s.user}>
        <div>
          <p className={s.userName}>{operator.displayName}</p>
          <p className={s.userRole}>{ROLE_LABELS[operator.role] ?? operator.role}</p>
        </div>
        <button type="button" onClick={onLogout} className={s.logout} aria-label="Cerrar sesión" title="Cerrar sesión">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>
        </button>
      </div>
    </aside>
  );
}
