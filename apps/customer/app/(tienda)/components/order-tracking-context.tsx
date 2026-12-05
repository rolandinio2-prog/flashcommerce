"use client";
import { createContext, use, type Dispatch, type SetStateAction } from "react";

import type { Catalog } from "./flash-menu-client";
import type {
  CreatedOrder,
  DiningTableContextResponse,
  PaymentAttempt,
  PublicDeliveryLocation,
  PublicDeliveryPod,
} from "../../../lib/flash-api";

/**
 * What the order tracking modal reads from FlashMenuClient: the placed order, its payment,
 * delivery tracking and actions. FlashMenuClient still owns the state (composition phase 6d).
 */
export interface OrderTrackingValue {
  activeQrAvailable: boolean;
  activeTrackingToken: string | null;
  beginAdditionalOrder: () => void;
  canGenerateQr: boolean;
  cashOnDeliveryAvailable: boolean;
  catalog: Catalog;
  completedOrder: CreatedOrder | null;
  deliveryLocation: PublicDeliveryLocation | null;
  deliveryLocationError: string | null;
  deliveryPod: PublicDeliveryPod | null;
  deliveryPodError: string | null;
  finalizeOrderTracking: () => void;
  formatOrderDateTime: (value: string) => string;
  getCustomerDeliveryStatusLabel: (status: string) => string;
  orderAccessMessage: string | null;
  orderPayment: PaymentAttempt | null;
  paymentBusy: boolean;
  paymentChoice: "QR" | "CASH";
  paymentError: string | null;
  paymentExpired: boolean;
  paymentPaid: boolean;
  prepareCashPayment: (trackingToken: string) => Promise<void>;
  prepareQrPayment: (trackingToken: string, phoneInput?: string) => Promise<void>;
  qrContact: { token: string; phone: string; } | null;
  setOrderModalOpen: Dispatch<SetStateAction<boolean>>;
  setOrderPayment: Dispatch<SetStateAction<PaymentAttempt | null>>;
  setQrContact: Dispatch<SetStateAction<{ token: string; phone: string; } | null>>;
  shareOrderAccess: (order: CreatedOrder) => Promise<void>;
  tableContext: DiningTableContextResponse | null;
}

export const OrderTrackingContext = createContext<OrderTrackingValue | null>(null);

export function useOrderTracking(): OrderTrackingValue {
  const value = use(OrderTrackingContext);
  if (!value) throw new Error("useOrderTracking must be used inside OrderTrackingContext");
  return value;
}
