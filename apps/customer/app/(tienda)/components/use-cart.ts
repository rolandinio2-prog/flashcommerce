"use client";
import { useEffect, useRef, useState } from "react";

import { type PendingCartAction, createCartActionQueue } from "./cart-action-queue";
import type { SauceSummary } from "./sauce-selector";
import { cartLineKey, type AddFailure, type CartItem, type IncludedRice, type Product } from "./cart-model";
import {
  addCartItem,
  createCart,
  FlashApiError,
  getCart,
  removeCartItem,
  updateCartItem,
  type FlashCart,
} from "../../../lib/flash-api";

/** What the cart needs from FlashMenuClient. */
export interface CartInput {
  catalog: { tenant: { code: string; storeLayout?: string | null }; branch: { code: string } };
  draftRestoring: boolean;
  orderBusy: boolean;
  findCatalogProduct: (productId: string) => Product | undefined;
  getErrorMessage: (error: unknown) => string;
}

/** What is left of a product when the API refuses an add because of the stock; null for any other failure. */
function unitsLeft(error: unknown): number | null {
  if (!(error instanceof FlashApiError) || !error.detail) return null;
  if (error.detail === "Available product not found") return 0;
  const left = /^Only (\d+) units are available/.exec(error.detail);
  return left ? Number(left[1]) : null;
}

/**
 * The server cart: lines, token (kept in localStorage), restore on load, the queue of
 * add/decrease/remove actions and recovery after a failed change.
 * Moved unchanged out of FlashMenuClient (composition phase 5).
 */
