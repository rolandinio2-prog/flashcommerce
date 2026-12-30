"use client";
import { createContext, use } from "react";

import type { PendingCartAction } from "./cart-action-queue";
import type { AddFailure, CartItem, IncludedRice, Product } from "./cart-model";
import type { Catalog, Category } from "./flash-menu-client";
import type { SauceSummary } from "./sauce-selector";

/**
 * What the catalog reads from FlashMenuClient: visible categories, the cart quantities and
 * the add/decrease actions. FlashMenuClient still owns the state (composition phase 7).
 */
export interface CatalogValue {
  catalog: Catalog;
  cart: Record<string, CartItem>;
  visibleCategories: Category[];
  normalizedSearch: string;
  /** T4: the category picked in a small catalog, or null for all. */
  categoryFilter: string | null;
  setCategoryFilter: (id: string | null) => void;
  sauceProducts: Product[];
  sauceRevealRequest: number;
  sauceSummary: SauceSummary;
  cartItems: CartItem[];
  cartReady: boolean;
  draftRestoring: boolean;
  cartUncertain: boolean;
  cartLoading: boolean;
  pendingCartActions: PendingCartAction[];
  findCatalogProduct: (productId: string) => Product | undefined;
  addProduct: (product: Product, rice?: IncludedRice) => void;
  decreaseProduct: (productId: string) => void;
  /** Colección: a failed add is told and retried on the product's card. */
  addFailure: AddFailure | null;
  stockLimits: Record<string, number>;
  retryAdd: (product: Product) => void;
  /** Colección: the product whose sheet is open, from its card, the chat or a link. */
  openedProduct: string | null;
  setOpenedProduct: (id: string | null) => void;
}

export const CatalogContext = createContext<CatalogValue | null>(null);

export function useCatalog(): CatalogValue {
  const value = use(CatalogContext);
  if (!value) throw new Error("useCatalog must be used inside CatalogContext");
  return value;
}
