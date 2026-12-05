"use client";
import { useEffect, useState } from "react";

import {
  getOrderTracking,
  type CreatedOrder,
  type FlashOrderType,
  type OrderPaymentStatus,
} from "../../../lib/flash-api";

/** One order saved in "Mis pedidos" on this phone (localStorage). */
export interface CustomerOrderVaultEntry {
  trackingToken: string;
  orderNumber: string;
  orderGroup?: string | null;
  orderType: FlashOrderType;
  tableCode: string | null;
  status: CreatedOrder["status"];
  paymentStatus: OrderPaymentStatus;
  currency: string;
  total: number;
  createdAt: string;
  savedAt: string;
}

export function buildOrderVaultEntry(
  order: CreatedOrder,
  savedAt?: string,
): CustomerOrderVaultEntry {
  return {
    trackingToken: order.trackingToken,
    orderNumber: order.orderNumber,
    orderGroup: order.orderGroup,
    orderType: order.orderType,
    tableCode: order.fulfillment.tableCode ?? null,
    status: order.status,
    paymentStatus: order.paymentStatus,
    currency: order.currency,
    total: order.totals.total,
    createdAt: order.createdAt,
    savedAt: savedAt ?? new Date().toISOString(),
  };
}

/**
 * "Mis pedidos" storage for one branch: the saved orders, the dialog state and the
 * localStorage reads/writes. Moved unchanged out of FlashMenuClient (composition phase 1).
 */
export function useOrderVault(tenantCode: string, branchCode: string) {
  const [orderVault, setOrderVault] = useState<CustomerOrderVaultEntry[]>([]);
  const [orderVaultOpen, setOrderVaultOpen] = useState(false);
  const [orderVaultBusy, setOrderVaultBusy] = useState(false);
  const [orderVaultError, setOrderVaultError] = useState<string | null>(null);

  const orderVaultStorageKey =
    `flashcommerce.orderVault:v1:${tenantCode}:${branchCode}`;

  function readOrderVault(): CustomerOrderVaultEntry[] {
    const rawVault = window.localStorage.getItem(orderVaultStorageKey);

    if (!rawVault) {
      return [];
    }

    try {
      const parsed = JSON.parse(rawVault);

      if (!Array.isArray(parsed)) {
        return [];
      }

      return parsed
        .filter((entry): entry is CustomerOrderVaultEntry => {
          return Boolean(
            entry &&
              typeof entry === "object" &&
              typeof entry.trackingToken === "string" &&
              entry.trackingToken.length > 0 &&
              typeof entry.orderNumber === "string" &&
              typeof entry.orderType === "string" &&
              typeof entry.status === "string" &&
              typeof entry.paymentStatus === "string" &&
              typeof entry.currency === "string" &&
              typeof entry.total === "number" &&
              Number.isFinite(entry.total) &&
              typeof entry.createdAt === "string" &&
              typeof entry.savedAt === "string",
          );
        });
    } catch {
      return [];
    }
  }

  function writeOrderVault(entries: CustomerOrderVaultEntry[]): boolean {
    const deduplicated = Array.from(
      new Map(entries.map((entry) => [entry.trackingToken, entry])).values(),
    )
      .sort((left, right) => {
        const leftTime = new Date(left.createdAt || left.savedAt).getTime();
        const rightTime = new Date(right.createdAt || right.savedAt).getTime();

        return rightTime - leftTime;
      });

    setOrderVault(deduplicated);
    try {
      window.localStorage.setItem(
        orderVaultStorageKey,
        JSON.stringify(deduplicated),
      );

      setOrderVault(deduplicated);
      return true;
    } catch {
      setOrderVaultError(
        "No se pudo guardar Mis pedidos en este navegador.",
      );
      return false;
    }
  }

  function upsertOrderVaultOrder(order: CreatedOrder) {
    if (
      typeof order.trackingToken !== "string" ||
      order.trackingToken.length === 0
    ) {
      return;
    }

    const current = readOrderVault();
    const existing = current.find(
      (entry) => entry.trackingToken === order.trackingToken,
    );

    const nextEntry = buildOrderVaultEntry(order, existing?.savedAt);

    const changed =
      !existing ||
      existing.orderNumber !== nextEntry.orderNumber ||
      existing.orderGroup !== nextEntry.orderGroup ||
      existing.orderType !== nextEntry.orderType ||
      existing.tableCode !== nextEntry.tableCode ||
      existing.status !== nextEntry.status ||
      existing.paymentStatus !== nextEntry.paymentStatus ||
      existing.currency !== nextEntry.currency ||
      existing.total !== nextEntry.total ||
      existing.createdAt !== nextEntry.createdAt;

    if (!changed) {
      if (orderVault.length === 0 && current.length > 0) {
        setOrderVault(current);
      }

      return;
    }

    writeOrderVault([
      nextEntry,
      ...current.filter(
        (entry) => entry.trackingToken !== order.trackingToken,
      ),
    ]);
  }

  function removeOrderVaultEntry(trackingToken: string) {
    const current = readOrderVault();

    writeOrderVault(
      current.filter((entry) => entry.trackingToken !== trackingToken),
    );
  }

  async function refreshOrderVault() {
    const current = readOrderVault();

    setOrderVault(current);
    setOrderVaultBusy(true);
    setOrderVaultError(null);

    try {
      const refreshed: CustomerOrderVaultEntry[] = [];

      for (const entry of current) {
        try {
          const order = await getOrderTracking(entry.trackingToken);

          if (
            order.tenant.code === tenantCode &&
            order.branch.code === branchCode
          ) {
            refreshed.push(buildOrderVaultEntry(order, entry.savedAt));
          } else {
            refreshed.push(entry);
          }
        } catch {
          // Un fallo temporal nunca destruye un acceso local guardado.
          refreshed.push(entry);
        }
      }

      writeOrderVault([...readOrderVault(), ...refreshed]);
    } finally {
      setOrderVaultBusy(false);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads "Mis pedidos" from localStorage after mount (browser-only; SSR-safe)
    setOrderVault(readOrderVault());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- same dependency as before the move: the storage key
  }, [orderVaultStorageKey]);

  return {
    orderVault,
    orderVaultOpen,
    setOrderVaultOpen,
    orderVaultBusy,
    setOrderVaultBusy,
    orderVaultError,
    setOrderVaultError,
    orderVaultStorageKey,
    readOrderVault,
    writeOrderVault,
    upsertOrderVaultOrder,
    removeOrderVaultEntry,
    refreshOrderVault,
  };
}
