"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  getOperationsCapabilities,
  getStaffSession,
  getStaffTrackingDeliveries,
  logoutStaff,
  type OperationsCapabilities,
  type OrderPaymentStatus,
  type StaffSessionUser,
  type StaffTrackingDelivery,
  type StaffTrackingResponse,
} from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import OpsStrip, { NavIcon } from "../../ops/components/ops-strip";
import w2 from "../../ops/components/ops-w2.module.css";
import TrackingOpsMap, { type MapDriver } from "./tracking-ops-map";
import s from "./tracking.module.css";

type TrackingTab = "ACTIVE" | "DELIVERED";

const SIGNAL_LOST_SECONDS = 120;

function canViewTracking(user: StaffSessionUser) {
  return user.role === "ADMIN" || user.role === "MANAGER" || user.role === "CASHIER";
}

function statusLabel(d: StaffTrackingDelivery) {
  switch (d.status) {
    case "ASSIGNED":
    case "ACCEPTED":
      return "Va a recoger";
    case "PICKED_UP":
      return "Recogido";
    case "EN_ROUTE":
      return "En camino";
    case "ARRIVED":
      return "En destino";
    case "DELIVERED":
      return "Entregado";
  }
}

const PAYMENT_LABELS: Partial<Record<OrderPaymentStatus, string>> = {
  PAID: "Pagado",
  PENDING: "Cobrar al entregar",
  AWAITING_CONFIRMATION: "Pago por confirmar",
  NOT_REQUIRED: "Sin cobro",
  FAILED: "Pago fallido",
};

const minutesSince = (iso: string | null | undefined, now: number) => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((now - t) / 60000));
};

/**
 * Approved W3 rule: a delivery is late when the time since pickup (or since assignment, while it
 * is not picked up yet) passes the quote's maximum ETA. Otherwise it shows the minutes left.
 */
function timing(d: StaffTrackingDelivery, now: number) {
  const max = d.quote.eta.maxMinutes;
  const min = d.quote.eta.minMinutes;
  const elapsed = minutesSince(d.timeline.pickedUpAt ?? d.assignment?.assignedAt, now);
  if (max === null || elapsed === null) return { late: false, label: null as string | null };
  if (elapsed > max) return { late: true, label: `Va tarde, ${elapsed - max} min` };
  const from = Math.max(0, (min ?? max) - elapsed);
  const to = Math.max(1, max - elapsed);
  return { late: false, label: from === to || from === 0 ? `Llega en ${to} min` : `Llega en ${from} a ${to} min` };
}

function minutesBetween(from: string | null | undefined, to: string | null | undefined) {
  if (!from || !to) return null;
  return Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000);
}

function gpsAge(d: StaffTrackingDelivery, now: number) {
  const iso = d.latestGps?.capturedAt ?? d.latestGps?.receivedAt;
  if (!iso) return { seconds: null as number | null, label: "sin GPS todavía" };
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  return { seconds, label: seconds < 60 ? `GPS hace ${seconds} s` : `GPS hace ${Math.floor(seconds / 60)} min` };
}

const time = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat("es-BO", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)) : "";

/** V6: the store's own delivery (Yango, PedidosYa…) has no FastPay driver and no GPS. */
const isStore = (d: StaffTrackingDelivery) => d.carrier === "STORE";
const carrierName = (d: StaffTrackingDelivery) =>
  isStore(d) ? d.store?.company ?? "Tu delivery" : d.assignment?.driver?.name ?? "Sin repartidor";

function steps(d: StaffTrackingDelivery) {
  if (isStore(d)) return [
    { label: "En camino", at: d.timeline.enRouteAt },
    { label: "Entregado", at: d.timeline.deliveredAt },
  ];
  return [
    { label: "Asignado", at: d.assignment?.assignedAt },
    { label: "Aceptado", at: d.assignment?.acceptedAt },
    { label: "Recogido", at: d.timeline.pickedUpAt },
    { label: "En camino", at: d.timeline.enRouteAt },
    { label: "En destino", at: d.timeline.arrivedAt },
    { label: "Entregado", at: d.timeline.deliveredAt },
  ];
}