export function useCart({ catalog, draftRestoring, orderBusy, findCatalogProduct, getErrorMessage }: CartInput) {
  const [cart, updateCart] = useState<Record<string, CartItem>>({});
  const cartSnapshot = useRef<Record<string, CartItem>>({});
  function setCart(value: Record<string, CartItem>) { cartSnapshot.current = value; updateCart(value); }

  const [cartToken, updateCartToken] = useState<string | null>(null);
  const cartTokenRef = useRef<string | null>(null);
  function setCartToken(value: string | null) { cartTokenRef.current = value; updateCartToken(value); }

  const [cartReady, setCartReady] = useState(false);

  const [cartLoading, setCartBusy] = useState(false);
  const [pendingCartActions, setPendingCartActions] = useState<PendingCartAction[]>([]);
  const [cartUncertain, setCartUncertain] = useState(false);
  const cartBusy = cartLoading || cartUncertain || pendingCartActions.length > 0;

  const [cartError, setCartError] = useState<string | null>(null);
  const [cartActions] = useState(() => createCartActionQueue(setPendingCartActions, (_error, cancelled) => {
    setCartUncertain(true);
    setCartError('No pudimos confirmar el último cambio. Actualiza el pedido antes de continuar.' + (cancelled ? ' Las otras acciones pendientes no se enviaron.' : ''));
  }));
  useEffect(() => { cartActions.resume(); return () => cartActions.pause(); }, [cartActions]);
  /** Colección says what happened on the product's own card. `stockLimits`: what the API said is left of a product. */
  const [addFailure, setAddFailure] = useState<AddFailure | null>(null);
  const [stockLimits, setStockLimits] = useState<Record<string, number>>({});
  const [serverSauces, setServerSauces] = useState<SauceSummary | null>(null);

  const storageKey = `flashcommerce.cartToken:${catalog.tenant.code}:${catalog.branch.code}`;

  function applyServerCart(serverCart: FlashCart) {
    const nextCart: Record<string, CartItem> = {};

    for (const item of serverCart.items) {
      const catalogProduct = findCatalogProduct(item.product.id);

      if (!catalogProduct) {
        continue;
      }

      nextCart[cartLineKey(item.product.id,item.riceChoice)] = {
        product: {
          ...catalogProduct,
          id: cartLineKey(item.product.id,item.riceChoice),
          baseProductId: item.product.id,
          riceChoice: item.riceChoice,
          name: item.product.name,

          // El precio del carrito viene del backend.
          price: item.unitPrice,
          currency: item.currency,
        },

        quantity: item.quantity,
        lineTotal: item.lineTotal,
        includedQuantity: item.includedQuantity,
      };
    }

    setCart(nextCart);
    setServerSauces(serverCart.summary.sauces ?? null);
  }

  async function syncCart(token: string) {
    const serverCart = await getCart(token);

    applyServerCart(serverCart);

    return serverCart;
  }

  async function createNewCartToken() {
    const createdCart = await createCart(
      catalog.tenant.code,
      catalog.branch.code,
    );

    window.localStorage.setItem(storageKey, createdCart.token);

    setCartToken(createdCart.token);

    return createdCart.token;
  }

  async function ensureCartToken() {
    if (cartTokenRef.current) {
      return cartTokenRef.current;
    }

    return createNewCartToken();
  }

  useEffect(() => {
    let cancelled = false;

    async function restoreCart() {
      const storedToken = window.localStorage.getItem(storageKey);

      if (!storedToken) {
        setCartReady(true);
        return;
      }

      setCartBusy(true);
      setCartError(null);

      try {
        const serverCart = await getCart(storedToken);

        if (cancelled) {
          return;
        }

        const expired =
          serverCart.status !== "OPEN" ||
          new Date(serverCart.expiresAt).getTime() <= Date.now();

        if (expired) {
          window.localStorage.removeItem(storageKey);

          setCartToken(null);
          setCart({});

          return;
        }

        setCartToken(storedToken);
        applyServerCart(serverCart);
      } catch (error) {
        if (cancelled) {
          return;
        }

        const message = getErrorMessage(error);

        if (message === "Cart not found") {
          window.localStorage.removeItem(storageKey);

          setCartToken(null);
          setCart({});
        } else {
          setCartToken(storedToken);

          setCartError(`No se pudo recuperar el carrito: ${message}`);
        }
      } finally {
        if (!cancelled) {
          setCartBusy(false);
          setCartReady(true);
        }
      }
    }

    void restoreCart();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- same dependency as before the move: the storage key
  }, [storageKey]);


  function canChangeCart() { return cartReady && !draftRestoring && !cartLoading && !cartUncertain && !orderBusy; }

  async function refreshCartAfterError() {
    if (cartLoading || cartActions.isBusy()) return;
    setCartBusy(true);
    try {
      if (cartTokenRef.current) await syncCart(cartTokenRef.current);
      setCartUncertain(false); setCartError(null); setAddFailure(null); cartActions.resume();
    } catch (error) { setCartError('No se pudo actualizar el pedido: ' + getErrorMessage(error)); }
    finally { setCartBusy(false); }
  }

  function addProduct(product: Product, rice: IncludedRice = '') {
    if (canChangeCart()) enqueueAdd(product, rice);
  }

  function enqueueAdd(product: Product, rice: IncludedRice = '') {
    const accepted = cartActions.enqueue(cartLineKey(product.id, rice), 'add', async () => {
      try {
        const token = await ensureCartToken();
        try { await addCartItem(token, product.id, 1, rice); }
        catch (error) {
          const left = catalog.tenant.storeLayout === 'COLECCION' || catalog.tenant.storeLayout === 'ESCAPARATE' ? unitsLeft(error) : null;
          if (left === null) throw error;
          // The API refused it because of the stock: nothing changed, so the order is still certain.
          setStockLimits((known) => ({ ...known, [product.id]: left }));
          setAddFailure({ id: product.id, soldOut: true });
          setCartError(getErrorMessage(error)); // the order's own panel shows it too
        }
        await syncCart(token);
      } catch (error) { setAddFailure({ id: product.id, soldOut: false }); throw error; }
    });
    if (accepted) { setCartError(null); setAddFailure(null); }
  }

  /** After a failed add: reads the order first and adds again only if the product did not get in. */
  async function retryAdd(product: Product) {
    if (cartLoading || cartActions.isBusy()) return;
    const before = cartSnapshot.current[product.id]?.quantity ?? 0;
    setCartBusy(true);
    try {
      if (cartTokenRef.current) await syncCart(cartTokenRef.current);
      setCartUncertain(false); setCartError(null); setAddFailure(null); cartActions.resume();
      if ((cartSnapshot.current[product.id]?.quantity ?? 0) <= before) enqueueAdd(product);
    } catch (error) { setCartError('No se pudo actualizar el pedido: ' + getErrorMessage(error)); }
    finally { setCartBusy(false); }
  }

  function decreaseProduct(productId: string) {
    if (!canChangeCart()) return;
    const accepted = cartActions.enqueue(productId, 'decrease', async () => {
      const existing = cartSnapshot.current[productId], token = cartTokenRef.current;
      if (!existing || !token) return;
      if (existing.quantity <= 1) await removeCartItem(token, existing.product.baseProductId ?? productId, existing.product.riceChoice);
      else await updateCartItem(token, existing.product.baseProductId ?? productId, existing.quantity - 1, existing.product.riceChoice);
      await syncCart(token);
    });
    if (accepted) setCartError(null);
  }

  function removeProduct(productId: string) {
    if (!canChangeCart()) return;
    const accepted = cartActions.enqueue(productId, 'remove', async () => {
      const item = cartSnapshot.current[productId], token = cartTokenRef.current;
      if (!item || !token) return;
      await removeCartItem(token, item.product.baseProductId ?? productId, item.product.riceChoice);
      await syncCart(token);
    });
    if (accepted) setCartError(null);
  }

  return {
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
  };
}
