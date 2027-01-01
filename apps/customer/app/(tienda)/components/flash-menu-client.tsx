"use client";
import { useResetOnChange } from '../../../lib/use-reset-on-change';

import dynamic from 'next/dynamic';
import RemoteDraftCard from './remote-draft-card';
import { AssistantLauncher } from "./assistant-chat";
import { resumeCheckout } from '../../../lib/account-api';
import { clearCheckoutDraft } from '../../../lib/checkout-draft';
import { askConfirm } from '../../_shared/confirm-dialog';
import CustomerPageZoomGuard from '../../_shared/customer-page-zoom-guard';
import { useDeliveryQuote } from './use-delivery-quote';
import vaultStyles from "./orders-history.module.css";
import type { SauceSummary } from './sauce-selector';
import { useAutomaticDeliveryQuote } from '../../../lib/use-automatic-delivery-quote';
import { orderConfirmationCopy } from "../../../lib/checkout-presentation";
import { OrderCart } from "./order-cart";
import { cartSuggestions } from "./cart-suggestions";
import { Icon } from "./fp-icons";
import orderStyles from "./order-design.module.css";
import storeStyles from "./store-page.module.css";
import { formatMoney } from "../../../lib/money";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { pickupDateError } from "../../../lib/pickup-date-validation";

import {
  FlashApiError,
  getCart,
  getOrderDeliveryLocation,
  getOrderDeliveryPod,
  getOrderPayment,
  getOrderTracking,
  getPublicBranchServices,
  isPaymentInReview,
  type CreatedOrder,
  type FlashOrderType,
  type PublicDeliveryLocation,
  type PublicDeliveryPod,
  type TableReservation,
  rememberLiveOrigin,
} from "../../../lib/flash-api";

import TableReservationClient from "./table-reservation-client";
import { useOrderVault, type CustomerOrderVaultEntry } from "./use-order-vault";
import { useTableSelection } from "./use-table-selection";
import { useDeliveryAddress } from "./use-delivery-address";
import { useCustomerAccount } from "./use-customer-account";
import { useOrderPayment } from "./use-order-payment";
import { useOrderSubmission } from "./use-order-submission";
import { useCart } from "./use-cart";
import { CheckoutContext, type CheckoutValue } from "./checkout-context";
import CheckoutPanel from "./checkout-panel";
import TableSelectorDialog from "./table-selector-dialog";
import { OrdersVaultContext, type OrdersVaultValue } from "./orders-vault-context";
import OrdersVaultDialog from "./orders-vault-dialog";
import { OrderTrackingContext, type OrderTrackingValue } from "./order-tracking-context";
import OrderTrackingModal from "./order-tracking-modal";
import StoreHeader from "./store-header";
import { CatalogContext, type CatalogValue } from "./catalog-context";
import StoreCatalog from "./store-catalog";
import { StoreCardsBar } from "./store-cards";
import { FogonCover, FogonDishes, FogonStory } from "./store-fogon";
import { EscaparateCover, EscaparateNav, EscaparateShowcase, useStoreVideos, type Showcase } from "./store-escaparate";
import { ColeccionCatalog, ColeccionCover, ColeccionSections, ColeccionSheet, type Collection } from "./store-coleccion";
import { DesktopOrder, StoreContact, StoreCover, storeLayoutOf } from "./store-desktop";
import { brandStyle } from "../../../lib/brand-style";
import { getCustomerOrderStatusLabel } from "./customer-order-labels";
import type { Product, SizeGuide } from "./cart-model";

// Only shown in specific flows (delivery address map, QR payment): loaded on demand.
const DeliveryAddressMap = dynamic(() => import("./delivery-address-map"));

// =========================================================
// FLASH MENU - TIPOS LOCALES
// =========================================================

export interface Category {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  /** Its products are sold with white or chaufa rice. */
  requiresRice?: boolean;
  /** Two sauces included and the rest at a fixed price: only then it uses the sauce counter. */
  saucePromotion?: boolean;
  /** V2 clothing: size guide of the category, shown on its garments. */
  sizeGuide?: SizeGuide;
  products: Product[];
}

export interface Catalog {
  tenant: {
    code: string;
    name: string;
    logoUrl?: string | null;
    /** W1: how the store looks on a computer (VITRINA, MOSTRADOR, LIBRETA, TARJETAS, FOGON, COLECCION or ESCAPARATE). */
    storeLayout?: string | null;
    /** P3: published in Administración, Tienda. */
    brandColor?: string | null;
    coverUrl?: string | null;
    /** COMIDA (restaurant) or another kind of business. */
    businessCategory?: string | null;
    welcomeMessage?: string | null;
    visibleHours?: string | null;
    whatsapp?: string | null;
    instagram?: string | null;
    facebook?: string | null;
    promotion?: { text: string; endsAt: string } | null;
    /** Fogón (design/modelos): cover title, dishes shown first and the story of the business. */
    coverTitle?: string | null;
    houseDishes?: { productId: string; fireImageUrl: string | null }[];
    story?: { title: string | null; text: string | null; imageUrl: string | null } | null;
    /** Colección (design/modelos): only with that model. */
    collection?: Collection | null;
    /** Escaparate (design/modelos): only with that model. */
    showcase?: Showcase | null;
  };

  branch: {
    code: string;
    name: string;
    timezone: string;
  };

  categories: Category[];
}

interface FlashMenuClientProps {
  catalog: Catalog;
}

// =========================================================
// TRACKING VISUAL DEL PEDIDO
//
// Define las etapas normales que verá el cliente.
// CANCELLED se maneja como un estado especial.
// =========================================================

const CUSTOMER_ORDER_STEPS = [
  {
    status: "PENDING",
    label: "Pedido recibido",
  },
  {
    status: "CONFIRMED",
    label: "Pedido confirmado",
  },
  {
    status: "PREPARING",
    label: "En preparación",
  },
  {
    status: "READY",
    label: "Listo",
  },
  {
    status: "COMPLETED",
    label: "Entregado",
  },
] as const;

// =========================================================
// POSICIÓN ACTUAL DEL PEDIDO
//
// Convierte el estado actual en la posición correspondiente
// dentro de la línea de progreso.
// =========================================================

function getCustomerOrderStepIndex(status: string): number {
  return CUSTOMER_ORDER_STEPS.findIndex((step) => step.status === status);
}

