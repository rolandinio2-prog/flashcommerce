"use client";

import OpsPosCheckout from './ops-pos-checkout';

import { useCallback, useEffect, useRef, useState } from "react";

import {
  errorText, FlashApiError,
  confirmOperationalCashPayment,
  getOperationalOrders,
  getOperationsCapabilities,
  type DeliveryProblem,
  type OperationsCapabilities,
  handoffOperationalDelivery,
  updateOperationalOrderStatus,
  type OperationalOrder,
  type OperationalOrderStatus,
  type StaffSessionUser,
} from "../../../../lib/flash-api";

import OpsCajaSummary from './ops-caja-summary';
import OpsCajaSales from './ops-caja-sales';
import OpsCashWorkbench, { cashPending } from './ops-cash-workbench';
import OpsCashDialog from './ops-cash-dialog';
import { canReceiveCashPayment, cashOrderFingerprint } from './ops-cash-eligibility';
import OpsTablesPanel from "./ops-tables-panel";
import OpsReservationsPanel from "./ops-reservations-panel";
import OpsCourierPanel from "../../../(delivery)/_components/ops-courier-panel";
import { DeliveryProblemBand, DeliveryProblemPanel, useDeliveryProblems } from "./ops-delivery-problems";
import OpsFleetPanel from "../../../(delivery)/_components/ops-fleet-panel";
import OpsLivePanel from "./ops-live-panel";
import OpsMessagesPanel from "./ops-messages-panel";
import { OpsOrderCard, OpsOrderPanel, type OrderOps } from "./ops-order-card";
import { getNextStatus, isLate, isPaymentVerified, lateReason, waitMinutes } from "./ops-order-view";
import { OpsShipDialog } from "./ops-shipping";
import { OpsStoreDeliveryDialog } from "./ops-store-delivery";
import OpsVideosPanel from "./ops-videos-panel";
import OpsRefunds from "./ops-refunds";
import OpsCancelOrder from "./ops-cancel-order";
import cancelStyles from "./ops-cancel-order.module.css";
import CommercialLinksPanel from "./commercial-links-panel";
import { formatMoney } from "../../../../lib/money";
import s from "./ops-w2.module.css";
import board from "./ops-orders.module.css";
import OpsStrip, { NavIcon, PageTitle, offers, type OpsTab } from "./ops-strip";


/** Cards shown per column before «Ver N más». */
const COLUMN_PREVIEW = 6;

type TypeFilter = "ALL" | "DELIVERY" | "TAKEAWAY" | "DINE_IN" | "SHIP" | "REFUNDS";
const TYPE_FILTERS: { value: TypeFilter; label: string; also?: string }[] = [
  { value: "ALL", label: "Todos" },
  { value: "DELIVERY", label: "Envío" },
  { value: "TAKEAWAY", label: "Para llevar", also: "PICKUP" },
  { value: "DINE_IN", label: "En el local" },
  { value: "SHIP", label: "Encomienda" },
  // LQ5: QR-paid orders delivered in the last 7 days, to register a return.
  { value: "REFUNDS", label: "Devoluciones" },
];

interface CashPaymentReceipt {
  orderNumber: string;
  currency: string;
  total: number;
  change: number;
}
interface OpsOrdersClientProps {
  tenantCode: string;
  branchCode: string;
  operator: StaffSessionUser;
  onLogout: () => void;
}

interface StatusColumn {
  status: OperationalOrderStatus;
  title: string;
  hint: string;
}


const STATUS_COLUMNS: StatusColumn[] = [
  { status: "PENDING", title: "Por confirmar pago", hint: "Esperan el pago o tu revisión." },
  { status: "CONFIRMED", title: "Confirmados", hint: "Listos para preparar." },
  { status: "PREPARING", title: "En preparación", hint: "Prepáralos y marca listo al terminar." },
  { status: "READY", title: "Listos", hint: "Esperan al cliente o al repartidor." },
];

/** The session is of another branch: what is on screen no longer belongs to it. */
class ScopeError extends Error {}

