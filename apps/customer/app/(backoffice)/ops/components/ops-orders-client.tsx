"use client";

import OpsPosCheckout from './ops-pos-checkout';

import { useCallback, useEffect, useRef, useState } from "react";

import {
  confirmOperationalCashPayment,
  getOperationalOrders,
  getOperationsCapabilities,
  type OperationsCapabilities,
  handoffOperationalDelivery,
  updateOperationalOrderStatus,
  type OrderOrigin,
  type OrderPaymentStatus,
  type OperationalOrder,
  type OperationalOrderStatus,
  type StaffSessionUser,
} from "../../../../lib/flash-api";

import OpsCashPanel from './ops-cash-panel';
import OpsCashWorkbench from './ops-cash-workbench';
import OpsCashProducts from './ops-cash-products';
import { canReceiveCashPayment, cashOrderFingerprint } from './ops-cash-eligibility';
import OpsTablesPanel from "./ops-tables-panel";
import OpsReservationsPanel from "./ops-reservations-panel";
import OpsCourierPanel from "../../../(delivery)/_components/ops-courier-panel";
import OpsLivePanel from "./ops-live-panel";
import OpsVideosPanel from "./ops-videos-panel";
import CommercialLinksPanel from "./commercial-links-panel";
import { formatMoney } from "../../../../lib/money";
import s from "./ops-w2.module.css";

const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Administración",
  MANAGER: "Encargado",
  CASHIER: "Caja",
  KITCHEN: "Cocina",
  WAITER: "Mesero",
};

/** An order waiting this long (minutes) without being ready is shown as late. */
const LATE_AFTER_MINUTES = 15;
/** Cards shown per column before «Ver N más». */
const COLUMN_PREVIEW = 6;

type TypeFilter = "ALL" | "DELIVERY" | "TAKEAWAY" | "DINE_IN";
const TYPE_FILTERS: { value: TypeFilter; label: string; also?: string }[] = [
  { value: "ALL", label: "Todos" },
  { value: "DELIVERY", label: "Envío" },
  { value: "TAKEAWAY", label: "Para llevar", also: "PICKUP" },
  { value: "DINE_IN", label: "En el local" },
];

const NAV_ICON_PATHS: Record<string, string[]> = {
  orders: ["M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2", "M9 2h6v4H9z", "M9 12h6", "M9 16h6"],
  cash: ["M2 6h20v12H2z", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M6 12h.01", "M18 12h.01"],
  tables: ["M3 9h18", "M5 9v11", "M19 9v11", "M12 4v5"],
  calendar: ["M3 6h18v15H3z", "M16 3v4", "M8 3v4", "M3 11h18"],
  truck: ["M14 18V6H2v12h2", "M14 9h4l4 4v5h-2", "M9 18h6", "M6.5 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M17.5 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"],
  live: ["M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M16.2 7.8a6 6 0 0 1 0 8.4", "M7.8 16.2a6 6 0 0 1 0-8.4"],
  video: ["M2 6h14v12H2z", "M16 10l6-4v12l-6-4"],
  map: ["M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z", "M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"],
  settings: ["M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 14H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"],
  qr: ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M3 14h7v7H3z", "M14 14h3v3h-3z", "M20 14v.01", "M14 20h.01", "M20 20h1v1"],
  clock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 6v6l4 2"],
  search: ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M21 21l-4.3-4.3"],
};

function NavIcon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {(NAV_ICON_PATHS[name] ?? []).map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** «18 min», «2 h 5 min», «3 días». */
function formatWait(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) {
    const rest = minutes % 60;
    return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
  }
  const days = Math.floor(minutes / (24 * 60));
  return days === 1 ? "1 día" : `${days} días`;
}

function initials(text: string) {
  return text.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ ]/g, " ").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "FP";
}

// =========================================================
// KDS - DATOS DE FULFILLMENT
//
// Esta interfaz local permite mostrar los nuevos datos
// enviados por el backend sin obligarnos todavía a modificar
// otros módulos del frontend.
// =========================================================

interface OperationalOrderFulfillment {
  scheduledFor: string | null;
  customerName: string | null;
  customerPhone: string | null;
  tableCode: string | null;
  deliveryAddress: string | null;
  customerNotes: string | null;
}

type OperationalOrderWithFulfillment = OperationalOrder & {
  fulfillment?: OperationalOrderFulfillment;
};

