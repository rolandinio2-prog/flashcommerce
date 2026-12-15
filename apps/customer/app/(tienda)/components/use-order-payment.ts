"use client";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

import {
  createCashOnDeliveryPayment,
  createQrPayment,
  getPublicBranchServices,
  type CreatedOrder,
  type FlashOrderType,
  type PaymentAttempt,
} from "../../../lib/flash-api";

/** What the order payment needs from FlashMenuClient. */
export interface OrderPaymentInput {
  tenantCode: string;
  branchCode: string;
  checkoutOpen: boolean;
  orderType: FlashOrderType | null;
  completedOrder: CreatedOrder | null;
  setCompletedOrder: Dispatch<SetStateAction<CreatedOrder | null>>;
  getErrorMessage: (error: unknown) => string;
}

/**
 * Payment of the placed order: the payment attempt, QR or cash-on-delivery choice,
 * creating a QR or cash payment, and whether the branch takes cash on delivery.
 * Moved unchanged out of FlashMenuClient (composition phase 4b).
 */
export function useOrderPayment({
  tenantCode,
  branchCode,
  checkoutOpen,
  orderType,
  completedOrder,
  setCompletedOrder,
  getErrorMessage,
}: OrderPaymentInput) {
  const [orderPayment, setOrderPayment] = useState<PaymentAttempt | null>(null);
  // Delivery orders: QR now, or cash to the driver where the branch allows it.
  const [paymentChoice, setPaymentChoice] = useState<'QR' | 'CASH'>('QR');
  const [cashOnDeliveryAvailable, setCashOnDeliveryAvailable] = useState(false);
  // V6: the store sends delivery orders with its own delivery (QR only); null while it is not known.
  const [storeDelivery, setStoreDelivery] = useState<boolean | null>(null);

  const [paymentBusy, setPaymentBusy] = useState(false);

  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [qrContact, setQrContact] = useState<{ token: string; phone: string } | null>(null);

  async function prepareQrPayment(trackingToken: string, phoneInput?: string) {
    const phone = (phoneInput ?? (
      completedOrder?.trackingToken === trackingToken
        ? completedOrder.fulfillment.customerPhone || (qrContact?.token === trackingToken ? qrContact.phone : '')
        : ''
    )).trim();
    if (!/^\+?[0-9 ()-]{7,25}$/.test(phone) || !/^[0-9]{7,15}$/.test(phone.replace(/\D/g, ''))) {
      setPaymentError('Ingresa un teléfono válido de 7 a 15 dígitos para generar el QR.');
      return;
    }
    setPaymentBusy(true);
    setPaymentError(null);

    try {
      const result = await createQrPayment(trackingToken, phone);

      setOrderPayment(result.payment);

      setCompletedOrder((currentOrder) => {
        if (!currentOrder || currentOrder.trackingToken !== trackingToken) {
          return currentOrder;
        }

        return {
          ...currentOrder,
          fulfillment: { ...currentOrder.fulfillment, customerPhone: currentOrder.fulfillment.customerPhone || phone },
          status: result.order.status,
          paymentStatus: result.order.paymentStatus,
          orderOrigin: result.order.orderOrigin,
        };
      });
    } catch (error) {
      setPaymentError(getErrorMessage(error));
    } finally {
      setPaymentBusy(false);
    }
  }

  /** Cash on delivery: the order goes to the kitchen and the driver collects the total. */
  async function prepareCashPayment(trackingToken: string) {
    setPaymentBusy(true);
    setPaymentError(null);
    try {
      const result = await createCashOnDeliveryPayment(trackingToken, crypto.randomUUID());
      setOrderPayment(result.payment);
      setCompletedOrder((currentOrder) =>
        currentOrder && currentOrder.trackingToken === trackingToken
          ? { ...currentOrder, status: result.order.status, paymentStatus: result.order.paymentStatus, orderOrigin: result.order.orderOrigin }
          : currentOrder,
      );
    } catch (error) {
      setPaymentError(`No pudimos registrar el pago en efectivo (${getErrorMessage(error)}). Puedes pagar con QR.`);
    } finally {
      setPaymentBusy(false);
    }
  }

  // Whether this branch takes cash on delivery and who delivers, checked when the customer picks
  // delivery and while a placed delivery order is open (it can start an additional order).
  const placedDelivery = completedOrder?.orderType === 'DELIVERY';
  useEffect(() => {
    if (!(checkoutOpen && orderType === 'DELIVERY') && !placedDelivery) return;
    const controller = new AbortController();
    getPublicBranchServices(tenantCode, branchCode, controller.signal)
      .then((r) => {
        const allowed = Boolean(r.cashOnDelivery);
        setCashOnDeliveryAvailable(allowed);
        setStoreDelivery(Boolean(r.storeDelivery));
        if (!allowed) setPaymentChoice('QR');
      })
      .catch(() => { if (!controller.signal.aborted) { setCashOnDeliveryAvailable(false); setPaymentChoice('QR'); } });
    return () => controller.abort();
  }, [checkoutOpen, orderType, placedDelivery, tenantCode, branchCode]);

  return {
    orderPayment,
    setOrderPayment,
    paymentChoice,
    setPaymentChoice,
    cashOnDeliveryAvailable,
    storeDelivery,
    paymentBusy,
    paymentError,
    setPaymentError,
    qrContact,
    setQrContact,
    prepareQrPayment,
    prepareCashPayment,
  };
}