/** R4b: tells the business its FlashCommerce subscription is about to expire or has expired. */
function SubscriptionNotice({ notice }: { notice: NonNullable<OperationsCapabilities["subscription"]> }) {
  const date = (d: string) =>
    new Date(`${d}T12:00:00`).toLocaleDateString("es-BO", { day: "2-digit", month: "long" });
  const text =
    notice.state === "DUE_SOON"
      ? notice.daysLeft === 0
        ? `Tu suscripción de FlashCommerce vence hoy.`
        : `Tu suscripción de FlashCommerce vence en ${notice.daysLeft} días (${date(notice.paidUntil)}).`
      : `Tu suscripción de FlashCommerce venció el ${date(notice.paidUntil)}. El servicio se suspenderá el ${date(notice.suspendsOn)} si no se registra el pago.`;
  return (
    <div
      role="status"
      className={s.message} data-tone={notice.state === "DUE_SOON" ? undefined : "alert"}
    >
      {text} Comunícate con FlashCommerce para renovarla.
    </div>
  );
}

// =========================================================
// 4. COMPONENTE KDS
// =========================================================

export default function OpsOrdersClient({
  tenantCode,
  branchCode,
  operator,
  onLogout,
}: OpsOrdersClientProps) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");
  const [search, setSearch] = useState("");
  const [boardStatus, setBoardStatus] = useState<OperationalOrderStatus | null>(null);
  const [toolsOpen, setToolsOpen] = useState<"SEARCH" | "FILTER" | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(() => Date.now());
  const [orders, setOrders] = useState<OperationalOrder[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const selectedOrder = orders.find((order) => order.id === selectedOrderId) ?? null;
  // V5: the courier order being marked as shipped.
  const [shipOrder, setShipOrder] = useState<OperationalOrder | null>(null);
  // V6: «Entregar con tu delivery» (send) or «Cambiar datos del envío» (editing).
  const [storeOrder, setStoreOrder] = useState<{ order: OperationalOrder; editing: boolean } | null>(null);
  const panelOpener = useRef<HTMLElement | null>(null);
  function openOrder(id: string, opener: HTMLElement) {
    panelOpener.current = opener;
    setSelectedOrderId(id);
  }
  function closeOrder() {
    setSelectedOrderId(null);
    const opener = panelOpener.current;
    panelOpener.current = null;
    window.setTimeout(() => opener?.focus(), 0);
  }
  // The card is gone after cancelling: the notice says what is left to do and takes the focus.
  const [cancelled, setCancelled] = useState<string | null>(null);
  const cancelledRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (cancelled) cancelledRef.current?.focus(); }, [cancelled]);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (toolsOpen === "SEARCH") searchRef.current?.focus(); }, [toolsOpen]);

  const [loading, setLoading] = useState(true);
  const [capabilities, setCapabilities] = useState<OperationsCapabilities | null>(null);

  // T7b: what a driver reported with an order already picked up; it shows in every section.
  const { problems, failed: problemsFailed, remove: removeProblem } = useDeliveryProblems(capabilities?.permissions.includes("delivery.read") ?? false);
  const [openedProblem, setOpenedProblem] = useState<DeliveryProblem | null>(null);
  // Closed meanwhile by someone else or by the delivery: the panel stays, with the phones, until it is closed.
  const liveProblem = problems.find((p) => p.id === openedProblem?.id);
  const openProblem = liveProblem ?? openedProblem;
  const [resolved, setResolved] = useState<string | null>(null);
  const resolvedRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (resolved) resolvedRef.current?.focus(); }, [resolved]);
  function closeProblem() {
    setOpenedProblem(null);
    const opener = panelOpener.current;
    panelOpener.current = null;
    window.setTimeout(() => opener?.focus(), 0);
  }
  function problemResolved(p: DeliveryProblem) {
    panelOpener.current = null;
    setOpenedProblem(null);
    removeProblem(p.id);
    setResolved(`Marcaste como resuelto el problema del pedido #${p.order.orderNumber}.${p.deliveryStatus === "ARRIVED" ? "" : " El pedido sigue en camino."}`);
  }

  function problemRecovered(p: DeliveryProblem, message: string) {
    panelOpener.current = null;
    setOpenedProblem(null);
    // Unlocking the code does not solve what the driver reported: that notice stays.
    if (p.reason === "CODE_LOCKED") removeProblem(p.id);
    setResolved(message);
  }

  /** What the 5 s refresh could not read: it goes away when the next one works. */
  const [loadError, setLoadError] = useState<string | null>(null);
  /** What an action could not do: it stays until the next action or until the person closes it. */
  const [error, setError] = useState<string | null>(null);

  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyHandoffDeliveryId, setBusyHandoffDeliveryId] = useState<
    string | null
  >(null);
  const [cashOrder, setCashOrder] =
    useState<OperationalOrder | null>(null);

  const [cashIdempotencyKey, setCashIdempotencyKey] = useState("");

  const [cashBusy, setCashBusy] = useState(false);
  const cashActionLock = useRef(false);
  const [cashSummaryRevision, setCashSummaryRevision] = useState(0);

  const [cashReceipt, setCashReceipt] = useState<CashPaymentReceipt | null>(
    null,
  );
  // The button that collected goes away with its order: the change to give takes the focus.
  const receiptRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (cashReceipt) receiptRef.current?.focus(); }, [cashReceipt]);
  // Other pages (Seguimiento) link to a section with /ops?tab=CASH and similar. This client
  // mounts only after the staff session loaded in the browser, so reading the URL here is safe.
  const [cashFocus, setCashFocus] = useState<string | null>(null);
  const [cajaTab, setCajaTab] = useState<"COLLECT" | "SALE" | "SALES">("COLLECT");
  const cajaTabKeys = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const tabs = [...(event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])];
    const step = event.key === "ArrowRight" ? 1 : tabs.length - 1;
    const target = tabs[(tabs.indexOf(event.currentTarget) + step) % tabs.length];
    if (!target) return;
    event.preventDefault();
    target.click();
    target.focus();
  };
  const [activeTab, setActiveTab] = useState<OpsTab>(() => {
    if (typeof window === "undefined") return "ORDERS";
    const tab = new URLSearchParams(window.location.search).get("tab");
    const tabs: OpsTab[] = ["ORDERS", "TABLES", "RESERVATIONS", "CASH", "COURIER", "FLEET", "LIVE", "VIDEOS", "MESSAGES", "LINKS"];
    return tab && (tabs as string[]).includes(tab) ? (tab as OpsTab) : "ORDERS";
  });

  const canOperateCash =
    capabilities?.permissions.includes("payments.cash") ?? false;

  // =======================================================
  // 5. CARGA DE PEDIDOS ACTIVOS
  // =======================================================

  const loadOrders = useCallback(async () => {
    try {
      const access = await getOperationsCapabilities();
      if (access.tenantCode !== tenantCode || access.branchCode !== branchCode) throw new ScopeError('La sucursal de la sesión cambió. Vuelve a ingresar.');
      setCapabilities(access);
      const result = await getOperationalOrders(tenantCode, branchCode);

      setOrders(result.orders);
      setLoadError(null);
      // Below 1280 px one state is seen at a time: the first load chooses it, and then the person does.
      if (result.orders.length) setBoardStatus((value) => value ?? (["CONFIRMED", "PENDING", "PREPARING", "READY"] as const).find((status) => result.orders.some((order) => order.status === status)) ?? null);
      setNow(Date.now());
    } catch (error) {
      // A short network failure keeps the screen: it must not throw away a sale or a payment half way.
      const lost = error instanceof ScopeError || (error instanceof FlashApiError && error.status >= 400 && error.status < 500 && error.status !== 429 && error.status !== 408);
      if (lost) {
        setCapabilities(null);
        setOrders([]);
        setActiveTab("ORDERS");
      }
      setLoadError(errorText(error, "No pudimos cargar los pedidos. Seguimos intentando."));
    } finally {
      setLoading(false);
    }
  }, [tenantCode, branchCode]);

  function orderCancelled(order: OperationalOrder, canRefund: boolean) {
    panelOpener.current = null;
    setSelectedOrderId(null);
    setCancelled(`Pedido #${order.orderNumber} cancelado. Falta devolver ${formatMoney(order.total, order.currency)}: ${canRefund ? "abre el pedido y registra la cuenta del cliente." : "avisa a administración para que registre la cuenta del cliente."}`);
    if (canRefund) setTypeFilter("REFUNDS");
    void loadOrders();
  }

  // 6. POLLING AUTOMÁTICO CADA 5 SEGUNDOS
  // =======================================================

  useEffect(() => {
    let stopped = false;
    let timerId: number | undefined;

    async function refreshOrders() {
      await loadOrders();

      if (!stopped) {
        timerId = window.setTimeout(refreshOrders, 5000);
      }
    }

    void refreshOrders();

    return () => {
      stopped = true;

      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    };
  }, [loadOrders]);

  // 7. AVANZAR ESTADO DEL PEDIDO
  // =======================================================

  async function advanceOrder(order: OperationalOrder) {
    const nextStatus = getNextStatus(order.status);

    if (!nextStatus) {
      return;
    }

    if (
      order.orderType === "DELIVERY" &&
      order.status === "READY" &&
      nextStatus === "COMPLETED"
    ) {
      setError(
        "El envío se completa desde la app del repartidor después de validar la entrega.",
      );

      return;
    }

    if (
      (nextStatus === "CONFIRMED" || nextStatus === "PREPARING") &&
      !isPaymentVerified(order) &&
      // Cash on delivery: the driver collects it, so the kitchen may prepare it.
      !order.cashOnDelivery
    ) {
      setError("El pedido no puede avanzar hasta verificar el pago");

      return;
    }

    setBusyOrderId(order.id);
    setError(null);

    try {
      await updateOperationalOrderStatus(order.id, nextStatus);

      await loadOrders();
    } catch (error) {
      if (error instanceof Error) {
        setError(error.message);
      } else {
        setError("No se pudo actualizar el pedido");
      }
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handoffDeliveryToDriver(
    order: OperationalOrder,
  ) {
    const delivery = order.delivery;

    if (!delivery) {
      setError("No se encontró el envío de este pedido");
      return;
    }

    if (delivery.status !== "ACCEPTED") {
      setError(
        "El repartidor debe aceptar la entrega antes de recibir el pedido.",
      );
      return;
    }

    setBusyHandoffDeliveryId(delivery.id);
    setError(null);

    try {
      await handoffOperationalDelivery(delivery.id);
      await loadOrders();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "No se pudo entregar el pedido al repartidor",
      );
    } finally {
      setBusyHandoffDeliveryId(null);
    }
  }

  function openCashPayment(order: OperationalOrder) {
    if (!canOperateCash || !canReceiveCashPayment(order) || !order.items.length || cashActionLock.current) return;
    setCashOrder(order);
    setCashIdempotencyKey(window.crypto.randomUUID());
    setCashReceipt(null);
  }

  function closeCashPayment() {
    if (cashActionLock.current) return;
    setCashOrder(null);
    setCashIdempotencyKey("");
  }

  /** Rejects with the reason; the dialog stays open and the same key makes a retry safe. */
  async function submitCashPayment(amount: string, till: string) {
    if (!cashOrder || cashActionLock.current) return;
    const currentOrder = orders.find(order => order.id === cashOrder.id);
    if (!canOperateCash || !currentOrder || !canReceiveCashPayment(currentOrder) || !currentOrder.items.length ||
        cashOrderFingerprint(currentOrder) !== cashOrderFingerprint(cashOrder))
      throw new Error("El pedido o tus permisos cambiaron. Cierra este cobro y revisa el pedido actualizado.");
    if (!cashIdempotencyKey) throw new Error("No existe una clave segura para esta operación");
    cashActionLock.current = true;
    setCashBusy(true);
    try {
      const result = await confirmOperationalCashPayment(cashOrder.id, { cashReceivedAmount: amount, terminalReference: till }, cashIdempotencyKey);
      const received = result.payment.cashReceivedAmount ?? Number(amount);
      setCashReceipt({
        orderNumber: result.order.orderNumber,
        currency: result.order.currency,
        total: result.order.total,
        change: result.payment.cashChangeAmount ?? Math.round((received - result.order.total) * 100) / 100,
      });
      setCashOrder(null);
      setCashIdempotencyKey("");
      setCashSummaryRevision(value => value + 1);
      await loadOrders();
    } finally {
      cashActionLock.current = false;
      setCashBusy(false);
    }
  }

  const orderOps: OrderOps = {
    capabilities, now, busyOrderId, busyDeliveryId: busyHandoffDeliveryId, open: openOrder,
    advance: (order) => void advanceOrder(order),
    handoff: (order) => void handoffDeliveryToDriver(order),
    collect: (order) => { setSelectedOrderId(null); setCashFocus(order.id); setCajaTab("COLLECT"); setActiveTab("CASH"); },
    ship: (order) => setShipOrder(order),
    storeDelivery: (order, editing) => setStoreOrder({ order, editing }),
    reload: () => void loadOrders(),
  };

  const term = search.trim().toLowerCase();
  const typeFilters = TYPE_FILTERS.filter((f) => (f.value !== "DINE_IN" || offers(capabilities, "DINE_IN")) && (f.value !== "REFUNDS" || Boolean(capabilities?.permissions.includes("orders.refund"))));
  const chooseType = (value: TypeFilter) => { setTypeFilter(value); setCancelled(null); };
  const shown = orders.filter((order) =>
    (typeFilter === "ALL" || (typeFilter === "SHIP" ? Boolean(order.shipCity) : order.orderType === typeFilter && !(typeFilter === "TAKEAWAY" && order.shipCity)) || TYPE_FILTERS.some((f) => f.value === typeFilter && f.also === order.orderType)) &&
    (!term || String(order.orderNumber).toLowerCase().includes(term.replace(/^#/, "")) || (order.fulfillment?.customerName ?? "").toLowerCase().includes(term)));
  const lateOrders = orders.filter((order) => isLate(order, now)).sort((a, b) => waitMinutes(b, now) - waitMinutes(a, now));
  const oldest = lateOrders[0];
  const state = boardStatus ?? "PENDING";
  function goToOrder(order: OperationalOrder) {
    setTypeFilter("ALL"); setSearch(""); setBoardStatus(order.status);
    setExpanded((value) => ({ ...value, [order.status]: true }));
    window.setTimeout(() => document.getElementById(`order-${order.id}`)?.focus(), 0);
  }
  const selectedCanCancel = selectedOrder && selectedOrder.paidWithQr && capabilities?.orderStatuses.includes("CANCELLED") &&
    (selectedOrder.status === "PENDING" || selectedOrder.status === "CONFIRMED" || (selectedOrder.status === "PREPARING" && (operator.role === "ADMIN" || operator.role === "MANAGER")));

  // =======================================================
  // 8. INTERFAZ KDS
  // =======================================================

  // T7b: below the page title in Pedidos (FOR2n, VKXcd); above the section everywhere else.
  const driverNotices = <>
      {problemsFailed && !loadError && <p role="alert" className={s.message} data-tone="alert">No pudimos revisar los avisos de los repartidores. Seguimos intentando.</p>}
      {resolved && <div className={s.message} data-tone="ok">
      <NavIcon name="check" size={20} />
        <p ref={resolvedRef} role="status" tabIndex={-1}>{resolved}</p>
        <button type="button" onClick={() => setResolved(null)} className={s.secondaryButton}>Cerrar</button>
      </div>}
      <DeliveryProblemBand problems={problems} now={now} onOpen={(id, opener) => { panelOpener.current = opener; setSelectedOrderId(null); setResolved(null); setOpenedProblem(problems.find((p) => p.id === id) ?? null); }} />
  </>;

  return (
    <main className={s.shell}>
      <OpsStrip tenantCode={tenantCode} branchCode={branchCode} operator={operator} capabilities={capabilities} ordersCount={orders.length} active={activeTab} onSelect={setActiveTab} onLogout={onLogout} />

      <div className={s.content}>
      {capabilities?.subscription && <SubscriptionNotice notice={capabilities.subscription} />}

      {loadError && <p role="alert" className={s.message} data-tone="alert">{loadError}</p>}
      {error && <div className={s.message} data-tone="alert">
        <p role="alert">{error}</p>
        <button type="button" onClick={() => setError(null)} className={s.secondaryButton}>Cerrar</button>
      </div>}

      {cashReceipt && <div className={s.message} data-tone="ok">
        <p ref={receiptRef} role="status" tabIndex={-1}>Cobraste {formatMoney(cashReceipt.total, cashReceipt.currency)} del pedido #{cashReceipt.orderNumber}. Cambio: {formatMoney(cashReceipt.change, cashReceipt.currency)}.</p>
        <button type="button" onClick={() => setCashReceipt(null)} className={s.secondaryButton}>Cerrar</button>
      </div>}

      {activeTab !== "ORDERS" && driverNotices}

      <div>
        {activeTab === "CASH" && capabilities?.permissions.includes("payments.read") ? (
          <>
            <OpsCajaSummary revision={cashSummaryRevision} showFigures={cajaTab === "COLLECT"} title={(detail) => <PageTitle title="Caja" detail={detail} store={capabilities.store} tenantCode={tenantCode} branchCode={branchCode} />} canReconcile={capabilities.permissions.includes("payments.reconcile")} onChanged={() => void loadOrders()}
              tabs={<div className={s.cajaTabs} role="tablist" aria-label="Caja">
              <button type="button" role="tab" id="caja-tab-cobrar" aria-controls="caja-panel" aria-selected={cajaTab === "COLLECT"} tabIndex={cajaTab === "COLLECT" ? 0 : -1} onKeyDown={cajaTabKeys} className={s.cajaTab} onClick={() => setCajaTab("COLLECT")}>Por cobrar, {cashPending(orders).length}</button>
              {capabilities.permissions.includes('orders.create') && <button type="button" role="tab" id="caja-tab-venta" aria-controls="caja-panel" aria-selected={cajaTab === "SALE"} tabIndex={cajaTab === "SALE" ? 0 : -1} onKeyDown={cajaTabKeys} className={s.cajaTab} onClick={() => setCajaTab("SALE")}>Nueva venta</button>}
              <button type="button" role="tab" id="caja-tab-ventas" aria-controls="caja-panel" aria-selected={cajaTab === "SALES"} tabIndex={cajaTab === "SALES" ? 0 : -1} onKeyDown={cajaTabKeys} className={s.cajaTab} onClick={() => setCajaTab("SALES")}>Ventas</button>
            </div>} />
            <div id="caja-panel" role="tabpanel" aria-labelledby={cajaTab === "SALES" ? "caja-tab-ventas" : cajaTab === "SALE" ? "caja-tab-venta" : "caja-tab-cobrar"}>
              {cajaTab === "SALES"
                ? <OpsCajaSales canSetUp={operator.role === "ADMIN"} revision={cashSummaryRevision} live={capabilities.products?.includes("LIVE") ?? false} tables={offers(capabilities, "DINE_IN")} courier={(capabilities.products?.includes("DELIVERY") ?? true) && capabilities.permissions.includes("courier.read")} />
                : cajaTab === "SALE" && capabilities.permissions.includes('orders.create')
                ? <OpsPosCheckout cashier={operator.displayName} canCash={canOperateCash} canQr={capabilities.permissions.includes("payments.settle")} canSetUp={operator.role === "ADMIN"} dineIn={offers(capabilities, "DINE_IN")} onComplete={async()=>{setCashSummaryRevision(value=>value+1);await loadOrders();}} />
                : <OpsCashWorkbench key={cashFocus ?? "none"} focusId={cashFocus} orders={orders} now={now} canCollect={canOperateCash} busy={cashBusy || busyOrderId !== null} onCollect={openCashPayment} />}
            </div>
          </>
        ) : activeTab === "TABLES" && capabilities?.permissions.includes("tables.read") && offers(capabilities, "DINE_IN") ? (
          <OpsTablesPanel
            tenantCode={tenantCode}
            branchCode={branchCode}
            orders={orders}
            onOrdersChanged={loadOrders}
          />
        ) : activeTab === "COURIER" && capabilities?.permissions.includes("courier.read") && (capabilities.products?.includes("DELIVERY") ?? true) ? (
          <OpsCourierPanel
            canManage={capabilities.permissions.includes("courier.manage")}
            canSeeShifts={capabilities.permissions.includes("delivery.read")}
            canAssign={capabilities.permissions.includes("delivery.assign")}
          />
        ) : activeTab === "FLEET" && (operator.role === "ADMIN" || operator.role === "MANAGER") && capabilities?.permissions.includes("delivery.read") && capabilities.products?.includes("DELIVERY") ? (
          <OpsFleetPanel key={`${tenantCode}:${branchCode}`} canAssign={capabilities.permissions.includes("delivery.assign")} />
        ) : activeTab === "LIVE" && capabilities?.permissions.includes("live.manage") && capabilities.products?.includes("LIVE") ? (
          <OpsLivePanel tenantCode={tenantCode} branchCode={branchCode} storeOrigin={capabilities.store?.origin} />
        ) : activeTab === "MESSAGES" && capabilities?.permissions.includes("messages.reply") ? (
          <OpsMessagesPanel key={`${tenantCode}:${branchCode}`} />
        ) : activeTab === "VIDEOS" && capabilities?.permissions.includes("videos.manage") ? (
          <OpsVideosPanel tenantCode={tenantCode} branchCode={branchCode} storeOrigin={capabilities.store?.origin} />
        ) : activeTab === "RESERVATIONS" && capabilities?.permissions.includes("reservations.read") && offers(capabilities, "RESERVATIONS") ? (
          <OpsReservationsPanel
            tenantCode={tenantCode}
            branchCode={branchCode}
          />
        ) : activeTab === "LINKS" && (operator.role === "ADMIN" || operator.role === "MANAGER") ? (
          <CommercialLinksPanel key={`${tenantCode}:${branchCode}:${operator.sessionId}`} />
        ) : (
          <>
          <div className={s.head}>
            <div className={board.pageHead}>
              <PageTitle title="Pedidos de hoy" detail="Se actualiza solo cada 5 segundos." store={capabilities?.store} tenantCode={tenantCode} branchCode={branchCode} />
              {(orders.length > 0 || typeFilter !== "ALL") && <button type="button" className={board.toggle} aria-expanded={toolsOpen === "SEARCH"} aria-label="Buscar pedido" onClick={() => setToolsOpen((value) => value === "SEARCH" ? null : "SEARCH")}><NavIcon name="search" /></button>}
              <button type="button" className={board.toggle} aria-expanded={toolsOpen === "FILTER"} aria-label="Filtrar por tipo" data-on={typeFilter !== "ALL" || undefined} onClick={() => setToolsOpen((value) => value === "FILTER" ? null : "FILTER")}><NavIcon name="filter" /></button>
            </div>
            <div className={`${s.tools} ${board.tools}`} data-open={toolsOpen ?? undefined}>
              <div className={board.segment}>
                <div className={s.filters} role="group" aria-label="Tipo de pedido">
                  {typeFilters.map((f) => (
                    <button key={f.value} type="button" className={s.filter} aria-pressed={typeFilter === f.value} onClick={() => chooseType(f.value)}>
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              <select className={board.select} aria-label="Tipo de pedido" value={typeFilter} onChange={(event) => chooseType(event.target.value as TypeFilter)}>
                {typeFilters.map((f) => <option key={f.value} value={f.value}>{f.value === "ALL" ? "Todos los tipos" : f.label}</option>)}
              </select>
              <div className={`${s.searchBox} ${board.searchBox}`}>
              <NavIcon name="search" size={18} />
              <input
                ref={searchRef}
                type="search"
                className={s.search}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Número o cliente"
                aria-label="Buscar pedido por número o cliente"
              />
              </div>
            </div>
          </div>
          {activeTab === "ORDERS" && driverNotices}
          {cancelled && <p ref={cancelledRef} role="status" tabIndex={-1} className={cancelStyles.done}>{cancelled}</p>}
          {typeFilter === "REFUNDS" ? (
            <OpsRefunds />
          ) : loading ? (
            <p role="status" className={s.empty}>Cargando pedidos…</p>
          ) : orders.length === 0 && !error ? (
            <div className={board.none}>
              <span className={board.noneIcon}><NavIcon name="orders" size={32} /></span>
              <h2>Todavía no hay pedidos</h2>
              <p>Los pedidos de hoy aparecen aquí solos. Comparte el enlace de tu tienda para recibir el primero.</p>
              <div className={board.noneActions}>
                {(operator.role === "ADMIN" || operator.role === "MANAGER") && <button type="button" className={s.primaryButton} onClick={() => setActiveTab("LINKS")}>Compartir mi tienda</button>}
                {capabilities?.permissions.includes("payments.read") && capabilities.permissions.includes("orders.create") && <button type="button" className={s.secondaryButton} onClick={() => { setCajaTab("SALE"); setActiveTab("CASH"); }}>Registrar una venta en Caja</button>}
              </div>
            </div>
          ) : (
          <>
          {oldest && <button type="button" className={board.late} onClick={() => goToOrder(oldest)}>
            <NavIcon name="timer" />
            <span>#{oldest.orderNumber} {lateReason(oldest, now)}{lateOrders.length > 1 ? `. Hay ${lateOrders.length} atrasados` : ""}</span>
            <NavIcon name="chevron" size={18} />
          </button>}
          <div className={board.states} role="group" aria-label="Estado de los pedidos">
            {STATUS_COLUMNS.map((column) => <button key={column.status} type="button" className={board.state} aria-pressed={state === column.status} onClick={() => setBoardStatus(column.status)}>{column.title}, {shown.filter((order) => order.status === column.status).length}</button>)}
          </div>
          <div className={board.board}>
            {STATUS_COLUMNS.map((column) => {
              const columnOrders = shown.filter((order) => order.status === column.status);
              const open = expanded[column.status] ?? false;
              const visibleOrders = open ? columnOrders : columnOrders.slice(0, COLUMN_PREVIEW);
              const hidden = columnOrders.length - visibleOrders.length;

              return (
                <section key={column.status} className={board.column} data-active={state === column.status || undefined} aria-label={column.title}>
                  <div className={board.columnHead}>
                    <h2 className={s.columnTitle}>{column.title}</h2>
                    <span className={s.columnCount}>{columnOrders.length}</span>
                  </div>
                  <p className={board.columnHint}>{column.status === "READY" && !offers(capabilities, "DELIVERY") ? "Esperan al cliente." : column.hint}</p>
                  {columnOrders.length === 0 && <p className={s.empty}>Sin pedidos</p>}
                  <div className={board.cards}>{visibleOrders.map((order) => <OpsOrderCard key={order.id} order={order} ops={orderOps} />)}</div>
                  {(hidden > 0 || open) && columnOrders.length > COLUMN_PREVIEW && (
                    <button
                      type="button"
                      className={s.more}
                      aria-expanded={open}
                      onClick={() => setExpanded((value) => ({ ...value, [column.status]: !open }))}
                    >
                      {open ? "Ver menos" : `Ver ${hidden} más`}
                    </button>
                  )}
                </section>
              );
            })}
          </div>
          </>
          )}
          </>
        )}
      </div>
      {storeOrder && <OpsStoreDeliveryDialog order={storeOrder.order} editing={storeOrder.editing} onClose={() => setStoreOrder(null)} onDone={() => { setStoreOrder(null); void loadOrders(); }} />}
      {shipOrder && <OpsShipDialog order={shipOrder} onClose={() => setShipOrder(null)} onShipped={() => { setShipOrder(null); void loadOrders(); }} />}
      {selectedOrder && activeTab === "ORDERS" && !cashOrder && (
        <div
          className={s.scrim}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeOrder();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") { closeOrder(); return; }
            if (event.key !== "Tab") return;
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex=\"-1\"])"));
            if (items.length === 0) return;
            const first = items[0], last = items[items.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
          }}
        >
          <section className={s.panel} role="dialog" aria-modal="true" aria-label={`Pedido #${selectedOrder.orderNumber}`}>
            <OpsOrderPanel order={selectedOrder} ops={orderOps} onClose={closeOrder}
              shared={selectedOrder.delivery?.isShared ? orders.filter((order) => order.delivery?.id === selectedOrder.delivery?.id).map((order) => String(order.orderNumber)) : []}
              cancel={selectedCanCancel && capabilities ? (actions) => <OpsCancelOrder order={selectedOrder} disabled={busyOrderId !== null}
                canRefund={capabilities.permissions.includes("orders.refund")}
                onCancelled={() => orderCancelled(selectedOrder, capabilities.permissions.includes("orders.refund"))}>{actions}</OpsCancelOrder> : null} />
          </section>
        </div>
      )}
      {openProblem && <DeliveryProblemPanel key={openProblem.id} problem={openProblem} closed={!liveProblem} now={now} onClose={closeProblem} onResolved={problemResolved}
        canSeeMap={capabilities?.permissions.includes("delivery.monitor") ?? false} canResolve={capabilities?.permissions.includes("delivery.assign") ?? false}
        canRecover={capabilities?.permissions.includes("delivery.recover") ?? false} onRecovered={problemRecovered} />}
      {cashOrder && <OpsCashDialog key={cashOrder.id} cashier={operator.displayName} total={cashOrder.total} currency={cashOrder.currency}
        subtitle={`Pedido #${cashOrder.orderNumber}${cashOrder.fulfillment?.customerName ? `, ${cashOrder.fulfillment.customerName}` : ""}.`}
        note={cashOrder.paymentStatus === "AWAITING_CONFIRMATION" ? "Hay un QR pendiente. Al cobrar en efectivo, ese QR se anula." : undefined}
        onClose={closeCashPayment} onConfirm={submitCashPayment} />}
      </div>
    </main>
  );
}
