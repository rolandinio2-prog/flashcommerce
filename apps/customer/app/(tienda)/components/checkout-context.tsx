"use client";
import { createContext, use, type Dispatch, type SetStateAction } from "react";

import type { SauceSummary } from "./sauce-selector";
import type { CartItem } from "./cart-model";
import type { Catalog } from "./flash-menu-client";
import type {
  CustomerRecoveryProfile,
  DeliveryAddressLocation,
  DeliveryAddressSuggestion,
  DeliveryCheckoutPreview,
  DiningTable,
  DiningTableContextResponse,
  DiningTablesResponse,
  FlashOrderType,
  TableReservation,
} from "../../../lib/flash-api";

/**
 * What the checkout panel and the table selector read from FlashMenuClient: state, actions and derived values.
 * FlashMenuClient still owns the state (its hooks); the panel reads it through this context
 * instead of a long prop list (composition phase 6).
 */
export interface CheckoutValue {
  cartBusy: boolean;
  cartItems: CartItem[];
  cartReady: boolean;
  cashOnDeliveryAvailable: boolean;
  storeDelivery?: boolean | null;
  catalog: Catalog;
  checkoutError: string | null;
  checkoutFulfillmentValid: boolean;
  checkoutProfile: CustomerRecoveryProfile | null;
  contactMode: "recover" | "register";
  currentDeliveryQuote: DeliveryCheckoutPreview | null;
  customerName: string;
  customerNotes: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryAddressError: string | null;
  deliveryAddressResolving: boolean;
  deliveryAddressSearching: boolean;
  deliveryAddressSuggestions: DeliveryAddressSuggestion[];
  deliveryQuoteBusy: boolean;
  draftRestoring: boolean;
  editingContact: boolean;
  formatOrderDateTime: (value: string) => string;
  getMinimumPickupDateTime: () => string;
  handleDeliveryAddressChange: (value: string) => void;
  loadDiningTables: () => Promise<DiningTablesResponse>;
  markContactEdited: () => void;
  openTableSelector: () => void;
  orderBusy: boolean;
  orderType: FlashOrderType | null;
  paymentChoice: "QR" | "CASH";
  registrationBusy: boolean;
  registrationEnabled: boolean;
  registrationError: string | null;
  registrationLoading: boolean;
  registrationMessage: string;
  registrationPin: string;
  registrationReady: boolean;
  registrationSaved: boolean;
  reservationPreorder: TableReservation | null;
  sameProfilePhone: boolean;
  /** Buys with name and phone, without an account or PIN (stage 3). */
  guestCheckout: boolean;
  sauceSummary: SauceSummary;
  saveCheckoutRegistration: () => Promise<void>;
  scheduledFor: string;
  scheduledForError: string | null;
  selectDeliveryAddressSuggestion: (suggestion: DeliveryAddressSuggestion) => Promise<void>;
  selectedDeliveryAddress: DeliveryAddressLocation | null;
  selectedDiningTable: DiningTable | null;
  setCartOpen: Dispatch<SetStateAction<boolean>>;
  setCheckoutError: Dispatch<SetStateAction<string | null>>;
  setCheckoutOpen: Dispatch<SetStateAction<boolean>>;
  setCheckoutProfile: Dispatch<SetStateAction<CustomerRecoveryProfile | null>>;
  setContactMode: Dispatch<SetStateAction<"recover" | "register">>;
  setCustomerName: Dispatch<SetStateAction<string>>;
  setCustomerNotes: Dispatch<SetStateAction<string>>;
  setCustomerPhone: Dispatch<SetStateAction<string>>;
  setDeliveryAddressSuggestions: Dispatch<SetStateAction<DeliveryAddressSuggestion[]>>;
  setDeliveryMapOpen: Dispatch<SetStateAction<boolean>>;
  setEditingContact: Dispatch<SetStateAction<boolean>>;
  setOrderType: Dispatch<SetStateAction<FlashOrderType | null>>;
  setPaymentChoice: Dispatch<SetStateAction<"QR" | "CASH">>;
  setRegistrationError: Dispatch<SetStateAction<string | null>>;
  setRegistrationPin: Dispatch<SetStateAction<string>>;
  setScheduledFor: Dispatch<SetStateAction<string>>;
  showSauces: () => void;
  submitOrder: (intent?: "quote" | "confirm") => Promise<void>;
  tableContext: DiningTableContextResponse | null;
  diningTables: DiningTable[];
  diningTableZones: string[];
  tableCode: string;
  setTableCode: Dispatch<SetStateAction<string>>;
  setTableSelectorOpen: Dispatch<SetStateAction<boolean>>;
  tablesError: string | null;
  tablesLoading: boolean;
  totalAmount: number;
}

export const CheckoutContext = createContext<CheckoutValue | null>(null);

export function useCheckout(): CheckoutValue {
  const value = use(CheckoutContext);
  if (!value) throw new Error("useCheckout must be used inside CheckoutContext");
  return value;
}
