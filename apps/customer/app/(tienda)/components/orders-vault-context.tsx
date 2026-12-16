"use client";
import { createContext, use, type Dispatch, type SetStateAction } from "react";

import type { Catalog } from "./flash-menu-client";
import type { CustomerOrderVaultEntry } from "./use-order-vault";
import type { CustomerRecoveryProfile } from "../../../lib/flash-api";

/**
 * What the Mis pedidos dialog reads from FlashMenuClient: saved orders and customer recovery.
 * FlashMenuClient still owns the state (its hooks) (composition phase 6c).
 */
export interface OrdersVaultValue {
  catalog: Catalog;
  checkoutProfile: CustomerRecoveryProfile | null;
  /** The buyer signs in with a code instead of a PIN. */
  accountsOn: boolean;
  syncCustomerRecoveryOrders: (silent?: boolean) => Promise<number | null>;
  customerRecoveryAuthenticated: boolean;
  customerRecoveryBusy: boolean;
  customerRecoveryError: string | null;
  customerRecoveryMessage: string | null;
  customerRecoveryPhone: string;
  customerRecoveryPin: string;
  customerRecoverySelectedTrackingToken: string;
  handleEnrollCustomerRecovery: () => Promise<void>;
  handleLoginCustomerRecovery: () => Promise<void>;
  handleLogoutCustomerRecovery: () => Promise<void>;
  openOrderVaultEntry: (entry: CustomerOrderVaultEntry) => Promise<void>;
  orderVault: CustomerOrderVaultEntry[];
  orderVaultBusy: boolean;
  orderVaultError: string | null;
  removeOrderVaultEntry: (trackingToken: string) => void;
  setCustomerRecoveryError: Dispatch<SetStateAction<string | null>>;
  setCustomerRecoveryMessage: Dispatch<SetStateAction<string | null>>;
  setCustomerRecoveryPhone: Dispatch<SetStateAction<string>>;
  setCustomerRecoveryPin: Dispatch<SetStateAction<string>>;
  setCustomerRecoverySelectedTrackingToken: Dispatch<SetStateAction<string>>;
  setOrderVaultOpen: Dispatch<SetStateAction<boolean>>;
}

export const OrdersVaultContext = createContext<OrdersVaultValue | null>(null);

export function useOrdersVault(): OrdersVaultValue {
  const value = use(OrdersVaultContext);
  if (!value) throw new Error("useOrdersVault must be used inside OrdersVaultContext");
  return value;
}