export default function FlashMenuClient({ catalog }: FlashMenuClientProps) {
  // =========================================================
  // 1. ESTADO DEL CARRITO
  // =========================================================

  const [draftRestoring,setDraftRestoring]=useState(true);
  useEffect(() => { rememberLiveOrigin(); }, []);
  // Table reservations only where the API offers them (restaurants with the service on); hidden until known.
  const [reservationsOffered, setReservationsOffered] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    getPublicBranchServices(catalog.tenant.code, catalog.branch.code, controller.signal)
      .then((r) => setReservationsOffered(r.available.RESERVATIONS === true))
      .catch(() => undefined);
    return () => controller.abort();
  }, [catalog.tenant.code, catalog.branch.code]);
  // R5c: "Comprar" from the video feed opens the menu at that product (?producto=<id>).
  const catalogLoaded = Boolean(catalog);
  // These models open a product in its own sheet, from any place of the page.
  const sheetStore = catalog.tenant.storeLayout === "COLECCION" || catalog.tenant.storeLayout === "ESCAPARATE";
  const [openedProduct, setOpenedProduct] = useState<string | null>(null);
  useEffect(() => {
    if (!catalogLoaded) return;
    const id = new URLSearchParams(window.location.search).get("producto");
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    const t = window.setTimeout(() => {
      if (sheetStore) { setOpenedProduct(id); return; }
      const item = document.querySelector(`[data-product-id="${id}"]`);
      item?.scrollIntoView({ behavior: "smooth", block: "center" });
      // T4: with product cards the link opens the product itself.
      item?.querySelector<HTMLButtonElement>("button[data-open-product]")?.click();
    }, 300);
    return () => window.clearTimeout(t);
  }, [catalogLoaded, sheetStore]);

  const [cartOpen, setCartOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const openProductFromChat = useCallback((id: string) => {
    if (sheetStore) { setOpenedProduct(id); return; }
    setCategoryFilter(null); // the product may be outside the chosen category
    window.setTimeout(() => {
      const row = document.querySelector<HTMLElement>(`[data-product-id="${CSS.escape(id)}"]`);
      row?.scrollIntoView({ behavior: "smooth", block: "center" });
      row?.querySelector<HTMLButtonElement>('button[aria-label^="Elegir "], button[aria-label^="Agregar "]')?.click();
    }, 50);
  }, [sheetStore]);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [sauceRevealRequest, setSauceRevealRequest] = useState(0);

  // =========================================================
  // 2. ESTADO DEL CHECKOUT / PEDIDO
  // =========================================================

  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const [orderType, setOrderType] = useState<FlashOrderType | null>(null);

  const [orderBusy, setOrderBusy] = useState(false);

  const {
    cart,
    setCart,
    cartToken,
    setCartToken,
    cartReady,
    cartLoading,
    cartUncertain,
    pendingCartActions,
    cartBusy,
    cartError,
    setCartError,
    cartActions,
    serverSauces,
    storageKey,
    applyServerCart,
    refreshCartAfterError,
    addFailure,
    stockLimits,
    retryAdd,
    addProduct,
    decreaseProduct,
    removeProduct,
  } = useCart({
    catalog,
    draftRestoring,
    orderBusy,
    findCatalogProduct,
    getErrorMessage,
  });

  // =========================================================
  // 2.1 DATOS DE FULFILLMENT DEL CHECKOUT
  //
  // Los campos visibles cambian según la modalidad elegida.
  // =========================================================

  const [scheduledFor, setScheduledFor] = useState("");
  const [, refreshPickupClock] = useState(0);
  // Wake when the selection expires or the customer returns; no periodic polling.
  useEffect(() => {
    if (!checkoutOpen || orderType !== "PICKUP") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (timer !== undefined) clearTimeout(timer);
      refreshPickupClock(value => value + 1);
      const remaining = new Date(scheduledFor).getTime() - Date.now();
      if (Number.isFinite(remaining) && remaining > 0) {
        timer = setTimeout(refresh, Math.min(remaining, 2147483647));
      }
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [checkoutOpen, orderType, scheduledFor]);
  // eslint-disable-next-line react-hooks/purity -- existing behavior: compares with the current time (pickup minimum / QR expiry)
  const scheduledForError = pickupDateError(scheduledFor, Date.now());

  const [customerName, setCustomerName] = useState("");

  const [customerPhone, setCustomerPhone] = useState("");

  const {
    tableCode, setTableCode, tableContextToken, tableContext, reservationPreorder, setReservationPreorder,
    tableContextLoading, tableContextError, diningTables, setDiningTables, tablesLoading, tablesError, setTablesError,
    tableSelectorOpen, setTableSelectorOpen, loadDiningTables, openTableSelector, selectedDiningTable, diningTableZones,
  } = useTableSelection(catalog.tenant.code, catalog.branch.code, setOrderType, getErrorMessage);

  const {
    deliveryAddress, setDeliveryAddress, deliveryAddressSuggestions, setDeliveryAddressSuggestions,
    deliveryAddressSearching, setDeliveryAddressSearching, deliveryAddressResolving, setDeliveryAddressResolving,
    deliveryAddressError, setDeliveryAddressError, selectedDeliveryAddress, setSelectedDeliveryAddress,
    deliveryMapOpen, setDeliveryMapOpen, handleDeliveryAddressChange, selectDeliveryAddressSuggestion,
  } = useDeliveryAddress(catalog.tenant.code, catalog.branch.code, orderType, getErrorMessage);

  const [customerNotes, setCustomerNotes] = useState("");

  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  // Datos actuales del pedido seguido.
  const [completedOrder, setCompletedOrder] = useState<CreatedOrder | null>(
    null,
  );

  const {
    orderPayment, setOrderPayment, paymentChoice, setPaymentChoice, cashOnDeliveryAvailable, storeDelivery,
    paymentBusy, paymentError, setPaymentError, qrContact, setQrContact, prepareQrPayment, prepareCashPayment,
  } = useOrderPayment({
    tenantCode: catalog.tenant.code, branchCode: catalog.branch.code,
    checkoutOpen, orderType, completedOrder, setCompletedOrder, getErrorMessage,
  });

  const [deliveryLocation, setDeliveryLocation] =
    useState<PublicDeliveryLocation | null>(null);

  const [deliveryLocationError, setDeliveryLocationError] =
    useState<string | null>(null);

  const [deliveryPod, setDeliveryPod] =
    useState<PublicDeliveryPod | null>(null);

  const [deliveryPodError, setDeliveryPodError] =
    useState<string | null>(null);

  // Controla solamente si el modal está abierto o cerrado.
  // El polling NO debe modificar este estado.
  const [orderModalOpen, setOrderModalOpen] = useState(false);

  // Token del pedido que el navegador está siguiendo.
  const [activeTrackingToken, setActiveTrackingToken] = useState<string | null>(
    null,
  );

  const [
    additionalOrderSourceTrackingToken,
    setAdditionalOrderSourceTrackingToken,
  ] = useState<string | null>(null);

  const [
    additionalDeliverySourceFulfillment,
    setAdditionalDeliverySourceFulfillment,
  ] = useState<{
    customerName: string;
    customerPhone: string;
    deliveryAddress: string;
  } | null>(null);

  // Pedido restaurado al entrar o recargar: la primera respuesta de pago decide, una sola vez, si se abre el modal.
  const restoredTokenRef = useRef<string | null>(null);

  const {
    orderVault, orderVaultOpen, setOrderVaultOpen, orderVaultBusy, setOrderVaultBusy,
    orderVaultError, setOrderVaultError, orderVaultStorageKey,
    readOrderVault, writeOrderVault, upsertOrderVaultOrder, removeOrderVaultEntry, refreshOrderVault,
  } = useOrderVault(catalog.tenant.code, catalog.branch.code);

  const {
    customerRecoveryPhone, setCustomerRecoveryPhone, customerRecoveryPin, setCustomerRecoveryPin,
    customerRecoverySelectedTrackingToken, setCustomerRecoverySelectedTrackingToken, customerRecoveryBusy,
    customerRecoveryError, setCustomerRecoveryError, customerRecoveryMessage, setCustomerRecoveryMessage,
    customerRecoveryAuthenticated, setCustomerRecoveryAuthenticated, checkoutProfile, setCheckoutProfile,
    registrationPin, setRegistrationPin, contactMode, setContactMode, editingContact, setEditingContact,
    registrationBusy, registrationLoading, registrationError, setRegistrationError, isRegistrationLocked,
    markContactEdited, sameProfilePhone, guestCheckout, accountsOn, registrationReady, registrationEnabled, registrationSaved,
    registrationMessage, saveCheckoutRegistration, syncCustomerRecoveryOrders, handleEnrollCustomerRecovery,
    handleLoginCustomerRecovery, handleLogoutCustomerRecovery,
  } = useCustomerAccount({
    tenantCode: catalog.tenant.code, branchCode: catalog.branch.code,
    customerName, setCustomerName, customerPhone, setCustomerPhone,
    checkoutOpen, orderType, draftRestoring, orderBusy,
    orderVault, orderVaultOpen, readOrderVault, writeOrderVault, getErrorMessage,
  });

  const [orderAccessMessage, setOrderAccessMessage] = useState<string | null>(
    null,
  );

  // =========================================================
  // 3. CLAVES DE LOCALSTORAGE
  // =========================================================

  const {
    setDeliveryPreview,
    deliveryQuoteBusy,
    quoteEpoch,
    deliveryPreviewKey,
    currentDeliveryQuote,
    requestDeliveryQuote,
  } = useDeliveryQuote({
    tenantCode: catalog.tenant.code,
    branchCode: catalog.branch.code,
    cartToken,
    orderType,
    cart,
    customerName,
    customerPhone,
    deliveryAddress,
    selectedDeliveryAddress,
    additionalOrderSourceTrackingToken,
    additionalDeliverySourceFulfillment,
    setCheckoutError,
    getErrorMessage,
  });



  const orderStorageKey = `flashcommerce.orderTracking:${catalog.tenant.code}:${catalog.branch.code}`;

  const additionalOrderStorageKey =
    `flashcommerce.additionalOrderSource:${catalog.tenant.code}:${catalog.branch.code}`;

  // =========================================================
  // 4. HELPERS
  // =========================================================

  function findCatalogProduct(productId: string): Product | undefined {
    for (const category of catalog.categories) {
      const product = category.products.find((item) => item.id === productId);

      if (product) {
        return product;
      }
    }

    return undefined;
  }

  async function openOrderVaultEntry(entry: CustomerOrderVaultEntry) {
    setOrderVaultBusy(true);
    setOrderVaultError(null);
    setOrderAccessMessage(null);

    try {
      const order = await getOrderTracking(entry.trackingToken);

      if (
        order.tenant.code !== catalog.tenant.code ||
        order.branch.code !== catalog.branch.code
      ) {
        throw new Error("El pedido pertenece a otra sucursal.");
      }

      upsertOrderVaultOrder(order);

      window.localStorage.setItem(orderStorageKey, order.trackingToken);

      setActiveTrackingToken(order.trackingToken);
      setCompletedOrder(order);
      setOrderPayment(null);
      setPaymentError(null);
      setDeliveryLocation(null);
      setDeliveryLocationError(null);
      setDeliveryPod(null);
      setDeliveryPodError(null);
      setOrderVaultOpen(false);
      setOrderModalOpen(true);
    } catch (error) {
      setOrderVaultError(
        `No se pudo abrir el pedido: ${getErrorMessage(error)}`,
      );
    } finally {
      setOrderVaultBusy(false);
    }
  }

  async function shareOrderAccess(order: CreatedOrder) {
    const accessBase =
      `${window.location.origin}${window.location.pathname}${window.location.search}`;
    const accessUrl =
      `${accessBase}#order=${encodeURIComponent(order.trackingToken)}`;

    setOrderAccessMessage(null);

    try {
      if (typeof navigator.share === "function") {
        await navigator.share({
          title: `Pedido #${order.orderNumber}`,
          text: `Acceso al seguimiento del pedido #${order.orderNumber}`,
          url: accessUrl,
        });

        setOrderAccessMessage("Acceso compartido.");
        return;
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(accessUrl);
        setOrderAccessMessage("Enlace de acceso copiado.");
        return;
      }

      setOrderAccessMessage(`Copia este enlace para recuperar el pedido: ${accessUrl}`);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }

      setOrderAccessMessage(
        `No se pudo compartir el acceso: ${getErrorMessage(error)}`,
      );
    }
  }

  function getErrorMessage(error: unknown) {
    if (error instanceof Error) {
      return error.message;
    }

    return "Ocurrió un error inesperado";
  }

  function getCustomerDeliveryStatusLabel(
    status: string,
  ): string {
    switch (status) {
      case "CREATED":
        return "Delivery creado";

      case "WAITING_ASSIGNMENT":
        return "Esperando repartidor";

      case "ASSIGNED":
        return "Repartidor asignado";

      case "ACCEPTED":
        return "Repartidor confirmado";

      case "PICKED_UP":
        return "Pedido recogido";

      case "EN_ROUTE":
        return "Repartidor en camino";

      case "ARRIVED":
        return "Repartidor en destino";

      case "DELIVERED":
        return "Pedido entregado";

      case "FAILED":
        return "Entrega con incidencia";

      case "CANCELLED":
        return "Delivery cancelado";

      default:
        return status;
    }
  }

  // =========================================================
  // 4.1 FORMATO DE FECHA/HORA PARA EL CLIENTE
  // =========================================================

  function formatOrderDateTime(value: string): string {
    return new Date(value).toLocaleString("es-BO", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: catalog.branch.timezone,
    });
  }

  // =========================================================
  // 4.2 FECHA/HORA MÍNIMA PARA PICKUP
  //
  // V0.2 usa la zona horaria local del navegador para el
  // control datetime-local. Para el piloto en Bolivia coincide
  // con America/La_Paz. Más adelante centralizaremos esta
  // conversión para sucursales en diferentes zonas horarias.
  // =========================================================

  function getMinimumPickupDateTime() {
    // eslint-disable-next-line react-hooks/purity -- existing behavior: compares with the current time (pickup minimum / QR expiry)
    const minimumDate = new Date(Date.now() + 15 * 60 * 1000);

    const timezoneOffset = minimumDate.getTimezoneOffset();

    const localDate = new Date(
      minimumDate.getTime() - timezoneOffset * 60 * 1000,
    );

    return localDate.toISOString().slice(0, 16);
  }

  // =========================================================
  // 4.3 LIMPIAR FORMULARIO DE FULFILLMENT
  // =========================================================

  function resetFulfillmentForm() {
    setScheduledFor("");
    setCustomerName(checkoutProfile?.fullName ?? "");
    setCustomerPhone(checkoutProfile?.phone ?? "");
    setTableCode(tableContext?.table.code ?? "");
    setDeliveryAddress("");
    setDeliveryAddressSuggestions([]);
    setDeliveryAddressSearching(false);
    setDeliveryAddressResolving(false);
    setDeliveryAddressError(null);
    setSelectedDeliveryAddress(null);
    setCustomerNotes("");
    setCheckoutError(null);

    setTableSelectorOpen(false);
    setTablesError(null);
  }

  function startReservationPreorder(reservation: TableReservation) {
    setReservationPreorder(reservation);
    setOrderType("DINE_IN");
    setTableCode(reservation.table.code);
    setScheduledFor(reservation.reservedFor);
    setCustomerName(reservation.customerName);
    setCustomerPhone(reservation.customerPhone);
    setCheckoutError(null);
    setCartError(null);
  }

  // =========================================================
  // 5. RESTAURAR CARRITO AL ENTRAR / F5
  // =========================================================


  // =========================================================
  // 6. RESTAURAR TOKEN DEL PEDIDO AL ENTRAR / F5
  //
  // IMPORTANTE:
  // Este efecto sólo decide QUÉ pedido seguir. El modal se abre solo
  // únicamente si ese pedido tiene un QR sin pagar (sección 7).
  // =========================================================

  useEffect(() => {
    const trackingToken = window.localStorage.getItem(orderStorageKey);

    if (
      !trackingToken ||
      trackingToken === "undefined" ||
      trackingToken === "null"
    ) {
      window.localStorage.removeItem(orderStorageKey);

      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrates the active order from localStorage after mount (browser-only; SSR-safe)
      setActiveTrackingToken(null);
      setCompletedOrder(null);
      setOrderPayment(null);
      setPaymentError(null);
      setOrderModalOpen(false);
      restoredTokenRef.current = null;

      return;
    }

    setActiveTrackingToken(trackingToken);
    setOrderPayment(null);
    setPaymentError(null);
    restoredTokenRef.current = trackingToken;
  }, [orderStorageKey, setOrderPayment, setPaymentError]);

  useEffect(() => {
    const storedAdditionalSource =
      window.localStorage.getItem(additionalOrderStorageKey);

    if (
      !storedAdditionalSource ||
      storedAdditionalSource === "undefined" ||
      storedAdditionalSource === "null"
    ) {
      window.localStorage.removeItem(additionalOrderStorageKey);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrates the additional-order source from localStorage (browser-only; SSR-safe)
      setAdditionalOrderSourceTrackingToken(null);
      return;
    }

    setAdditionalOrderSourceTrackingToken(storedAdditionalSource);
  }, [additionalOrderStorageKey]);

  useEffect(() => {
    const match =
      /^#order=([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.exec(
        window.location.hash,
      );

    if (!match) {
      return;
    }

    const trackingToken = match[1];
    let cancelled = false;

    setOrderVaultBusy(true);
    setOrderVaultError(null);

    void getOrderTracking(trackingToken)
      .then((order) => {
        if (cancelled) {
          return;
        }

        if (
          order.tenant.code !== catalog.tenant.code ||
          order.branch.code !== catalog.branch.code
        ) {
          throw new Error("El pedido pertenece a otra sucursal.");
        }

        upsertOrderVaultOrder(order);

        window.localStorage.setItem(orderStorageKey, order.trackingToken);

        setActiveTrackingToken(order.trackingToken);
        setCompletedOrder(order);
        setOrderPayment(null);
        setPaymentError(null);
        setDeliveryLocation(null);
        setDeliveryLocationError(null);
        setDeliveryPod(null);
        setDeliveryPodError(null);
        setOrderModalOpen(true);

        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search,
        );
      })
      .catch((error) => {
        if (!cancelled) {
          setOrderVaultError(
            `No se pudo recuperar el pedido guardado: ${getErrorMessage(error)}`,
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setOrderVaultBusy(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    catalog.tenant.code,
    catalog.branch.code,
    orderStorageKey,
    orderVaultStorageKey,
  ]);

  // =========================================================
  // 7. POLLING DEL PEDIDO ACTIVO CADA 5 SEGUNDOS
  //
  // IMPORTANTE:
  // Copiamos activeTrackingToken a una constante local.
  // Después de validar que no sea null, TypeScript sabe
  // que trackingToken es definitivamente string.
  // =========================================================

  useEffect(() => {
    if (!activeTrackingToken) {
      return;
    }

    // =========================================================
    // TOKEN VALIDADO
    //
    // Después de comprobar que activeTrackingToken no es null,
    // creamos una constante cuyo tipo es explícitamente string.
    // Esto evita que TypeScript vuelva a tratarlo como string|null
    // dentro de refreshOrder().
    // =========================================================

    const trackingToken: string = activeTrackingToken;

    let stopped = false;
    let timerId: number | undefined;

    async function refreshOrder() {
      try {
        const [orderResult, paymentResult] = await Promise.allSettled([
          getOrderTracking(trackingToken),
          getOrderPayment(trackingToken),
        ]);

        if (stopped) {
          return;
        }

        if (orderResult.status === "rejected") {
          throw orderResult.reason;
        }

        let order = orderResult.value;

        if (paymentResult.status === "fulfilled") {
          order = {
            ...order,
            status: paymentResult.value.order.status,
            paymentStatus: paymentResult.value.order.paymentStatus,
            orderOrigin: paymentResult.value.order.orderOrigin,
          };

          setOrderPayment(paymentResult.value.payment);
          setPaymentError(null);

          if (restoredTokenRef.current === trackingToken) {
            restoredTokenRef.current = null;
            const { payment } = paymentResult.value;
            const qrWaiting = order.status === "PENDING" &&
              payment?.status === "AWAITING_CONFIRMATION" && Boolean(payment.qrPayload) &&
              (!payment.expiresAt || new Date(payment.expiresAt).getTime() > Date.now());
            if (qrWaiting) setOrderModalOpen(true);
          }
        } else {
          setPaymentError(getErrorMessage(paymentResult.reason));
        }

        // Actualizamos los datos del pedido,
        // pero NO volvemos a abrir el modal en cada consulta.
        // Solo la respuesta de crear el pedido dice si ya existía: el aviso no se pierde al consultar.
        setCompletedOrder((current) => current?.trackingToken === order.trackingToken && current.replayed ? { ...order, replayed: current.replayed } : order);
        upsertOrderVaultOrder(order);

        // Si el pedido terminó, detenemos el polling.
        if (order.status === "COMPLETED" || order.status === "CANCELLED") {
          return;
        }

        timerId = window.setTimeout(refreshOrder, 5000);
      } catch (error) {
        if (stopped) {
          return;
        }

        const message = getErrorMessage(error);

        if (error instanceof FlashApiError && error.detail === "Order not found") {
          window.localStorage.removeItem(orderStorageKey);

          setActiveTrackingToken(null);
          setCompletedOrder(null);
          setOrderPayment(null);
          setPaymentError(null);
          setOrderModalOpen(false);

          return;
        }

        setCartError(`No se pudo actualizar el pedido: ${message}`);

        // Reintento después de un error temporal.
        timerId = window.setTimeout(refreshOrder, 5000);
      }
    }

    void refreshOrder();

    return () => {
      stopped = true;

      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    };
  }, [activeTrackingToken, orderStorageKey]);

  // =========================================================
  // 7.1 POLLING DE UBICACION DEL REPARTIDOR CADA 10 SEGUNDOS
  //
  // Es independiente del polling del pedido y del pago.
  // Un fallo de ubicacion no detiene el seguimiento principal.
  // =========================================================

  useResetOnChange([activeTrackingToken, completedOrder?.orderType], () => {
    if (!activeTrackingToken || completedOrder?.orderType !== "DELIVERY") {
      setDeliveryLocation(null);
      setDeliveryLocationError(null);
      setDeliveryPod(null);
      setDeliveryPodError(null);
    }
  });
  useEffect(() => {
    if (
      !activeTrackingToken ||
      completedOrder?.orderType !== "DELIVERY"
    ) {
      return;
    }

    const trackingToken: string =
      activeTrackingToken;

    let stopped = false;
    let locationTimerId:
      | number
      | undefined;

    async function refreshDeliveryLocation() {
      try {
        const result =
          await getOrderDeliveryLocation(
            trackingToken,
          );

        if (stopped) {
          return;
        }

        setDeliveryLocation(result);
        setDeliveryLocationError(null);

        if (
          result.delivery.status ===
          "ARRIVED"
        ) {
          try {
            const podResult =
              await getOrderDeliveryPod(
                trackingToken,
              );

            if (stopped) {
              return;
            }

            setDeliveryPod(
              podResult,
            );

            setDeliveryPodError(null);
          } catch (error) {
            if (stopped) {
              return;
            }

            setDeliveryPod(null);

            setDeliveryPodError(
              getErrorMessage(error),
            );
          }
        } else {
          setDeliveryPod(null);
          setDeliveryPodError(null);
        }
      } catch (error) {
        if (stopped) {
          return;
        }

        setDeliveryLocationError(
          getErrorMessage(error),
        );
      }

      if (!stopped) {
        locationTimerId =
          window.setTimeout(
            refreshDeliveryLocation,
            10000,
          );
      }
    }

    void refreshDeliveryLocation();

    return () => {
      stopped = true;

      if (
        locationTimerId !== undefined
      ) {
        window.clearTimeout(
          locationTimerId,
        );
      }
    };
  }, [
    activeTrackingToken,
    completedOrder?.orderType,
  ]);

  // =========================================================
  // 8. OPERACIONES DEL CARRITO
  // =========================================================

  // =========================================================
  // 9. CREAR PEDIDO
  //
  // Construye el fulfillment según la modalidad elegida.
  // Sólo enviamos al backend los campos que corresponden.
  // =========================================================

  async function beginAdditionalOrder() {
    if (
      !completedOrder ||
      (
        completedOrder.orderType !== "DINE_IN" &&
        completedOrder.orderType !== "DELIVERY"
      )
    ) {
      return;
    }

    if (
      completedOrder.orderType === "DINE_IN" &&
      !tableContext
    ) {
      return;
    }

    const sourcePaid =
      completedOrder.paymentStatus === "PAID" ||
      orderPayment?.status === "PAID";

    if (!sourcePaid) {
      setPaymentError(
        "El pedido debe tener el pago verificado antes de crear un pedido adicional.",
      );

      return;
    }

    const isDelivery =
      completedOrder.orderType === "DELIVERY";

    const sourceTableCode =
      completedOrder.fulfillment.tableCode ??
      tableContext?.table.code ??
      "";

    const sourceDeliveryAddress =
      completedOrder.fulfillment.deliveryAddress ??
      "";

    const accepted = await askConfirm({
      title: "¿Hacer un pedido adicional?",
      ok: "Hacer pedido",
      cancel: "Volver",
      body: isDelivery
        ? "Este será un nuevo pedido y tendrá su propio pago.\n\n" +
            (storeDelivery
              ? "La tienda lo envía con su propio delivery, en una entrega separada y con su propio costo de envío.\n\n" +
                "La dirección actual se reutilizará por defecto; puedes cambiarla."
              : storeDelivery === null
                ? "Puede salir en una entrega separada, con su propio costo de envío. Lo verás antes de confirmar."
              : "Tu nuevo pedido intentará enviarse junto con tu pedido anterior mientras la entrega todavía no haya iniciado.\n\n" +
                "Todos los productos de una entrega conjunta esperarán a estar listos antes de enviar al repartidor.\n\n" +
                "La dirección actual se reutilizará por defecto. Si la cambias y seleccionas una nueva ubicación, el nuevo pedido se enviará en una entrega separada.")
        : "Este será un nuevo pedido y tendrá su propio pago.\n\n" +
            "Los productos adicionales pueden estar listos en un momento diferente al pedido anterior.\n\n" +
            `Se mantendrán asociados a tu consumo en la Mesa ${sourceTableCode}.`,
    });

    if (!accepted) {
      return;
    }

    upsertOrderVaultOrder(completedOrder);

    window.localStorage.setItem(
      additionalOrderStorageKey,
      completedOrder.trackingToken,
    );

    window.localStorage.removeItem(orderStorageKey);
    window.localStorage.removeItem(storageKey);

    setAdditionalOrderSourceTrackingToken(
      completedOrder.trackingToken,
    );

    setActiveTrackingToken(null);
    setCompletedOrder(null);
    setOrderPayment(null);
    setPaymentError(null);
    setDeliveryLocation(null);
    setDeliveryLocationError(null);
    setDeliveryPod(null);
    setDeliveryPodError(null);

    setCart({});
    setCartToken(null);

    resetFulfillmentForm();
    setReservationPreorder(null);

    if (isDelivery) {
      const sourceCustomerName =
        completedOrder.fulfillment.customerName ??
        "";

      const sourceCustomerPhone =
        completedOrder.fulfillment.customerPhone ??
        "";

      setAdditionalDeliverySourceFulfillment({
        customerName: sourceCustomerName,
        customerPhone: sourceCustomerPhone,
        deliveryAddress: sourceDeliveryAddress,
      });

      setOrderType("DELIVERY");
      setCustomerName(sourceCustomerName);
      setCustomerPhone(sourceCustomerPhone);
      setDeliveryAddress(sourceDeliveryAddress);
      setSelectedDeliveryAddress(null);
    }
    else {
      setAdditionalDeliverySourceFulfillment(null);
      setOrderType("DINE_IN");
      setTableCode(sourceTableCode);
    }

    setCheckoutOpen(false);
    setOrderModalOpen(false);
  }

  // =========================================================
  // 10. TOTALES DEL CARRITO
  // =========================================================

  // =========================================================
  // 10. FINALIZAR SEGUIMIENTO DEL PEDIDO
  //
  // Se utiliza cuando el pedido llegó a un estado terminal:
  //
  // COMPLETED
  // CANCELLED
  //
  // El pedido NO se elimina de PostgreSQL.
  // Solamente dejamos de seguirlo en este navegador.
  // =========================================================

  function finalizeOrderTracking() {
    if (completedOrder) {
      upsertOrderVaultOrder(completedOrder);
    }

    // Eliminamos solamente el puntero de seguimiento activo.
    // El pedido permanece dentro de Mis pedidos.
    window.localStorage.removeItem(orderStorageKey);

    // Al quedar null, el useEffect del polling
    // se desmonta y deja de consultar el pedido.
    setActiveTrackingToken(null);

    // Quitamos los datos del pedido de la UI.
    setCompletedOrder(null);
    setOrderPayment(null);
    setPaymentError(null);
    setDeliveryLocation(null);
    setDeliveryLocationError(null);
    setDeliveryPod(null);
    setDeliveryPodError(null);

    // Cerramos el modal.
    setOrderModalOpen(false);
  }

  // Deferred: typing stays responsive while the (possibly large) catalog is filtered.
  const deferredSearch = useDeferredValue(catalogSearch);
  const normalizedSearch = deferredSearch.trim().toLocaleLowerCase("es");
  const visibleCategories = useMemo(() => catalog.categories.map((category) => ({
    ...category,
    products: category.products.filter((product) => !product.presentationParentId && !product.garnishParentId && (
      `${product.name} ${product.description ?? ""}`.toLocaleLowerCase("es").includes(normalizedSearch) || category.products.some(child => child.presentationParentId === product.id && `${child.name} ${child.presentationLabel ?? ""}`.toLocaleLowerCase("es").includes(normalizedSearch)))),
  })).filter((category) => category.products.length > 0), [catalog.categories, normalizedSearch]);
  const cartItems = Object.values(cart);

  const totalItems = cartItems.reduce(
    (total, item) => total + item.quantity,
    0,
  );

  const totalAmount = cartItems.reduce(
    (total, item) => total + (item.lineTotal ?? item.product.price * item.quantity),
    0,
  );

  const sauceProducts = visibleCategories.filter(category => category.saucePromotion).flatMap(category => category.products);
  const sauceSummary: SauceSummary = cartItems.length && serverSauces ? serverSauces : {
    selected: 0, includedLimit: catalog.tenant.code === 'POLLO001' && catalog.branch.code === 'SUC001' ? 2 : 0, included: 0, extra: 0, extraTotal: 0, missing: 0, discountTotal: 0,
  };

  const { submitOrder } = useOrderSubmission({
    catalog,
    draftRestoring,
    isRegistrationLocked,
    guestCheckout, registrationSaved,
    sauceSummary,
    setCheckoutError,
    selectedDeliveryAddress,
    setDeliveryMapOpen,
    currentDeliveryQuote,
    cartToken,
    orderType,
    cartBusy,
    orderBusy,
    setOrderBusy,
    deliveryAddressResolving,
    tableCode,
    setTableCode,
    reservationPreorder,
    setReservationPreorder,
    customerNotes,
    tableContextToken,
    tableContext,
    setDiningTables,
    getErrorMessage,
    customerName,
    customerPhone,
    scheduledFor,
    deliveryAddress,
    additionalDeliverySourceFulfillment,
    additionalOrderSourceTrackingToken,
    setDeliveryAddressResolving,
    setDeliveryAddressError,
    setDeliveryAddress,
    setSelectedDeliveryAddress,
    setDeliveryAddressSuggestions,
    requestDeliveryQuote,
    setRegistrationError,
    setOrderPayment,
    setPaymentError,
    orderStorageKey,
    setActiveTrackingToken,
    paymentChoice,
    cashOnDeliveryAvailable,
    prepareCashPayment,
    prepareQrPayment,
    storageKey,
    additionalOrderStorageKey,
    setAdditionalOrderSourceTrackingToken,
    setAdditionalDeliverySourceFulfillment,
    setCompletedOrder,
    upsertOrderVaultOrder,
    setOrderModalOpen,
    setCheckoutOpen,
    setOrderType,
    resetFulfillmentForm,
    setCart,
    setCartToken,
    setDeliveryPreview,
    setCheckoutProfile,
  });


  // =========================================================
  // 10.1 VALIDACIÓN RÁPIDA DEL CHECKOUT
  //
  // Esta validación controla el botón Confirmar pedido.
  // submitOrder() vuelve a validar antes de enviar al backend.
  // =========================================================

  const checkoutFulfillmentValid =
    orderType === "DINE_IN"
      ? !tableContextLoading
      : orderType === "TAKEAWAY"
        ? Boolean(customerName.trim() && /^[0-9]{7,15}$/.test(customerPhone.replace(/\D/g, "")))
        : orderType === "PICKUP"
          ? Boolean(!scheduledForError && customerName.trim() && customerPhone.trim())
          : orderType === "DELIVERY"
            ? Boolean(
                customerName.trim() &&
                customerPhone.trim() &&
                deliveryAddress.trim(),
              )
            : false;

  useAutomaticDeliveryQuote({
    inputKey: deliveryPreviewKey + ':' + quoteEpoch,
    open: checkoutOpen,
    enabled: orderType === 'DELIVERY' && registrationSaved && checkoutFulfillmentValid && /^[0-9]{7,15}$/.test(customerPhone.replace(/\D/g, '')) && cartReady && !draftRestoring && !cartBusy && !orderBusy && !deliveryQuoteBusy && !deliveryAddressResolving && !deliveryMapOpen && !selectedDeliveryAddress?.requiresMapConfirmation && cartItems.length > 0 && sauceSummary.missing === 0 && !currentDeliveryQuote,
    calculate: () => submitOrder('quote'),
  });

  const confirmationCopy = completedOrder
    ? orderConfirmationCopy(completedOrder.status, completedOrder.paymentStatus)
    : null;

  const paymentExpirationTime = orderPayment?.expiresAt
    ? new Date(orderPayment.expiresAt).getTime()
    : null;

  const paymentExpired =
    // eslint-disable-next-line react-hooks/purity -- existing behavior: compares with the current time (pickup minimum / QR expiry)
    paymentExpirationTime !== null && paymentExpirationTime <= Date.now();

  // eslint-disable-next-line react-hooks/purity -- same as above: compares with the current time
  const paymentInReview = isPaymentInReview(orderPayment, Date.now());

  const paymentPaid = Boolean(
    completedOrder?.paymentStatus === "PAID" || orderPayment?.status === "PAID",
  );

  const activeQrAvailable = Boolean(
    orderPayment?.status === "AWAITING_CONFIRMATION" &&
    orderPayment.qrPayload &&
    !paymentExpired,
  );

  const retryablePayment = !paymentInReview && Boolean(
    !orderPayment ||
    orderPayment.status === "CREATED" ||
    orderPayment.status === "FAILED" ||
    orderPayment.status === "EXPIRED" ||
    orderPayment.status === "CANCELLED" ||
    paymentExpired,
  );

  const canGenerateQr = Boolean(
    completedOrder &&
    completedOrder.status !== "COMPLETED" &&
    completedOrder.status !== "CANCELLED" &&
    completedOrder.paymentStatus !== "NOT_REQUIRED" &&
    !paymentPaid &&
    !paymentBusy &&
    retryablePayment,
  );

  function showSauces() {
    setCatalogSearch('');
    setCartOpen(false);
    setCheckoutOpen(false);
    setSauceRevealRequest(value => value + 1);
    requestAnimationFrame(() => {
      const section = document.getElementById('menu-sauces');
      section?.scrollIntoView({ block: 'center', behavior: 'auto' });
      section?.focus({ preventScroll: true });
    });
  }

  // =========================================================
  // 11. UI
  // =========================================================

  // Everything the checkout panel reads, handed over through CheckoutContext.
  const checkoutValue: CheckoutValue = {
    cartBusy,
    cartItems,
    cartReady,
    cashOnDeliveryAvailable,
    storeDelivery,
    catalog,
    checkoutError,
    checkoutFulfillmentValid,
    checkoutProfile,
    contactMode,
    currentDeliveryQuote,
    customerName,
    customerNotes,
    customerPhone,
    deliveryAddress,
    deliveryAddressError,
    deliveryAddressResolving,
    deliveryAddressSearching,
    deliveryAddressSuggestions,
    deliveryQuoteBusy,
    draftRestoring,
    editingContact,
    formatOrderDateTime,
    getMinimumPickupDateTime,
    handleDeliveryAddressChange,
    loadDiningTables,
    markContactEdited,
    openTableSelector,
    orderBusy,
    orderType,
    paymentChoice,
    registrationBusy,
    registrationEnabled,
    registrationError,
    registrationLoading,
    registrationMessage,
    registrationPin,
    registrationReady,
    registrationSaved,
    reservationPreorder,
    sameProfilePhone,
    guestCheckout,
    sauceSummary,
    saveCheckoutRegistration,
    scheduledFor,
    scheduledForError,
    selectDeliveryAddressSuggestion,
    selectedDeliveryAddress,
    selectedDiningTable,
    setCartOpen,
    setCheckoutError,
    setCheckoutOpen,
    setCheckoutProfile,
    setContactMode,
    setCustomerName,
    setCustomerNotes,
    setCustomerPhone,
    setDeliveryAddressSuggestions,
    setDeliveryMapOpen,
    setEditingContact,
    setOrderType,
    setPaymentChoice,
    setRegistrationError,
    setRegistrationPin,
    setScheduledFor,
    showSauces,
    submitOrder,
    tableContext,
    diningTables,
    diningTableZones,
    tableCode,
    setTableCode,
    setTableSelectorOpen,
    tablesError,
    tablesLoading,
    totalAmount,
  };

  const openOrderVault = () => { setOrderVaultOpen(true); void refreshOrderVault().then(() => syncCustomerRecoveryOrders(true)); };

  // Everything the Mis pedidos dialog reads, handed over through OrdersVaultContext.
  const ordersVaultValue: OrdersVaultValue = {
    catalog,
    checkoutProfile,
    accountsOn,
    syncCustomerRecoveryOrders,
    customerRecoveryAuthenticated,
    customerRecoveryBusy,
    customerRecoveryError,
    customerRecoveryMessage,
    customerRecoveryPhone,
    customerRecoveryPin,
    customerRecoverySelectedTrackingToken,
    handleEnrollCustomerRecovery,
    handleLoginCustomerRecovery,
    handleLogoutCustomerRecovery,
    openOrderVaultEntry,
    orderVault,
    orderVaultBusy,
    orderVaultError,
    removeOrderVaultEntry,
    setCustomerRecoveryError,
    setCustomerRecoveryMessage,
    setCustomerRecoveryPhone,
    setCustomerRecoveryPin,
    setCustomerRecoverySelectedTrackingToken,
    setOrderVaultOpen,
  };

  // Everything the order tracking modal reads, handed over through OrderTrackingContext.
  const orderTrackingValue: OrderTrackingValue = {
    activeQrAvailable,
    activeTrackingToken,
    beginAdditionalOrder,
    canGenerateQr,
    cashOnDeliveryAvailable,
    catalog,
    completedOrder,
    deliveryLocation,
    deliveryLocationError,
    deliveryPod,
    deliveryPodError,
    finalizeOrderTracking,
    formatOrderDateTime,
    getCustomerDeliveryStatusLabel,
    orderAccessMessage,
    orderPayment,
    paymentBusy,
    paymentChoice,
    paymentError,
    paymentExpired,
    paymentPaid,
    prepareCashPayment,
    prepareQrPayment,
    qrContact,
    setOrderModalOpen,
    setOrderPayment,
    setQrContact,
    shareOrderAccess,
    tableContext,
  };

  // Everything the catalog reads, handed over through CatalogContext.
  const catalogValue: CatalogValue = {
    catalog,
    cart,
    visibleCategories,
    normalizedSearch,
    categoryFilter,
    setCategoryFilter,
    sauceProducts,
    sauceRevealRequest,
    sauceSummary,
    cartItems,
    cartReady,
    draftRestoring,
    cartUncertain,
    cartLoading,
    pendingCartActions,
    findCatalogProduct,
    addProduct,
    decreaseProduct,
    addFailure,
    stockLimits,
    retryAdd: (product) => void retryAdd(product),
    openedProduct,
    setOpenedProduct,
  };

  const storeLayout = storeLayoutOf(catalog.tenant.storeLayout);
  const layoutClass = { VITRINA: "vitrina", MOSTRADOR: "mostrador", LIBRETA: "libreta", TARJETAS: "tarjetas", FOGON: "fogon", COLECCION: "coleccion", ESCAPARATE: "escaparate" }[storeLayout];
  const showcase = storeLayout === "ESCAPARATE";
  const storeVideos = useStoreVideos(showcase, catalog.tenant.code, catalog.branch.code);
  const cartCurrency = cartItems[0]?.product.currency ?? "BOB";
  // Back from Google or Apple: the checkout they left opens again once the cart and its form are here.
  useEffect(() => {
    if (!cartReady || draftRestoring || !cartItems.length || !resumeCheckout.take()) return;
    window.setTimeout(() => setCheckoutOpen(true), 0);
  }, [cartReady, draftRestoring, cartItems.length]);
  const continueToCheckout = () => {
    if (cartActions.isBusy() || cartUncertain || cartLoading) return;
    setCartOpen(false);
    setCheckoutOpen(true);
    if (tableContext) {
      setOrderType("DINE_IN");
      setTableCode(tableContext.table.code);
    } else if (reservationPreorder) {
      setOrderType("DINE_IN");
      setTableCode(reservationPreorder.table.code);
    }
  };

  return (
    <main data-customer-order-page="true" data-store-layout={storeLayout} style={brandStyle(catalog.tenant.brandColor)} className={`${orderStyles.scope} ${storeStyles[layoutClass]} ${orderStyles[layoutClass]} min-h-screen bg-white pb-28`}>
      <CustomerPageZoomGuard />

      {deliveryMapOpen && checkoutOpen && orderType === 'DELIVERY' && <DeliveryAddressMap
        tenantCode={catalog.tenant.code} branchCode={catalog.branch.code} initial={selectedDeliveryAddress}
        onClose={() => setDeliveryMapOpen(false)}
        onSelect={address => {
          setSelectedDeliveryAddress(address); setDeliveryAddress(address.formattedAddress);
          setDeliveryAddressSuggestions([]); setDeliveryAddressError(null); setCheckoutError(null);
          setDeliveryPreview(null); setDeliveryMapOpen(false);
        }}
      />}

      {storeLayout === "TARJETAS" && <StoreCardsBar atTable={Boolean(tableContext)}
        search={catalogSearch} onSearch={setCatalogSearch} onOpenOrders={openOrderVault} />}

      {storeLayout === "FOGON" && <CatalogContext value={catalogValue}>
        <FogonCover atTable={Boolean(tableContext)} reservations={!tableContext && reservationsOffered}
          onOpenOrders={openOrderVault} onOpenCart={() => setCartOpen(true)} orderTotal={totalItems > 0 ? formatMoney(totalAmount, cartCurrency) : null} />
      </CatalogContext>}

      {storeLayout === "COLECCION" && <CatalogContext value={catalogValue}>
        <ColeccionCover atTable={Boolean(tableContext)} onOpenOrders={openOrderVault} onOpenCart={() => setCartOpen(true)}
          orderTotal={totalItems > 0 ? formatMoney(totalAmount, cartCurrency) : null} />
      </CatalogContext>}

      {showcase && <CatalogContext value={catalogValue}>
        <EscaparateCover atTable={Boolean(tableContext)} hasVideos={storeVideos.length > 0} onOpenOrders={openOrderVault} onOpenCart={() => setCartOpen(true)}
          orderTotal={totalItems > 0 ? formatMoney(totalAmount, cartCurrency) : null} />
      </CatalogContext>}

      <StoreHeader
        catalog={catalog}
        layout={storeLayout}
        reservationPreorder={reservationPreorder}
        setReservationPreorder={setReservationPreorder}
        resetFulfillmentForm={resetFulfillmentForm}
        formatOrderDateTime={formatOrderDateTime}
        tableContextLoading={tableContextLoading}
        tableContext={tableContext}
        tableContextError={tableContextError}
      />

      {storeLayout !== "FOGON" && storeLayout !== "COLECCION" && !showcase && <StoreContact catalog={catalog} layout={storeLayout} />}

      {/* =====================================================
          ERROR GLOBAL DEL CARRITO / TRACKING
      ====================================================== */}

      {cartError && (
        <div className="mx-auto max-w-6xl px-5 pt-5">
          <div className="flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <span>{cartError}</span>
            {cartUncertain && <button type="button" disabled={cartLoading} className="font-bold" onClick={() => void refreshCartAfterError()}>Actualizar pedido</button>}

            <button
              type="button"
              onClick={() => { if (!cartUncertain) setCartError(null); }}
              className="font-bold"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* =====================================================
          CATÁLOGO
      ====================================================== */}

      <div className={storeStyles.storeBody}>
        <StoreCover layout={storeLayout} catalog={catalog} />
        <CatalogContext value={catalogValue}>
          {storeLayout === "FOGON" && <FogonDishes />}
          {storeLayout === "COLECCION"
            ? <><ColeccionSections /><ColeccionCatalog /><ColeccionSheet /></>
            : showcase ? <><EscaparateShowcase videos={storeVideos} /><ColeccionSheet /></>
            : <StoreCatalog onOpenOrders={openOrderVault} />}
        </CatalogContext>
        {(storeLayout === "MOSTRADOR" || storeLayout === "LIBRETA") && <DesktopOrder businessCategory={catalog.tenant.businessCategory}
          items={cartItems} total={totalAmount} currency={cartCurrency}
          ready={cartReady && !draftRestoring && !cartUncertain} busy={cartBusy} pendingActions={pendingCartActions}
          onAdd={(product) => { const original = findCatalogProduct(product.baseProductId ?? product.id); if (original) void addProduct(original, product.riceChoice); }}
          onDecrease={(id) => void decreaseProduct(id)} onRemove={(id) => void removeProduct(id)}
          onContinue={continueToCheckout} />}
        {storeLayout === "FOGON" && <FogonStory catalog={catalog} reservations={!tableContext && reservationsOffered} />}
      </div>

      {/* =====================================================
          BARRA INFERIOR DEL CARRITO
      ====================================================== */}

      {/* On a computer, Mostrador and Libreta keep the whole order beside the products, and Colección has it in its pinned bar. */}
      {showcase && <EscaparateNav hasVideos={storeVideos.length > 0} units={totalItems} orderTotal={totalItems > 0 ? formatMoney(totalAmount, cartCurrency) : null}
        onOpenOrders={openOrderVault} onOpenCart={() => setCartOpen(true)} />}
      {totalItems > 0 && !showcase && (
        <div className={`${storeStyles.cartBar} ${storeLayout === "MOSTRADOR" || storeLayout === "LIBRETA" || storeLayout === "COLECCION" ? storeStyles.cartBarMobileOnly : ""}`}>
          <button type="button" className={storeStyles.cartButton} onClick={() => setCartOpen(true)}>
            <span className={storeStyles.cartCount}>
              <span className={storeStyles.cartBadge} aria-hidden="true">{totalItems}</span>
              Ver mi pedido
              <span className="sr-only">, {totalItems} {totalItems === 1 ? "producto" : "productos"}</span>
            </span>
            <span className={storeStyles.cartTotal}>{formatMoney(totalAmount, cartItems[0]?.product.currency ?? "BOB")}</span>
          </button>
          <p className="sr-only" role="status">Tu pedido suma {formatMoney(totalAmount, cartItems[0]?.product.currency ?? "BOB")}</p>
        </div>
      )}
      {/* Buyer chat (design/chat/PLAN.md): «Agregar» on a recommended product opens it here, like its «+». */}
      <AssistantLauncher raised={totalItems > 0 && !showcase} aboveNav={showcase}
        store={{ tenant: catalog.tenant.code, branch: catalog.branch.code, name: catalog.tenant.name, logoUrl: catalog.tenant.logoUrl ?? null, brandColor: catalog.tenant.brandColor ?? null }}
        onProduct={openProductFromChat} />
      {cartOpen && <OrderCart tenant={catalog.tenant.code} branch={catalog.branch.code} asksDelivery={!tableContext && !reservationPreorder}
        storeLabel={`${catalog.tenant.name}, ${catalog.branch.name}`}
        businessCategory={catalog.tenant.businessCategory}
        items={cartItems} busy={cartBusy} pendingActions={pendingCartActions} onRefresh={cartUncertain ? refreshCartAfterError : undefined} refreshing={cartLoading} ready={cartReady && !draftRestoring && !cartUncertain} total={totalAmount}
        sauceSummary={sauceSummary} onChooseSauces={showSauces}
        suggestions={cartSuggestions(catalog, cartItems)}
        onAddSuggestion={(product) => {
          if (product.hasPresentations) { setCartOpen(false); openProductFromChat(product.id); return; }
          const original = findCatalogProduct(product.id); if (original) void addProduct(original);
        }}
        currency={cartItems[0]?.product.currency ?? "BOB"} error={cartError}
        onClose={() => setCartOpen(false)}
        onAdd={(product) => { const original = findCatalogProduct(product.baseProductId ?? product.id); if (original) void addProduct(original,product.riceChoice); }}
        onDecrease={(id) => void decreaseProduct(id)} onRemove={(id) => void removeProduct(id)}
        onContinue={continueToCheckout}
      />}

      {/* =====================================================
          MODAL DE CHECKOUT / FULFILLMENT
      ====================================================== */}

      {checkoutOpen && (
        <CheckoutContext value={checkoutValue}>
          <CheckoutPanel />
        </CheckoutContext>
      )}

      {/* =====================================================
          POPUP DE SELECCIÓN DE MESA

          Muestra todas las mesas activas de la sucursal.
          Las OCCUPIED son visibles, pero quedan deshabilitadas.
      ====================================================== */}

      {checkoutOpen &&
        orderType === "DINE_IN" &&
        !tableContext &&
        tableSelectorOpen && (
          <CheckoutContext value={checkoutValue}>
            <TableSelectorDialog />
          </CheckoutContext>
        )}

      {/* =====================================================
          MIS PEDIDOS / CUSTOMER ORDER VAULT V1
      ====================================================== */}

      {/* Escaparate has it in its bars. */}
      {!showcase && <div className={vaultStyles.entryWrap}>
        <button type="button" className={vaultStyles.entry}
          onClick={openOrderVault}>
          <Icon name="orders" size={22} />
          <span><strong>Mis pedidos</strong><small>{orderVault.length > 0
            ? `${orderVault.length} ${orderVault.length === 1 ? "pedido guardado" : "pedidos guardados"} en este celular`
            : accountsOn && !customerRecoveryAuthenticated ? "Ingresa para verlos en este celular" : "Recupéralos con tu número y tu código"}</small></span>
          <Icon name="chevron" size={20} />
        </button>
      </div>}

      {!tableContext && reservationsOffered && (
        <section id="reserve-tables" className={orderStyles.reservationEntry} aria-labelledby="reserve-tables-title">
          <div><h2 id="reserve-tables-title">Reserva de mesas</h2><p>Elige cuándo venir y disfruta en el local.</p></div>
          <TableReservationClient
            logoUrl={catalog.tenant.logoUrl}
            restaurantName={catalog.tenant.name}
            branchName={catalog.branch.name}
            tenantCode={catalog.tenant.code}
            branchCode={catalog.branch.code}
            timeZone={catalog.branch.timezone}
            onProfileSaved={profile => {
              setCheckoutProfile(profile); setCustomerName(profile.fullName); setCustomerPhone(profile.phone);
              setCustomerRecoveryPhone(profile.phone); setCustomerRecoveryAuthenticated(true); setRegistrationPin(''); setEditingContact(!profile.fullName); setRegistrationError(null);
            }}
            onStartPreorder={startReservationPreorder}
          />
        </section>
      )}

      <div className={orderStyles.draftNotice}>
      <RemoteDraftCard compactNotice key={catalog.tenant.code+":"+catalog.branch.code} tenant={catalog.tenant.code} branch={catalog.branch.code} cartToken={cartToken}
        ready={cartReady} authenticated={customerRecoveryAuthenticated} onPendingChange={setDraftRestoring} busy={cartBusy || orderBusy || registrationBusy || tableContextLoading} completed={Boolean(completedOrder)}
        form={{orderType,customerName,customerPhone,deliveryAddress,selectedDeliveryAddress,customerNotes,scheduledFor}}
        items={Object.values(cart).map(item=>({name:item.product.name,quantity:item.quantity}))}
        onViewOrders={()=>setOrderVaultOpen(true)} onRestore={async (remote,isCurrent,chosen)=>{
          const serverCart=await getCart(remote.cartToken);
          if(!isCurrent())return;
          if(serverCart.status!=='OPEN'||Date.parse(serverCart.expiresAt)<=Date.now()||serverCart.tenant.code!==catalog.tenant.code||serverCart.branch.code!==catalog.branch.code)throw new Error('El carrito no está disponible en esta sucursal.');
          // Check cart scope and validity before replacing the active cart.
          const draft=remote.form;
          try{clearCheckoutDraft(window.localStorage,catalog.tenant.code,catalog.branch.code);}catch{/* Storage can be unavailable in private viewers. */}
          try{window.localStorage.setItem(storageKey,remote.cartToken);}catch{/* The private link works independently of browser persistence. */}
          setCartToken(remote.cartToken);applyServerCart(serverCart);
          markContactEdited(); setRegistrationPin('');
          setCustomerName(draft.customerName);setCustomerPhone(draft.customerPhone);setCustomerNotes(draft.customerNotes);
          setDeliveryAddress(draft.deliveryAddress);setSelectedDeliveryAddress(draft.selectedDeliveryAddress);
          setScheduledFor(draft.scheduledFor);setDeliveryPreview(null);setDeliveryAddressSuggestions([]);
          if(tableContext){setOrderType('DINE_IN');setTableCode(tableContext.table.code);}
          else if(reservationPreorder){setOrderType('DINE_IN');setTableCode(reservationPreorder.table.code);}
          else setOrderType(draft.orderType);
          // An automatic restore leaves the customer on the store (the cart button shows the items); only a
          // cart the customer picked from the choices opens «Tu pedido».
          setOrderModalOpen(false);setCartOpen(chosen);setCheckoutOpen(false);
        }} />
      </div>

      {orderVaultOpen && (
        <OrdersVaultContext value={ordersVaultValue}>
          <OrdersVaultDialog />
        </OrdersVaultContext>
      )}

      {/* =====================================================
          ACCESO AL PEDIDO ACTIVO CUANDO EL MODAL ESTÁ CERRADO
      ====================================================== */}

      {completedOrder && !orderModalOpen && (
        <div className="mx-auto max-w-6xl px-5 pt-5">
          <button
            type="button"
            onClick={() => setOrderModalOpen(true)}
            className="rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm font-semibold shadow-sm"
          >
            Ver pedido #{completedOrder.orderNumber}
            {": "}
            {getCustomerOrderStatusLabel(completedOrder.status)}
          </button>
        </div>
      )}

      {/* =====================================================
          MODAL DE SEGUIMIENTO DEL PEDIDO
      ====================================================== */}

      {completedOrder && orderModalOpen && (
        <OrderTrackingContext value={orderTrackingValue}>
          <OrderTrackingModal />
        </OrderTrackingContext>
      )}
    </main>
  );
}