export default function TrackingClient() {
  const [user, setUser] = useState<StaffSessionUser | null>(null);
  const [capabilities, setCapabilities] = useState<OperationsCapabilities | null>(null);
  const [data, setData] = useState<StaffTrackingResponse | null>(null);
  const [tab, setTab] = useState<TrackingTab>("ACTIVE");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [shown, setShown] = useState(10);

  const loadTracking = useCallback(async (showBusy: boolean) => {
    if (showBusy) setRefreshing(true);
    try {
      setData(await getStaffTrackingDeliveries());
      setNow(Date.now());
      setError(null);
    } catch {
      setError("No se pudo cargar el seguimiento. Revisa la conexión y toca Actualizar.");
    } finally {
      if (showBusy) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = await getStaffSession();
        if (cancelled) return;
        if (session.user.passwordChangeRequired) {
          window.location.href = "/ops";
          return;
        }
        setUser(session.user);
        if (canViewTracking(session.user)) {
          const [tracking, caps] = await Promise.all([getStaffTrackingDeliveries(), getOperationsCapabilities().catch(() => null)]);
          if (cancelled) return;
          setData(tracking);
          setCapabilities(caps);
          setNow(Date.now());
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error && /401|sesi/i.test(e.message) ? "Tu sesión terminó. Vuelve a entrar desde Pedidos." : "No se pudo abrir Seguimiento. Revisa la conexión y recarga la página.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!user || !canViewTracking(user)) return;
    const timer = window.setInterval(() => void loadTracking(false), 10_000);
    return () => window.clearInterval(timer);
  }, [loadTracking, user]);

  const visible = useMemo(() => {
    const source = tab === "ACTIVE" ? data?.active ?? [] : data?.delivered ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return source;
    return source.filter((d) =>
      [d.order.orderNumber, d.recipient.name, d.recipient.phone, d.destination.address, carrierName(d), d.store?.driver ?? "", d.assignment?.driver?.code ?? ""]
        .some((v) => v.toLowerCase().includes(q)),
    );
  }, [data, search, tab]);

  const selected = tab === "ACTIVE" ? visible.find((d) => d.id === selectedId) ?? visible[0] ?? null : null;

  const drivers = useMemo<MapDriver[]>(() => (data?.active ?? []).flatMap((d) => {
    const point = d.latestGps?.point;
    if (!point) return [];
    const tone: MapDriver["tone"] = d.status === "ASSIGNED" || d.status === "ACCEPTED" ? "pickup" : timing(d, now).late ? "late" : "ontime";
    return [{ id: d.id, label: `#${d.order.orderNumber}`, point, tone }];
  }), [data, now]);

  async function handleLogout() {
    try { await logoutStaff(); } catch { /* the session may already be gone */ }
    window.location.href = "/ops";
  }

  if (loading) {
    return <main className={w2.shell}><div className={w2.content}><p className={w2.subtitle}>Cargando seguimiento…</p></div></main>;
  }

  if (!user || !canViewTracking(user)) {
    return (
      <main className={w2.shell}>
        <div className={w2.content}>
          <h1 className={w2.title}>Seguimiento</h1>
          <p className={w2.subtitle}>{error ?? "Tu usuario no puede ver el seguimiento de envíos. Pide acceso a quien administra la tienda."}</p>
          <div className={s.actions}><a href="/ops" className={s.secondary}>Volver a Pedidos</a></div>
        </div>
      </main>
    );
  }

  const activeCount = data?.summary.active ?? 0;
  const deliveredCount = data?.summary.delivered ?? 0;
  const hasDrivers = capabilities?.products?.includes("DELIVERY") ?? true;

  return (
    <div className={w2.shell}>
      <OpsStrip tenantCode={user.tenantCode} branchCode={user.branchCode} operator={user} capabilities={capabilities} ordersCount={0} active="TRACKING" onLogout={() => void handleLogout()} />

      <main className={w2.content}>
        <header className={w2.head}>
          <div>
            <h1 className={w2.title}>Seguimiento</h1>
            <p className={w2.subtitle}>{hasDrivers ? "Envíos en camino y dónde está cada repartidor." : "Envíos en camino con tu delivery."}{data ? ` Última actualización ${time(data.generatedAt)}.` : ""}</p>
          </div>
          <div className={w2.tools}>
            <div className={w2.filters} role="group" aria-label="Envíos">
              <button type="button" className={w2.filter} aria-pressed={tab === "ACTIVE"} onClick={() => setTab("ACTIVE")}>En reparto, {activeCount}</button>
              <button type="button" className={w2.filter} aria-pressed={tab === "DELIVERED"} onClick={() => setTab("DELIVERED")}>Entregados hoy, {deliveredCount}</button>
            </div>
            <label className={w2.searchBox}>
              <NavIcon name="search" size={18} />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={hasDrivers ? "Pedido, cliente o repartidor" : "Pedido, cliente o empresa"} aria-label="Buscar envío" className={w2.search} />
            </label>
            <button type="button" className={s.refresh} onClick={() => void loadTracking(true)} disabled={refreshing}>{refreshing ? "Actualizando…" : "Actualizar"}</button>
          </div>
        </header>

        {error && <p className={s.error} role="alert">{error}</p>}

        {tab === "ACTIVE" ? (
          visible.length === 0 ? (
            <div className={s.empty}>
              <p className={s.emptyTitle}>{search ? "Ningún envío coincide con la búsqueda" : "No hay envíos en camino ahora"}</p>
              <p className={s.emptyText}>{search ? "Revisa el número de pedido o el nombre." : hasDrivers ? "Cuando un repartidor recoja un pedido, aparece aquí con su ubicación." : "Cuando marques un pedido en camino con tu delivery, aparece aquí."}</p>
              {!search && deliveredCount > 0 && <button type="button" className={s.refresh} onClick={() => setTab("DELIVERED")}>Ver entregados hoy</button>}
            </div>
          ) : (
            <div className={s.layout}>
              <ul className={s.list} aria-label="Envíos en reparto">
                {visible.map((d) => {
                  const t = timing(d, now);
                  const gps = gpsAge(d, now);
                  const lost = gps.seconds !== null && gps.seconds > SIGNAL_LOST_SECONDS;
                  return (
                    <li key={d.id}>
                      <button type="button" className={s.item} aria-current={selected?.id === d.id ? "true" : undefined} onClick={() => setSelectedId(d.id)}>
                        <span className={s.itemTop}>
                          <span className={s.itemNumber}>#{d.order.orderNumber}</span>
                          <span className={`${s.chip} ${t.late ? s.chipLate : d.status === "ASSIGNED" || d.status === "ACCEPTED" ? s.chipNeutral : s.chipOk}`}>{t.late ? "Va tarde" : statusLabel(d)}</span>
                        </span>
                        <span className={s.itemDriver}>{d.recipient.name}</span>
                        <span className={s.itemLine}>
                          {t.label && <span className={t.late ? s.lateText : undefined}>{t.label}, </span>}
                          {carrierName(d)}{lost || isStore(d) ? "" : `, ${gps.label}`}
                        </span>
                        {lost && <span className={s.signalLost}>Sin señal hace {Math.floor((gps.seconds ?? 0) / 60)} min, llama al repartidor</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className={s.side}>
                <TrackingOpsMap origin={data?.origin ?? null} drivers={drivers} destination={selected?.destination.point ?? null} selectedId={selected?.id ?? null} hasDrivers={hasDrivers} />
                {selected && <DeliveryDetail d={selected} now={now} />}
              </div>
            </div>
          )
        ) : visible.length === 0 ? (
          <div className={s.empty}>
            <p className={s.emptyTitle}>{search ? "Ningún envío coincide con la búsqueda" : "Todavía no hay entregas hoy"}</p>
            <p className={s.emptyText}>Las entregas confirmadas aparecen aquí con su tiempo total.</p>
          </div>
        ) : (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead>
                <tr><th>Pedido</th><th>Cliente</th><th>{hasDrivers ? "Repartidor" : "Empresa"}</th><th>Dirección</th><th>Entregado</th><th>Tiempo</th><th>Prueba</th></tr>
              </thead>
              <tbody>
                {visible.slice(0, shown).map((d) => {
                  const ride = minutesBetween(d.timeline.pickedUpAt ?? d.assignment?.assignedAt, d.timeline.deliveredAt);
                  const lateRide = ride !== null && d.quote.eta.maxMinutes !== null && ride > d.quote.eta.maxMinutes;
                  const total = d.timeline.deliveredAt ? Math.round((new Date(d.timeline.deliveredAt).getTime() - new Date(d.createdAt).getTime()) / 60000) : null;
                  return (
                    <tr key={d.id}>
                      <td><a href={`/track/${d.trackingToken}`}>#{d.order.orderNumber}</a></td>
                      <td>{d.recipient.name}</td>
                      <td>{carrierName(d)}</td>
                      <td className={s.addressCell}>{d.destination.address}</td>
                      <td>{time(d.timeline.deliveredAt)}</td>
                      <td className={lateRide ? s.lateText : undefined}>{total !== null ? `${total} min${lateRide ? ", tarde" : ""}` : ""}</td>
                      <td><span className={`${s.chip} ${d.podVerified ? s.chipOk : s.chipNeutral}`}>{d.podVerified ? "Código verificado" : isStore(d) ? "Marcado en Pedidos" : "Sin código"}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {visible.length > shown && (
              <button type="button" className={s.moreRows} onClick={() => setShown(visible.length)}>Ver los {visible.length - shown} envíos restantes</button>
            )}
          </div>
        )}

        <p className={s.foot}>{hasDrivers ? "Solo lectura. El repartidor cambia el estado desde su app; los envíos con tu delivery se marcan en Pedidos." : "Solo lectura. Los envíos con tu delivery se marcan en Pedidos."}</p>
      </main>
    </div>
  );
}

function DeliveryDetail({ d, now }: { d: StaffTrackingDelivery; now: number }) {
  const t = timing(d, now);
  const driver = d.assignment?.driver;
  const payment = PAYMENT_LABELS[d.order.paymentStatus] ?? d.order.paymentStatus;
  const km = d.quote.distanceMeters !== null ? `, ${(d.quote.distanceMeters / 1000).toFixed(1)} km` : "";
  return (
    <section className={s.detail} aria-label={`Pedido ${d.order.orderNumber}`}>
      <div className={s.detailTop}>
        <div>
          <div className={s.detailHead}>
            <h2 className={s.detailTitle}>Pedido #{d.order.orderNumber}, {d.recipient.name}</h2>
            {t.label && <span className={`${s.chip} ${t.late ? s.chipLate : s.chipOk}`}>{t.label}</span>}
          </div>
          <p className={s.summary}>
            {formatMoney(d.order.total, d.order.currency)}, {payment.toLowerCase()}{km}. {d.destination.address}{d.destination.reference ? `, ${d.destination.reference}` : ""}.
          </p>
          <p className={s.summary}>
            Cliente {d.recipient.phone}. {isStore(d)
              ? `Va con ${d.store?.company ?? "tu delivery"}${d.store?.driver ? `, conductor ${d.store.driver}` : ""}.`
              : `Repartidor ${driver?.name ?? "sin asignar"}${driver?.phone ? `, ${driver.phone}` : ""}.`}
          </p>
        </div>
        <div className={s.actions}>
          {driver?.phone && <a href={`tel:${driver.phone}`} className={s.secondary}>Llamar al repartidor</a>}
          {isStore(d) && d.store?.trackingUrl && <a href={d.store.trackingUrl} target="_blank" rel="noopener noreferrer" className={s.secondary}>Abrir seguimiento{d.store.company ? ` de ${d.store.company}` : ""}</a>}
          <a href={`/track/${d.trackingToken}`} className={s.primary}>Ver seguimiento</a>
        </div>
      </div>
      <ol className={s.steps} aria-label="Pasos del envío">
        {steps(d).map((st) => (
          <li key={st.label} className={`${s.step} ${st.at ? s.stepDone : ""}`}>
            <span className={s.stepLabel}>{st.label}</span>
            <span className={s.stepTime}>{st.at ? time(st.at) : "Pendiente"}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
