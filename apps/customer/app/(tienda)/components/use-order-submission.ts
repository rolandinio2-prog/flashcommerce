"use client";
import { useRef, type Dispatch, type SetStateAction } from "react";

import { clearCheckoutDraft } from "../../../lib/checkout-draft";
import { deliveryCheckoutError } from "../../../lib/delivery-checkout";
import { followOrderOnThisPhone } from "../../../lib/customer-push";
import { getShipChoice, setShipChoice, validShipDocument } from "../../../lib/ship-choice";
import { getStorePromotions, setStorePromotionsAccepted } from "../../../lib/store-promotions";
import {
  FlashApiError,
  createOrder,
  getDiningTables,
  geocodeDeliveryAddress,
  liveOrigin,
  type CreatedOrder,
  type DeliveryAddressLocation,
  type DeliveryAddressSuggestion,
  type DeliveryCheckoutPreview,
  type DiningTable,
  type DiningTableContextResponse,
  type FlashOrderFulfillmentInput,
  type FlashOrderType,
  type PaymentAttempt,
  type TableReservation,
} from "../../../lib/flash-api";

type AdditionalDeliverySource = {
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
} | null;

/** What submitting the order needs from FlashMenuClient and its other hooks. */
export interface OrderSubmissionInput {
  catalog: { tenant: { code: string }; branch: { code: string } };
  // Cart and draft
  draftRestoring: boolean;
  cartToken: string | null;
  cartBusy: boolean;
  sauceSummary: { missing: number };
  storageKey: string;
  setCart: (value: Record<string, never>) => void;
  setCartToken: (value: string | null) => void;
  // Checkout form
  orderType: FlashOrderType | null;
  setOrderType: (value: FlashOrderType | null) => void;
  orderBusy: boolean;
  setOrderBusy: (value: boolean) => void;
  setCheckoutOpen: (value: boolean) => void;
  setCheckoutError: (value: string | null) => void;
  customerName: string;
  customerPhone: string;
  customerNotes: string;
  scheduledFor: string;
  resetFulfillmentForm: () => void;
  getErrorMessage: (error: unknown) => string;
  // Customer account
  isRegistrationLocked: () => boolean;
  registrationSaved: boolean;
  guestCheckout: boolean;
  setRegistrationError: (value: string | null) => void;
  setCheckoutProfile: (value: null) => void;
  // Table
  tableCode: string;
  setTableCode: (value: string) => void;
  tableContextToken: string | null;
  tableContext: DiningTableContextResponse | null;
  reservationPreorder: TableReservation | null;
  setReservationPreorder: (value: TableReservation | null) => void;
  setDiningTables: (value: DiningTable[]) => void;
  // Delivery address and quote
  deliveryAddress: string;
  setDeliveryAddress: (value: string) => void;
  selectedDeliveryAddress: DeliveryAddressLocation | null;
  setSelectedDeliveryAddress: (value: DeliveryAddressLocation | null) => void;
  setDeliveryAddressSuggestions: (value: DeliveryAddressSuggestion[]) => void;
  deliveryAddressResolving: boolean;
  setDeliveryAddressResolving: (value: boolean) => void;
  setDeliveryAddressError: (value: string | null) => void;
  setDeliveryMapOpen: (value: boolean) => void;
  currentDeliveryQuote: DeliveryCheckoutPreview | null;
  requestDeliveryQuote: (token: string, fulfillment: FlashOrderFulfillmentInput) => Promise<void>;
  setDeliveryPreview: (value: null) => void;
  // Additional order
  additionalOrderSourceTrackingToken: string | null;
  setAdditionalOrderSourceTrackingToken: (value: string | null) => void;
  additionalDeliverySourceFulfillment: AdditionalDeliverySource;
  setAdditionalDeliverySourceFulfillment: (value: AdditionalDeliverySource) => void;
  additionalOrderStorageKey: string;
  // Payment
  paymentChoice: 'QR' | 'CASH';
  cashOnDeliveryAvailable: boolean;
  prepareCashPayment: (trackingToken: string) => Promise<void>;
  prepareQrPayment: (trackingToken: string, phoneInput?: string) => Promise<void>;
  setOrderPayment: Dispatch<SetStateAction<PaymentAttempt | null>>;
  setPaymentError: (value: string | null) => void;
  // Placed order
  orderStorageKey: string;
  setActiveTrackingToken: (value: string | null) => void;
  setCompletedOrder: Dispatch<SetStateAction<CreatedOrder | null>>;
  upsertOrderVaultOrder: (order: CreatedOrder) => void;
  setOrderModalOpen: (value: boolean) => void;
}