interface CashPaymentReceipt {
  orderNumber: string;
  currency: string;
  total: number;
  received: number;
  change: number;
  transactionId: string | null;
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

type OpsTab = "ORDERS" | "TABLES" | "RESERVATIONS" | "CASH" | "COURIER" | "LIVE" | "VIDEOS" | "LINKS";

const STATUS_COLUMNS: StatusColumn[] = [
  { status: "PENDING", title: "Por confirmar pago", hint: "Esperan el pago o tu revisión." },
  { status: "CONFIRMED", title: "Confirmados", hint: "Pagados, listos para cocinar." },
  { status: "PREPARING", title: "En preparación", hint: "En cocina, marca listo al terminar." },
  { status: "READY", title: "Listos", hint: "Esperan al cliente o al repartidor." },
];

// =========================================================
// 1. ETIQUETAS DE MODALIDAD
// =========================================================

function getOrderTypeLabel(orderType: string) {
  switch (orderType) {
    case "DINE_IN":
      return "En el local";

    case "TAKEAWAY":
      return "Para llevar";

    case "PICKUP":
      return "Recoger programado";

    case "DELIVERY":
      return "Envío";

    default:
      return orderType;
  }
}

function getPaymentStatusLabel(status: OrderPaymentStatus) {
  switch (status) {
    case "NOT_REQUIRED":
      return "No requerido";

    case "PENDING":
      return "Pago pendiente";

    case "AWAITING_CONFIRMATION":
      return "Esperando confirmación";

    case "PAID":
      return "Pago verificado";

    case "FAILED":
      return "Pago fallido";

    case "EXPIRED":
      return "QR expirado";

    case "CANCELLED":
      return "Pago cancelado";

    case "REFUND_PENDING":
      return "Reembolso pendiente";

    case "REFUNDED":
      return "Reembolsado";

    case "REVIEW_REQUIRED":
      return "Revisión requerida";
  }
}

function getOrderOriginLabel(origin: OrderOrigin) {
  switch (origin) {
    case "LEGACY":
      return "Pedido anterior";

    case "PUBLIC_MENU":
      return "Menú público";

    case "TABLE_QR":
      return "QR de mesa";

    case "BRANCH_QR":
      return "QR de sucursal";

    case "OPS_STAFF":
      return "Personal de sucursal";

    case "RESERVATION_PREORDER":
      return "Prepedido de reserva";

    case "RESERVATION_CHECKIN":
      return "Check-in de reserva";
  }
}

function isOrderPaymentVerified(order: OperationalOrder): boolean {
  return (
    order.paymentStatus === "PAID" || order.paymentStatus === "NOT_REQUIRED"
  );
}


// =========================================================
// 2. FORMATO DE HORAS
//
// El piloto trabaja con la zona horaria de Bolivia.
// Más adelante podremos tomar el timezone de la sucursal.
// =========================================================

function formatBoliviaTime(value: string) {
  return new Date(value).toLocaleTimeString("es-BO", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "America/La_Paz",
  });
}

// =========================================================
// 3. FLUJO DE ESTADOS KDS
// =========================================================

function getNextStatus(
  status: OperationalOrderStatus,
): OperationalOrderStatus | null {
  switch (status) {
    case "PENDING":
      return "CONFIRMED";

    case "CONFIRMED":
      return "PREPARING";

    case "PREPARING":
      return "READY";

    case "READY":
      return "COMPLETED";

    default:
      return null;
  }
}

function getActionLabel(status: OperationalOrderStatus) {
  switch (status) {
    case "PENDING":
      return "Confirmar pedido";

    case "CONFIRMED":
      return "Iniciar preparación";

    case "PREPARING":
      return "Marcar listo";

    case "READY":
      return "Completar pedido";

    default:
      return "Continuar";
  }
}

function isAdvanceOrderPaymentLocked(
  order: OperationalOrderWithFulfillment,
): boolean {
  const nextStatus = getNextStatus(order.status);

  return Boolean(
    (nextStatus === "CONFIRMED" || nextStatus === "PREPARING") &&
    !isOrderPaymentVerified(order) &&
    // Cash on delivery: the driver collects it, so the kitchen may prepare it.
    !order.cashOnDelivery,
  );
}

