'use client';

import type { FlashOrderStatus } from '../../../lib/flash-api';

/* The orders this browser placed, for a store's chat. Each store writes its own list (use-order-vault.ts). */

const PREFIX = 'flashcommerce.orderVault:v1:';

export type SavedOrder = {
  trackingToken: string; orderNumber: string; status: string; total: number; currency: string;
  createdAt: string; tenant: string;
};

export const ORDER_STATUS_LABEL: Record<FlashOrderStatus, string> = {
  PENDING: 'Por confirmar', CONFIRMED: 'Confirmado', PREPARING: 'Preparando', READY: 'Listo',
  COMPLETED: 'Entregado', CANCELLED: 'Cancelado',
};

const vaultKeys = () => {
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '').filter((k) => k.startsWith(PREFIX));
  } catch {
    return []; // storage unavailable: no saved orders here
  }
};
/** One store's list; a damaged one counts as empty and does not hide the others. */
const readVault = (key: string): Record<string, unknown>[] => {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object') : [];
  } catch {
    return [];
  }
};

/** Newest first, each order once. */
export function readSavedOrders(): SavedOrder[] {
  const unique = new Map<string, SavedOrder>();
  for (const key of vaultKeys()) {
    const tenant = key.slice(PREFIX.length).split(':')[0] ?? '';
    for (const e of readVault(key)) {
      if (typeof e.trackingToken !== 'string' || typeof e.orderNumber !== 'string' || typeof e.createdAt !== 'string') continue;
      unique.set(e.trackingToken, {
        trackingToken: e.trackingToken, orderNumber: e.orderNumber, createdAt: e.createdAt, tenant,
        status: String(e.status ?? ''), total: Number(e.total ?? 0), currency: String(e.currency ?? 'BOB'),
      });
    }
  }
  return [...unique.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