/**
 * Submitting the checkout: validates the chosen mode, builds the fulfillment,
 * asks for a delivery quote or places the order and starts its payment.
 * Moved unchanged out of FlashMenuClient (composition phase 4c-2).
 */
export function useOrderSubmission({
  catalog,
  draftRestoring,
  isRegistrationLocked,
  registrationSaved,
  guestCheckout,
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
}: OrderSubmissionInput) {
  const checkoutRequestBusy = useRef(false);

  async function submitOrder(intent: 'quote' | 'confirm' = 'confirm') {
    if (draftRestoring || checkoutRequestBusy.current || isRegistrationLocked()) return;
    if (orderType && orderType !== 'DINE_IN' && !registrationSaved) {
      setCheckoutError('Completa tus datos y espera a que se confirme el guardado antes de continuar.');
      return;
    }
    if (sauceSummary.missing > 0) {
      setCheckoutError('Elige tus dos salsas incluidas antes de confirmar el pedido.');
      return;
    }
    if (orderType === 'DELIVERY' && selectedDeliveryAddress?.requiresMapConfirmation) {
      setCheckoutError('Ajusta el punto de entrega en el mapa antes de calcular el envío.');
      setDeliveryMapOpen(true);
      return;
    }
    if (intent === 'confirm' && orderType === 'DELIVERY' && !currentDeliveryQuote) {
      setCheckoutError('Espera a que se actualice el envío antes de confirmar.');
      return;
    }
    if (
      !cartToken ||
      !orderType ||
      cartBusy ||
      orderBusy ||
      deliveryAddressResolving
    ) {
      return;
    }

    setCheckoutError(null);

    let fulfillment: FlashOrderFulfillmentInput = {};

    // -------------------------------------------------------
    // DINE_IN
    // -------------------------------------------------------

    if (orderType === "DINE_IN") {
      const normalizedTableCode = tableCode.trim();

      if (reservationPreorder) {
        fulfillment = {
          reservationTrackingToken: reservationPreorder.trackingToken,
          customerNotes: customerNotes.trim() || undefined,
        };
      } else if (tableContextToken && tableContext) {
        if (normalizedTableCode !== tableContext.table.code) {
          setCheckoutError(
            "La mesa del pedido no coincide con el QR escaneado.",
          );

          return;
        }
      } else if (normalizedTableCode) {
        // Una mesa elegida manualmente debe continuar libre.
        // La mesa contextual puede estar ocupada porque su
        // token autoriza reutilizar la sesión OPEN del grupo.
        try {
          const tablesResult = await getDiningTables(
            catalog.tenant.code,
            catalog.branch.code,
          );

          setDiningTables(tablesResult.tables);

          const currentTable = tablesResult.tables.find(
            (table) => table.code === normalizedTableCode,
          );

          if (!currentTable || currentTable.availability !== "AVAILABLE") {
            setTableCode("");

            setCheckoutError(
              "La mesa seleccionada ya no está disponible. Selecciona otra mesa o continúa sin mesa.",
            );

            return;
          }
        } catch (error) {
          setCheckoutError(
            `No se pudo verificar la disponibilidad de la mesa: ${getErrorMessage(
              error,
            )}`,
          );

          return;
        }
      }

      if (!reservationPreorder) {
        fulfillment = {
          tableCode: normalizedTableCode || undefined,

          tableContextToken: tableContextToken || undefined,

          customerNotes: customerNotes.trim() || undefined,
        };
      }
    }

    // -------------------------------------------------------
    // TAKEAWAY
    // -------------------------------------------------------

    if (orderType === "TAKEAWAY") {
      if (!customerName.trim() || !/^[+\d][\d\s()-]{6,24}$/.test(customerPhone.trim()) || !/^[0-9]{7,15}$/.test(customerPhone.replace(/\D/g, ""))) { setCheckoutError("Completa el nombre y un teléfono válido de 7 a 15 dígitos."); return; }
      fulfillment = {
        customerName: customerName.trim(), customerPhone: customerPhone.trim(),
        customerNotes: customerNotes.trim() || undefined,
      };
      // V5: «Otra ciudad», a TAKEAWAY sent by courier.
      const ship = getShipChoice();
      if (ship.active) {
        if (!ship.cities.some((c) => c.code === ship.city)) { setCheckoutError('Elige la ciudad a la que enviamos tu pedido.'); return; }
        if (!validShipDocument(ship.document)) { setCheckoutError('Escribe el carnet de quien recoge, por ejemplo 6543210 LP.'); return; }
        fulfillment.shipToCity = ship.city;
        fulfillment.customerDocument = ship.document.trim().toUpperCase().replace(/\s+/g, ' ');
      }
    }

    // -------------------------------------------------------
    // PICKUP
    // -------------------------------------------------------

    if (orderType === "PICKUP") {
      const normalizedName = customerName.trim();

      const normalizedPhone = customerPhone.trim();

      if (!scheduledFor) {
        setCheckoutError("Selecciona la fecha y hora de retiro.");

        return;
      }

      if (!normalizedName) {
        setCheckoutError(
          "Ingresa el nombre de la persona que recogerá el pedido.",
        );

        return;
      }

      if (!normalizedPhone) {
        setCheckoutError("Ingresa un teléfono de contacto.");

        return;
      }

      const scheduledDate = new Date(scheduledFor);

      if (Number.isNaN(scheduledDate.getTime())) {
        setCheckoutError("La fecha y hora de retiro no es válida.");

        return;
      }

      if (scheduledDate.getTime() <= Date.now()) {
        setCheckoutError("La fecha y hora de retiro debe ser futura.");

        return;
      }

      fulfillment = {
        scheduledFor: scheduledDate.toISOString(),

        customerName: normalizedName,

        customerPhone: normalizedPhone,

        customerNotes: customerNotes.trim() || undefined,
      };
    }

    // -------------------------------------------------------
    // DELIVERY
    // -------------------------------------------------------

    if (orderType === "DELIVERY") {
      const normalizedName =
        customerName.trim();

      const normalizedPhone =
        customerPhone.trim();

      const normalizedAddress =
        deliveryAddress.trim();

      const sourceFulfillment =
        additionalDeliverySourceFulfillment;

      const isAdditionalDelivery =
        additionalOrderSourceTrackingToken !== null;

      const reusingSourceAddress =
        isAdditionalDelivery && !selectedDeliveryAddress?.selectedOnMap &&
        (
          !normalizedAddress ||
          (
            sourceFulfillment !== null &&
            normalizedAddress ===
              sourceFulfillment.deliveryAddress.trim()
          )
        );

      if (!normalizedName && !isAdditionalDelivery) {
        setCheckoutError(
          "Ingresa el nombre de quien recibirá el pedido.",
        );

        return;
      }

      if (!normalizedPhone && !isAdditionalDelivery) {
        setCheckoutError(
          "Ingresa un teléfono de contacto.",
        );

        return;
      }

      if (!normalizedAddress && !isAdditionalDelivery) {
        setCheckoutError(
          "Ingresa la dirección de entrega.",
        );

        return;
      }

      if (reusingSourceAddress) {
        fulfillment = {
          customerName:
            normalizedName || undefined,

          customerPhone:
            normalizedPhone || undefined,

          customerNotes:
            customerNotes.trim() || undefined,
        };
      }
      else {
        let resolvedAddress =
          selectedDeliveryAddress;

        if (
          !resolvedAddress ||
          resolvedAddress.formattedAddress.trim() !==
            normalizedAddress
        ) {
          setDeliveryAddressResolving(true);
          setDeliveryAddressError(null);

          try {
            const response =
              await geocodeDeliveryAddress(
                catalog.tenant.code,
                catalog.branch.code,
                normalizedAddress,
              );

            if (!response.location) {
              setCheckoutError(
                "No pudimos ubicar esa dirección. Agrega una referencia más precisa e intenta nuevamente.",
              );

              return;
            }

            resolvedAddress =
              response.location;

            setDeliveryAddress(
              response.location.formattedAddress,
            );

            setSelectedDeliveryAddress(
              response.location,
            );

            setDeliveryAddressSuggestions([]);
            if (response.location.requiresMapConfirmation) {
              setCheckoutError('Ubicación aproximada. Ajusta el punto de entrega en el mapa.');
              setDeliveryMapOpen(true);
            } else {
              setCheckoutError(null);
            }
            return;
          }
          catch (error) {
            const message =
              getErrorMessage(error);

            setCheckoutError(
              message ===
                "Delivery is not enabled for this branch"
                ? "Delivery todavía no está disponible en esta sucursal."
                : "No pudimos validar la dirección en este momento. Revisa la dirección e intenta nuevamente.",
            );

            return;
          }
          finally {
            setDeliveryAddressResolving(false);
          }
        }

        fulfillment = {
          customerName:
            normalizedName || undefined,

          customerPhone:
            normalizedPhone || undefined,

          deliveryAddress:
            resolvedAddress.formattedAddress,

          deliveryLatitude:
            resolvedAddress.location.latitude,

          deliveryLongitude:
            resolvedAddress.location.longitude,

          deliveryReference:
            resolvedAddress.placeId,

          customerNotes:
            customerNotes.trim() || undefined,
        };
      }
    }

    if (additionalOrderSourceTrackingToken) {
      if (
        orderType !== "DINE_IN" &&
        orderType !== "DELIVERY"
      ) {
        setCheckoutError(
          "El pedido adicional debe conservar la modalidad del pedido original.",
        );

        return;
      }

      fulfillment.additionalToTrackingToken =
        additionalOrderSourceTrackingToken;
    }

    if (intent === 'quote') {
      if (orderType !== 'DELIVERY') return;
      checkoutRequestBusy.current = true;
      try {
        await requestDeliveryQuote(cartToken, fulfillment);
      } finally {
        checkoutRequestBusy.current = false;
      }
      return;
    }
    if (orderType !== 'DINE_IN' && !registrationSaved) {
      setRegistrationError('Verifica tus datos antes de confirmar el pedido.');
      setCheckoutError('Completa el registro en Tus datos y recuperación.'); return;
    }
    if (orderType !== 'DINE_IN' && !guestCheckout) fulfillment.requireRecoveryProfile = true;
    if (orderType === 'DELIVERY') fulfillment.deliveryQuoteToken = currentDeliveryQuote!.quoteToken;
    checkoutRequestBusy.current = true;
    setOrderBusy(true);

    try {
      const liveSessionId = liveOrigin();
      if (liveSessionId) fulfillment.liveSessionId = liveSessionId;
      const promotions = getStorePromotions();
      if (orderType !== 'DINE_IN' && promotions.enabled && promotions.accepted) fulfillment.storePromotions = true;
      const order = await createOrder(cartToken, orderType, fulfillment);
      setStorePromotionsAccepted(false);

      setOrderPayment(null);
      setPaymentError(null);

      // Guardamos solamente tokens válidos.
      if (
        typeof order.trackingToken === "string" &&
        order.trackingToken.length > 0
      ) {
        window.localStorage.setItem(orderStorageKey, order.trackingToken);

        setActiveTrackingToken(order.trackingToken);

        // Etapa 4: in the FastPay app this phone gets the order's updates.
        void followOrderOnThisPhone('', order.trackingToken);

        // Table and takeaway orders may not have contact data yet.
        // Ask in the payment card instead of creating a doomed payment attempt.
        const phone = order.fulfillment.customerPhone?.trim() || '';
        if (orderType === 'DELIVERY' && paymentChoice === 'CASH' && cashOnDeliveryAvailable) {
          void prepareCashPayment(order.trackingToken);
        } else if (/^\+?[0-9 ()-]{7,25}$/.test(phone) && /^[0-9]{7,15}$/.test(phone.replace(/\D/g, ''))) {
          void prepareQrPayment(order.trackingToken, phone);
        }
      } else {
        console.error("Order created without trackingToken", order);
      }

      clearCheckoutDraft(window.localStorage, catalog.tenant.code, catalog.branch.code);
      // El carrito ya quedó CONVERTED en PostgreSQL.
      // Eliminamos solamente la referencia local del carrito.
      window.localStorage.removeItem(storageKey);
      window.localStorage.removeItem(additionalOrderStorageKey);
      setAdditionalOrderSourceTrackingToken(null);
      setAdditionalDeliverySourceFulfillment(null);

      setCompletedOrder(order);
      upsertOrderVaultOrder(order);
      setOrderModalOpen(true);

      setCheckoutOpen(false);
      setOrderType(null);
      setShipChoice({ active: false, city: '', document: '' });

      resetFulfillmentForm();

      setReservationPreorder(null);
      setTableCode(tableContext?.table.code ?? "");

      setCart({});
      setCartToken(null);
    } catch (error) {
      // Without connection the price is kept: confirming again must be possible, and finds the order if it was created.
      if (!(error instanceof TypeError)) setDeliveryPreview(null);
      if (error instanceof FlashApiError && error.status === 401) {
        setCheckoutProfile(null); setRegistrationError('La sesión venció. Ingresa tu código actual y guarda tus datos de nuevo.');
        setCheckoutError('Verifica tu código de recuperación antes de confirmar.');
      } else setCheckoutError(orderType === 'DELIVERY' ? deliveryCheckoutError(error, getErrorMessage(error)) : getErrorMessage(error));
    } finally {
      checkoutRequestBusy.current = false;
      setOrderBusy(false);
    }
  }

  return { submitOrder };
}