function isAdvanceOrderPreparationLocked(
  order: OperationalOrderWithFulfillment,
): boolean {
  return Boolean(
    order.status === "CONFIRMED" &&
    order.reservation &&
    new Date(order.reservation.reservedFor).getTime() - Date.now() >
      60 * 60 * 1000,
  );
}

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
      className={`px-6 py-3 text-sm font-bold ${notice.state === "DUE_SOON" ? "bg-amber-100 text-amber-900" : "bg-red-100 text-red-900"}`}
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
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(() => Date.now());
  const [orders, setOrders] = useState<OperationalOrderWithFulfillment[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const selectedOrder = orders.find((order) => order.id === selectedOrderId) ?? null;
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

  const [loading, setLoading] = useState(true);
  const [capabilities, setCapabilities] = useState<OperationsCapabilities | null>(null);

  const [error, setError] = useState<string | null>(null);

  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyHandoffDeliveryId, setBusyHandoffDeliveryId] = useState<
    string | null
  >(null);
  const [cashOrder, setCashOrder] =
    useState<OperationalOrderWithFulfillment | null>(null);

  const [cashReceivedAmount, setCashReceivedAmount] = useState("");

  const [terminalReference, setTerminalReference] = useState("CAJA-01");

  const [cashIdempotencyKey, setCashIdempotencyKey] = useState("");

  const [cashBusy, setCashBusy] = useState(false);
  const cashActionLock = useRef(false);
  const [cashReview, setCashReview] = useState(false);
  const [cashSummaryRevision, setCashSummaryRevision] = useState(0);

  const [cashError, setCashError] = useState<string | null>(null);

  const [cashReceipt, setCashReceipt] = useState<CashPaymentReceipt | null>(
    null,
  );
  const [activeTab, setActiveTab] = useState<OpsTab>("ORDERS");

  const parsedCashReceived = Number(cashReceivedAmount.replace(",", "."));

  const calculatedCashChange =
    cashOrder &&
    Number.isFinite(parsedCashReceived) &&
    parsedCashReceived >= cashOrder.total
      ? Math.round((parsedCashReceived - cashOrder.total) * 100) / 100
      : null;

  const canOperateCash =
    capabilities?.permissions.includes("payments.cash") ?? false;

  // =======================================================
  // 5. CARGA DE PEDIDOS ACTIVOS
  // =======================================================

  const loadOrders = useCallback(async () => {
    setError(null);

    try {
      const access = await getOperationsCapabilities();
      if (access.tenantCode !== tenantCode || access.branchCode !== branchCode) throw new Error('La sucursal de la sesión cambió. Vuelve a ingresar.');
      setCapabilities(access);
      const result = await getOperationalOrders(tenantCode, branchCode);

      setOrders(result.orders);
      setNow(Date.now());
    } catch (error) {
      setCapabilities(null);
      setOrders([]);
      setActiveTab("ORDERS");
      if (error instanceof Error) {
        setError(error.message);
      } else {
        setError("No se pudieron recuperar los pedidos");
      }
    } finally {
      setLoading(false);
    }
  }, [tenantCode, branchCode]);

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

  async function advanceOrder(order: OperationalOrderWithFulfillment) {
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
      !isOrderPaymentVerified(order) &&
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
    order: OperationalOrderWithFulfillment,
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

  function openCashPayment(order: OperationalOrderWithFulfillment) {
    if (!canOperateCash || !canReceiveCashPayment(order) || !order.items.length || cashActionLock.current) return;
    setCashReview(false);
    setCashOrder(order);

    setCashReceivedAmount("");

    setCashIdempotencyKey(window.crypto.randomUUID());

    setCashError(null);
    setCashReceipt(null);
  }

  function closeCashPayment() {
    if (cashBusy || cashActionLock.current) {
      return;
    }

    setCashOrder(null);
    setCashReceivedAmount("");
    setCashIdempotencyKey("");
    setCashError(null);
  }

  async function submitCashPayment() {
    if (!cashOrder || cashActionLock.current) {
      return;
    }

    const currentOrder = orders.find(order => order.id === cashOrder.id);
    if (!canOperateCash || !currentOrder || !canReceiveCashPayment(currentOrder) || !currentOrder.items.length ||
        cashOrderFingerprint(currentOrder) !== cashOrderFingerprint(cashOrder)) {
      setCashReview(false);
      setCashError("El pedido o tus permisos cambiaron. Cierra este cobro y revisa el pedido actualizado.");
      return;
    }
    const normalizedAmount = cashReceivedAmount.trim().replace(",", ".");

    if (!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(normalizedAmount)) {
      setCashError("Ingresa un importe válido con máximo dos decimales");

      return;
    }

    if (Number(normalizedAmount) < cashOrder.total) {
      setCashError("El efectivo recibido no cubre el total del pedido");

      return;
    }

    if (terminalReference.trim().length < 2) {
      setCashError("Ingresa la referencia de la caja");

      return;
    }

    if (!cashIdempotencyKey) {
      setCashError("No existe una clave segura para esta operación");

      return;
    }

    if (!cashReview) { setCashReview(true); return; }
    cashActionLock.current = true;
    setCashBusy(true);
    setCashError(null);

    try {
      const result = await confirmOperationalCashPayment(
        cashOrder.id,
        {
          cashReceivedAmount: normalizedAmount,
          terminalReference: terminalReference.trim(),
        },
        cashIdempotencyKey,
      );

      const received =
        result.payment.cashReceivedAmount ?? Number(normalizedAmount);

      const change =
        result.payment.cashChangeAmount ??
        Math.round((received - result.order.total) * 100) / 100;

      setCashReceipt({
        orderNumber: result.order.orderNumber,

        currency: result.order.currency,

        total: result.order.total,

        received,

        change,

        transactionId: result.payment.providerTransactionId,
      });

      setCashOrder(null);
      setCashReceivedAmount("");
      setCashIdempotencyKey("");

      setCashSummaryRevision(value => value + 1);
      await loadOrders();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudo registrar el pago";

      setCashError(message);
    } finally {
      cashActionLock.current = false;
      setCashBusy(false);
    }
  }
  function renderOrder(order: OperationalOrderWithFulfillment, detail: boolean) {
                      const waitMinutes = Math.max(0, Math.floor((now - new Date(order.createdAt).getTime()) / 60000));
                      const late = order.status !== "READY" && waitMinutes >= LATE_AFTER_MINUTES;
                      const fulfillment = order.fulfillment;

                      // =====================================================
                      // MOSTRAR FULFILLMENT SÓLO SI EXISTE INFORMACIÓN REAL
                      // =====================================================

                      const hasFulfillmentData = Boolean(
                        fulfillment &&
                        (fulfillment.scheduledFor ||
                          fulfillment.customerName ||
                          fulfillment.customerPhone ||
                          fulfillment.tableCode ||
                          fulfillment.deliveryAddress),
                      );

                      const preparationLocked =
                        isAdvanceOrderPreparationLocked(order);

                      const paymentLocked = isAdvanceOrderPaymentLocked(order);

                      const paymentVerified = isOrderPaymentVerified(order);

                      const isReadyDelivery =
                        order.orderType === "DELIVERY" &&
                        order.status === "READY";

                      const operationalDelivery = order.delivery;

                      const memberOrders =
                        operationalDelivery?.isShared
                          ? orders
                              .filter(
                                (candidate) =>
                                  candidate.delivery?.id ===
                                  operationalDelivery.id,
                              )
                              .map(
                                (candidate) =>
                                  candidate.orderNumber,
                              )
                          : [];

                      const operationalDriver =
                        operationalDelivery?.assignment?.driver ?? null;

                      const handoffBusy =
                        operationalDelivery !== null &&
                        busyHandoffDeliveryId === operationalDelivery?.id;

                      return (
                        <article
                          key={order.id}
                          className={detail ? s.detail : `${s.card} ${late ? s.late : ""}`}
                        >
                          {detail && operationalDelivery?.isShared ? (
                            <div
                              className="mb-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900"
                              data-ops-shared-delivery="true"
                            >
                              <p className="font-bold">
                                Entrega conjunta de{" "}
                                {operationalDelivery.memberCount} pedidos
                              </p>

                              <p className="mt-1">
                                Pedidos:{" "}
                                {memberOrders
                                  .map((number) => `#${number}`)
                                  .join(", ")}
                              </p>

                              <p className="mt-1 text-xs">
                                Rol de este pedido:{" "}
                                {operationalDelivery.relationshipRole ===
                                "PRIMARY"
                                  ? "Principal"
                                  : "Adicional"}
                              </p>
                            </div>
                          ) : null}

                          {/* =================================
                                  CABECERA DEL PEDIDO
                              ================================= */}

                          <div className="flex items-start justify-between gap-4">
                            <div>
                              {detail ? (
                                <h2 className={s.orderNumber}>Pedido #{order.orderNumber}</h2>
                              ) : (
                                <button type="button" className={`${s.orderNumber} ${s.openOrder}`} onClick={(event) => openOrder(order.id, event.currentTarget)} aria-label={`Ver el pedido #${order.orderNumber}`}>
                                  #{order.orderNumber}
                                </button>
                              )}

                              <p className="mt-1 whitespace-nowrap text-sm font-semibold text-[var(--piedra)]">
                                {getOrderTypeLabel(order.orderType)}
                              </p>
                            </div>

                            <div className="flex flex-col items-end gap-1 text-right">
                              <span className={s.wait} title={late ? "Pedido atrasado" : undefined}>
                                <NavIcon name="clock" size={14} />
                                {formatWait(waitMinutes)}{late ? ", atrasado" : ""}
                              </span>
                              <p className="font-bold">
                                {formatMoney(order.total, order.currency)}
                              </p>

                              <p className="text-xs text-[var(--piedra)]">
                                Pedido a las {formatBoliviaTime(order.createdAt)}
                              </p>
                            </div>
                          </div>

                          <div
                            className={`mt-4 rounded-xl border p-3 ${
                              paymentVerified
                                ? "border-green-200 bg-green-50"
                                : order.paymentStatus === "FAILED" ||
                                    order.paymentStatus === "CANCELLED" ||
                                    order.paymentStatus === "REVIEW_REQUIRED"
                                  ? "border-red-200 bg-red-50"
                                  : "border-amber-200 bg-amber-50"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div>
                                <p className="text-xs font-bold text-zinc-500">
                                  Pago
                                </p>

                                <p
                                  className={`mt-1 font-bold ${
                                    paymentVerified
                                      ? "text-green-800"
                                      : order.paymentStatus === "FAILED" ||
                                          order.paymentStatus === "CANCELLED" ||
                                          order.paymentStatus ===
                                            "REVIEW_REQUIRED"
                                        ? "text-red-800"
                                        : "text-amber-800"
                                  }`}
                                >
                                  {order.cashOnDelivery && !paymentVerified
                                    ? "Efectivo al recibir"
                                    : getPaymentStatusLabel(order.paymentStatus)}
                                </p>
                              </div>

                              <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-zinc-700">
                                {getOrderOriginLabel(order.orderOrigin)}
                              </span>
                            </div>

                            {paymentLocked && (
                              <p className="mt-2 text-xs font-medium text-amber-800">
                                Preparación bloqueada hasta recibir la
                                confirmación automática de fondos.
                              </p>
                            )}
                            {order.cashOnDelivery && !paymentVerified && (
                              <p className="mt-2 text-xs font-medium text-amber-900">
                                El repartidor cobra {formatMoney(order.total, order.currency)} al
                                entregar. Puedes preparar el pedido.
                              </p>
                            )}
                          </div>

                          {canOperateCash && canReceiveCashPayment(order) && (
                            <button
                              type="button"
                              disabled={busyOrderId !== null || cashBusy}
                              onClick={() => openCashPayment(order)}
                              className="mt-3 w-full rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900 transition hover:bg-emerald-100 disabled:opacity-50"
                            >
                              {order.paymentStatus === "AWAITING_CONFIRMATION"
                                ? "Cobrar en efectivo y anular el QR"
                                : "Cobrar en efectivo"}
                            </button>
                          )}

                          {order.reservation && (detail ? (
                            <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-3">
                              <div className="flex items-center justify-between gap-3">
                                <p className="text-xs font-bold text-sky-700">
                                  Pedido anticipado
                                </p>
                                <span className="rounded-full bg-white px-2 py-1 text-xs font-bold text-sky-800">
                                  Reserva {order.reservation.reservationCode}
                                </span>
                              </div>
                              <p className="mt-2 text-lg font-black text-sky-950">
                                Preparar para las{" "}
                                {formatBoliviaTime(
                                  order.reservation.reservedFor,
                                )}
                              </p>
                              <p className="mt-1 text-xs text-sky-800">
                                Se vinculará a la sesión de mesa durante el
                                check-in.
                              </p>
                            </div>
                          ) : (
                            <p className="mt-3 text-sm font-semibold text-[var(--piedra)]">
                              Anticipado para las {formatBoliviaTime(order.reservation.reservedFor)}
                            </p>
                          ))}

                          {/* =================================
                                  FULFILLMENT
                              ================================= */}

                          {detail && hasFulfillmentData && fulfillment && (
                            <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                              {order.orderType === "PICKUP" &&
                                fulfillment.scheduledFor && (
                                  <div className="mb-3">
                                    <p className="text-xs font-semibold text-zinc-500">
                                      Retiro programado
                                    </p>

                                    <p className="mt-1 text-xl font-bold">
                                      {formatBoliviaTime(
                                        fulfillment.scheduledFor,
                                      )}
                                    </p>
                                  </div>
                                )}

                              {order.orderType === "DINE_IN" &&
                                fulfillment.tableCode && (
                                  <div className="mb-3">
                                    <p className="text-xs font-semibold text-zinc-500">
                                      Mesa
                                    </p>

                                    <p className="mt-1 text-xl font-bold">
                                      {fulfillment.tableCode}
                                    </p>
                                  </div>
                                )}

                              {(fulfillment.customerName ||
                                fulfillment.customerPhone) && (
                                <div className="space-y-1 text-sm">
                                  {fulfillment.customerName && (
                                    <p className="font-semibold">
                                      {fulfillment.customerName}
                                    </p>
                                  )}

                                  {fulfillment.customerPhone && (
                                    <p className="text-zinc-600">
                                      Tel. {fulfillment.customerPhone}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          <div className="my-4 border-t border-zinc-200" />

                          {/* =================================
                                  PRODUCTOS
                              ================================= */}

                          <div className="space-y-2">
                            {(detail ? order.items : order.items.slice(0, 3)).map((item, index) => (
                              <div
                                key={`${item.productId}-${index}`}
                                className="flex justify-between gap-3 text-sm"
                              >
                                <span>
                                  <strong>{item.quantity}</strong> {item.name}
                                </span>

                                <span className="text-zinc-500">
                                  {formatMoney(Number(item.lineTotal), order.currency)}
                                </span>
                              </div>
                            ))}
                          </div>
                          {!detail && order.items.length > 3 && (
                            <button type="button" className={s.moreItems} onClick={(event) => openOrder(order.id, event.currentTarget)}>
                              Y {order.items.length - 3} productos más
                            </button>
                          )}


                          {/* =================================
                                  NOTAS DEL CLIENTE
                              ================================= */}

                          {detail && fulfillment?.customerNotes && (
                            <div className="mt-4 rounded-xl border border-zinc-200 p-3">
                              <p className="text-xs font-semibold text-zinc-500">
                                Nota
                              </p>

                              <p className="mt-1 text-sm">
                                {fulfillment.customerNotes}
                              </p>
                            </div>
                          )}

                          {/* =================================
                                  ACCIÓN OPERATIVA
                              ================================= */}

                          {isReadyDelivery ? (
                            <div className="mt-5 space-y-3">
                              {operationalDriver && (
                                <p className="text-xs font-semibold text-zinc-600">
                                  Repartidor: {operationalDriver.name ?? operationalDriver.code}
                                  {operationalDriver.name && operationalDriver.code
                                    ? ` (${operationalDriver.code})`
                                    : ""}
                                </p>
                              )}

                              {operationalDelivery?.status === "ACCEPTED" ? (
                                <button
                                  type="button"
                                  disabled={handoffBusy}
                                  onClick={() =>
                                    void handoffDeliveryToDriver(order)
                                  }
                                  className="w-full rounded-xl bg-[var(--tinta)] px-4 py-3 text-sm font-bold text-white disabled:bg-zinc-400"
                                >
                                  {handoffBusy
                                    ? "Entregando al repartidor..."
                                    : "Entregar al repartidor"}
                                </button>
                              ) : operationalDelivery?.status === "ASSIGNED" ? (
                                <button
                                  type="button"
                                  disabled
                                  className="w-full rounded-xl bg-zinc-400 px-4 py-3 text-sm font-bold text-white"
                                >
                                  Esperando aceptación del repartidor
                                </button>
                              ) : operationalDelivery?.status ===
                                  "WAITING_ASSIGNMENT" ||
                                operationalDelivery?.status === "CREATED" ? (
                                <button
                                  type="button"
                                  disabled
                                  className="w-full rounded-xl bg-zinc-400 px-4 py-3 text-sm font-bold text-white"
                                >
                                  Buscando repartidor
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled
                                  className="w-full rounded-xl bg-zinc-400 px-4 py-3 text-sm font-bold text-white"
                                >
                                  Actualizando despacho...
                                </button>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={
                                !capabilities?.orderStatuses.includes(getNextStatus(order.status) ?? "") ||
                                busyOrderId === order.id ||
                                paymentLocked ||
                                preparationLocked
                              }
                              onClick={() => void advanceOrder(order)}
                              className="mt-5 w-full rounded-xl bg-[var(--tinta)] px-4 py-3 text-sm font-bold text-white disabled:bg-zinc-400"
                            >
                              {!capabilities?.orderStatuses.includes(getNextStatus(order.status) ?? "") ? "Acción no disponible para tu rol" : busyOrderId === order.id
                                ? "Actualizando..."
                                : paymentLocked
                                  ? "Esperando confirmación del pago"
                                  : preparationLocked
                                    ? `Preparación disponible desde ${formatBoliviaTime(
                                        new Date(
                                          new Date(
                                            order.reservation!.reservedFor,
                                          ).getTime() -
                                            60 * 60 * 1000,
                                        ).toISOString(),
                                      )}`
                                    : getActionLabel(order.status)}
                            </button>
                          )}
                        </article>
                      );
  }

  // =======================================================
  // 8. INTERFAZ KDS
  // =======================================================

  return (
    <main className={s.shell}>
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
            { tab: "ORDERS" as const, label: "Pedidos", icon: "orders", show: true, count: orders.length },
            { tab: "CASH" as const, label: "Caja", icon: "cash", show: capabilities?.permissions.includes("payments.read") ?? false },
            { tab: "TABLES" as const, label: "Mesas", icon: "tables", show: capabilities?.permissions.includes("tables.read") ?? false },
            { tab: "RESERVATIONS" as const, label: "Reservas", icon: "calendar", show: capabilities?.permissions.includes("reservations.read") ?? false },
            { tab: "COURIER" as const, label: "Envíos", icon: "truck", show: (capabilities?.permissions.includes("courier.read") ?? false) && (capabilities?.products?.includes("DELIVERY") ?? true) },
            { tab: "LIVE" as const, label: "En vivo", icon: "live", show: (capabilities?.permissions.includes("live.manage") ?? false) && (capabilities?.products?.includes("LIVE") ?? false) },
            { tab: "VIDEOS" as const, label: "Videos", icon: "video", show: (capabilities?.permissions.includes("videos.manage") ?? false) && (capabilities?.products?.includes("COMMERCE") ?? true) },
          ].filter((item) => item.show).map((item) => (
            <button
              key={item.tab}
              type="button"
              aria-label={item.count ? `${item.label}, ${item.count} activos` : item.label}
              aria-current={activeTab === item.tab ? "page" : undefined}
              onClick={() => setActiveTab(item.tab)}
              className={s.navItem}
            >
              <span className={s.navIcon}><NavIcon name={item.icon} />{item.label}</span>
              {item.count ? <span className={s.count} aria-hidden="true">{item.count}</span> : null}
            </button>
          ))}
        </nav>

        <nav className={s.navSecondary} aria-label="Otras páginas">
          {(operator.role === "ADMIN" || operator.role === "MANAGER" || operator.role === "CASHIER") && (
            <a href="/tracking" className={s.navItem}><span className={s.navIcon}><NavIcon name="map" />Seguimiento</span></a>
          )}
          {(operator.role === "ADMIN" || operator.role === "MANAGER") && (
            <a href="/admin" className={s.navItem}><span className={s.navIcon}><NavIcon name="settings" />Administración</span></a>
          )}
        </nav>

        {(operator.role === "ADMIN" || operator.role === "MANAGER") && (
          <div className={s.navFoot}>
            <button
              type="button"
              aria-current={activeTab === "LINKS" ? "page" : undefined}
              onClick={() => setActiveTab("LINKS")}
              className={s.navItem}
            >
              <span className={s.navIcon}><NavIcon name="qr" />Enlaces y QR</span>
            </button>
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

      <div className={s.content}>
      {capabilities?.subscription && <SubscriptionNotice notice={capabilities.subscription} />}

      {error && (
        <div className="pb-4">
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-700">
            {error}
          </div>
        </div>
      )}

      {cashReceipt && (
        <div className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-green-900">
            <div>
              <p className="font-bold">
                Cobro en efectivo registrado del pedido #{cashReceipt.orderNumber}
              </p>

              <p className="mt-1 text-sm tabular-nums">
                Total {formatMoney(cashReceipt.total, cashReceipt.currency)}, recibido{" "}
                {formatMoney(cashReceipt.received, cashReceipt.currency)}, cambio{" "}
                {formatMoney(cashReceipt.change, cashReceipt.currency)}
              </p>

              {cashReceipt.transactionId && (
                <p className="mt-1 text-xs text-green-700">
                  Transacción: {cashReceipt.transactionId}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setCashReceipt(null)}
              className="rounded-lg border border-green-300 bg-white min-h-11 px-3 py-2 text-sm font-bold"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      <div>
        {activeTab === "CASH" && capabilities?.permissions.includes("payments.read") ? (
          <>
            <div className={s.head}>
              <div>
                <h1 className={s.title}>Caja</h1>
                <p className={s.subtitle}>Cobra los pedidos del local y registra ventas en el mostrador.</p>
              </div>
            </div>
            {capabilities.permissions.includes('orders.create') && <OpsPosCheckout onComplete={async()=>{setCashSummaryRevision(value=>value+1);await loadOrders();}} />}
            <OpsCashWorkbench orders={orders} canCollect={canOperateCash} busy={cashBusy || busyOrderId !== null} onCollect={openCashPayment} />
            <OpsCashPanel key={cashSummaryRevision} canReconcile={capabilities.permissions.includes("payments.reconcile")} />
          </>
        ) : activeTab === "TABLES" && capabilities?.permissions.includes("tables.read") ? (
          <OpsTablesPanel
            tenantCode={tenantCode}
            branchCode={branchCode}
            orders={orders}
            onOrdersChanged={loadOrders}
          />
        ) : activeTab === "COURIER" && capabilities?.permissions.includes("courier.read") && (capabilities.products?.includes("DELIVERY") ?? true) ? (
          <OpsCourierPanel
            tenantCode={tenantCode}
            canManage={capabilities.permissions.includes("courier.manage")}
          />
        ) : activeTab === "LIVE" && capabilities?.permissions.includes("live.manage") && capabilities.products?.includes("LIVE") ? (
          <OpsLivePanel tenantCode={tenantCode} branchCode={branchCode} />
        ) : activeTab === "VIDEOS" && capabilities?.permissions.includes("videos.manage") ? (
          <OpsVideosPanel tenantCode={tenantCode} branchCode={branchCode} />
        ) : activeTab === "RESERVATIONS" && capabilities?.permissions.includes("reservations.read") ? (
          <OpsReservationsPanel
            tenantCode={tenantCode}
            branchCode={branchCode}
          />
        ) : activeTab === "LINKS" && (operator.role === "ADMIN" || operator.role === "MANAGER") ? (
          <CommercialLinksPanel key={`${tenantCode}:${branchCode}:${operator.sessionId}`} />
        ) : (
          <>
          <div className={s.head}>
            <div>
              <h1 className={s.title}>Pedidos de hoy</h1>
              <p className={s.subtitle}>Se actualiza solo cada 5 segundos.</p>
            </div>
            <div className={s.tools}>
              <div className={s.filters} role="group" aria-label="Tipo de pedido">
                {TYPE_FILTERS.map((f) => (
                  <button key={f.value} type="button" className={s.filter} aria-pressed={typeFilter === f.value} onClick={() => setTypeFilter(f.value)}>
                    {f.label}
                  </button>
                ))}
              </div>
              <div className={s.searchBox}>
              <NavIcon name="search" size={18} />
              <input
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
          {loading ? (
            <div className={s.empty}>Cargando pedidos...</div>
          ) : (
          <div className={s.board}>
            {STATUS_COLUMNS.map((column) => {
              const term = search.trim().toLowerCase();
              const columnOrders = orders.filter(
                (order) =>
                  order.status === column.status &&
                  (typeFilter === "ALL" || order.orderType === typeFilter || TYPE_FILTERS.some((f) => f.value === typeFilter && f.also === order.orderType)) &&
                  (!term ||
                    String(order.orderNumber).toLowerCase().includes(term.replace(/^#/, "")) ||
                    (order.fulfillment?.customerName ?? "").toLowerCase().includes(term)),
              );
              const open = expanded[column.status] ?? false;
              const visibleOrders = open ? columnOrders : columnOrders.slice(0, COLUMN_PREVIEW);
              const hidden = columnOrders.length - visibleOrders.length;

              return (
                <section key={column.status} className={s.column} aria-labelledby={`col-${column.status}`}>
                  <div className={s.columnHead}>
                    <h2 id={`col-${column.status}`} className={s.columnTitle}>{column.title}</h2>
                    <span className={s.columnCount}>{columnOrders.length}</span>
                  </div>
                  <p className={s.columnHint}>{column.hint}</p>

                  <div className="space-y-3">
                    {columnOrders.length === 0 && (
                      <div className={s.empty}>Sin pedidos</div>
                    )}

                    {visibleOrders.map((order) => {
                      return renderOrder(order, false);
                    })}
                  </div>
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
          )}
          </>
        )}
      </div>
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
            <div className={s.panelHead}>
              <p className={s.panelStatus}>
                {STATUS_COLUMNS.find((c) => c.status === selectedOrder.status)?.title ?? ""}
              </p>
              <button type="button" className={s.panelClose} onClick={closeOrder} aria-label="Cerrar el pedido" autoFocus>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
              </button>
            </div>
            {renderOrder(selectedOrder, true)}
          </section>
        </div>
      )}
      {cashOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeCashPayment();
            }
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="cash-payment-title"
            onSubmit={(event) => {
              event.preventDefault();
              void submitCashPayment();
            }}
            className="max-h-[calc(100vh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-zinc-500">
                  Caja presencial
                </p>

                <h2
                  id="cash-payment-title"
                  className="mt-1 text-2xl font-black"
                >
                  Cobrar pedido #{cashOrder.orderNumber}
                </h2>
              </div>

              <button
                type="button"
                disabled={cashBusy}
                onClick={closeCashPayment}
                className="rounded-lg border border-zinc-300 min-h-11 px-3 py-2 text-sm font-bold disabled:opacity-50"
                aria-label="Cerrar cobro"
              >
                Cerrar
              </button>
            </div>

            <OpsCashProducts order={cashOrder} />
            <div className="mt-5 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-zinc-600">Total del pedido</span>

                <strong className="text-xl tabular-nums">
                  {formatMoney(cashOrder.total, cashOrder.currency)}
                </strong>
              </div>

              {cashOrder.paymentStatus === "AWAITING_CONFIRMATION" && (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                  Este pedido tiene un QR pendiente. Al confirmar el efectivo,
                  ese QR quedará cancelado.
                </p>
              )}
            </div>

            <label className="mt-5 block">
              <span className="text-sm font-bold">Efectivo recibido</span>

              <input
                autoFocus
                disabled={cashBusy || cashReview}
                type="text"
                inputMode="decimal"
                value={cashReceivedAmount}
                onChange={(event) => {
                  setCashReview(false);
                  setCashReceivedAmount(event.target.value);
                  setCashError(null);
                }}
                placeholder={cashOrder.total.toFixed(2)}
                className="mt-2 w-full rounded-xl border border-zinc-300 px-4 py-3 text-xl font-bold outline-none focus:border-zinc-950"
              />
            </label>

            <div
              className={`mt-3 rounded-xl border px-4 py-3 ${
                calculatedCashChange === null
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-green-200 bg-green-50 text-green-900"
              }`}
            >
              {calculatedCashChange === null ? (
                <p className="text-sm font-bold">
                  El importe debe cubrir el total del pedido.
                </p>
              ) : (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-sm font-bold">Cambio a entregar</span>

                  <strong className="text-xl tabular-nums">
                    {formatMoney(calculatedCashChange, cashOrder.currency)}
                  </strong>
                </div>
              )}
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3">
                <span className="text-xs font-bold text-zinc-500">
                  Operador de caja
                </span>
                <p className="mt-1 font-black">{operator.displayName}</p>
                <p className="mt-1 text-xs text-zinc-500">
                  {operator.userCode}, {ROLE_LABELS[operator.role] ?? operator.role}
                </p>
              </div>

              <label className="block">
                <span className="text-sm font-bold">Referencia del terminal</span>

                <input
                  type="text"
                  value={terminalReference}
                    disabled={cashBusy || cashReview}
                  onChange={(event) => {
                    setTerminalReference(event.target.value);
                    setCashError(null);
                  }}
                  maxLength={80}
                  placeholder="CAJA-01"
                  className="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-3 outline-none focus:border-zinc-950"
                />
              </label>
            </div>

            {cashReview && <div role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-bold">Revisa antes de confirmar</p>
              <p>Recibido {formatMoney(parsedCashReceived, cashOrder.currency)}, cambio {formatMoney(calculatedCashChange ?? 0, cashOrder.currency)}</p>
              <p>Confirma únicamente después de recibir el dinero. Se cobra el pedido completo.</p>
              <button type="button" disabled={cashBusy} onClick={() => setCashReview(false)} className="mt-3 min-h-11 rounded-lg border px-3 py-2 font-bold">Corregir importe</button>
            </div>}
            {cashError && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
                {cashError}
              </div>
            )}

            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={cashBusy}
                onClick={closeCashPayment}
                className="rounded-xl border border-zinc-300 px-4 py-3 font-bold disabled:opacity-50"
              >
                Cancelar
              </button>

              <button
                type="submit"
                disabled={
                  cashBusy ||
                  calculatedCashChange === null ||
                  terminalReference.trim().length < 2
                }
                className="rounded-xl bg-[var(--tinta)] px-4 py-3 font-bold text-white disabled:bg-zinc-400"
              >
                {cashBusy ? "Registrando..." : cashReview ? "Confirmar efectivo" : "Revisar cobro"}
              </button>
            </div>
          </form>
        </div>
      )}
      </div>
    </main>
  );
}
