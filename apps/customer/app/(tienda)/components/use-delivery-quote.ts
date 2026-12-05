"use client";
import { useEffect, useRef, useState } from "react";

import { useResetOnChange } from "../../../lib/use-reset-on-change";
import { usableDeliveryQuote, deliveryCheckoutError } from "../../../lib/delivery-checkout";
import {
  quoteDeliveryCheckout,
  type DeliveryAddressLocation,
  type DeliveryCheckoutPreview,
  type FlashOrderFulfillmentInput,
  type FlashOrderType,
} from "../../../lib/flash-api";

/** What the delivery quote needs from FlashMenuClient. */
export interface DeliveryQuoteInput {
  tenantCode: string;
  branchCode: string;
  cartToken: string | null;
  orderType: FlashOrderType | null;
  cart: Record<string, { product: { id: string; price: number }; quantity: number }>;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  selectedDeliveryAddress: DeliveryAddressLocation | null;
  additionalOrderSourceTrackingToken: string | null;
  additionalDeliverySourceFulfillment: unknown;
  setCheckoutError: (message: string | null) => void;
  getErrorMessage: (error: unknown) => string;
}

/**
 * Delivery quote of the checkout: the preview, its key (anything that changes it
 * invalidates the preview), expiry, and requesting a new quote.
 * Moved unchanged out of FlashMenuClient (composition phase 4c-1).
 */
export function useDeliveryQuote({
  tenantCode,
  branchCode,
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
}: DeliveryQuoteInput) {
  const [deliveryPreview, setDeliveryPreview] = useState<{ key: string; quote: DeliveryCheckoutPreview } | null>(null);
  const [deliveryQuoteBusy, setDeliveryQuoteBusy] = useState(false);
  const quoteRequestVersion = useRef(0);
  const [quoteEpoch, setQuoteEpoch] = useState(0);
  // Scope, products, contact and destination invalidate an outstanding preview.
  const deliveryPreviewKey = JSON.stringify([tenantCode, branchCode, cartToken, orderType,
    Object.values(cart).map(item => [item.product.id, item.quantity, item.product.price]).sort(),
    customerName.trim(), customerPhone.trim(), deliveryAddress.trim(), selectedDeliveryAddress,
    additionalOrderSourceTrackingToken, additionalDeliverySourceFulfillment]);
  useResetOnChange([deliveryPreviewKey], () => setDeliveryPreview(null));
  useEffect(() => {
    quoteRequestVersion.current += 1;
  }, [deliveryPreviewKey]);
  useEffect(() => {
    if (!deliveryPreview) return;
    const timer = window.setTimeout(() => {
      setDeliveryPreview(null);
      setQuoteEpoch(value => value + 1);
    }, Math.max(0, Date.parse(deliveryPreview.quote.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [deliveryPreview]);
  const currentDeliveryQuote = usableDeliveryQuote(deliveryPreview?.quote ?? null, deliveryPreview?.key, deliveryPreviewKey)
    ? deliveryPreview!.quote : null;

  /** Asks the server for a delivery quote; a stale answer (inputs changed meanwhile) is ignored. Never throws. */
  async function requestDeliveryQuote(token: string, fulfillment: FlashOrderFulfillmentInput) {
    setDeliveryQuoteBusy(true);
    setDeliveryPreview(null);
    const requestVersion = quoteRequestVersion.current;
    try {
      const quote = await quoteDeliveryCheckout(token, fulfillment);
      if (requestVersion === quoteRequestVersion.current && quote.tenant === tenantCode && quote.branch === branchCode) {
        setDeliveryPreview({ key: deliveryPreviewKey, quote });
      }
    } catch (error) {
      if (requestVersion === quoteRequestVersion.current) setCheckoutError(deliveryCheckoutError(getErrorMessage(error)));
    } finally {
      setDeliveryQuoteBusy(false);
    }
  }

  return {
    deliveryPreview,
    setDeliveryPreview,
    deliveryQuoteBusy,
    quoteEpoch,
    deliveryPreviewKey,
    currentDeliveryQuote,
    requestDeliveryQuote,
  };
}
