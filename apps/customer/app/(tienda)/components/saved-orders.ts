'use client';

import { useCallback, useEffect, useState } from 'react';

import { FlashApiError, getOrderTracking, type CreatedOrder, type FlashOrderStatus } from '../../../lib/flash-api';

/* The orders this browser placed, across every store: one reader for the app's «Pedidos» tab and the
   marketplace page «Mis pedidos». Each store writes its own list (use-order-vault.ts). */

const PREFIX = 'flashcommerce.orderVault:v1:';
/** Only the latest orders are asked to the API; older ones keep what was saved. */
const REFRESH = 20;
/** Coming back to the window reads again, at most once in this time. */
const FOCUS_MS = 15_000;
export const isFinished = (o: SavedOrder) => o.status === 'COMPLETED' || o.status === 'CANCELLED';

export type SavedOrder = {
  trackingToken: string; orderNumber: string; status: string; total: number; currency: string;
  createdAt: string; tenant: string; tenantName?: string;
  /** The API no longer has this order. */
  missing?: boolean;
};

export const ORDER_STATUS_LABEL: Record<FlashOrderStatus, string> = {
  PENDING: 'Por confirmar', CONFIRMED: 'Confirmado', PREPARING: 'Preparando', READY: 'Listo',
  COMPLETED: 'Entregado', CANCELLED: 'Cancelado',
};
export const orderLabel = (o: SavedOrder) =>
  o.missing ? 'No disponible' : ORDER_STATUS_LABEL[o.status as FlashOrderStatus] ?? 'En curso';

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

/** Keeps the fresh status for the next visit, also for the store's own list. */
function saveFresh(fresh: Map<string, CreatedOrder>) {
  for (const key of vaultKeys()) {
    let changed = false;
    const list = readVault(key).map((e) => {
      const o = fresh.get(String(e.trackingToken));
      if (!o || (e.status === o.status && e.paymentStatus === o.paymentStatus && e.total === o.totals.total)) return e;
      changed = true;
      return { ...e, status: o.status, paymentStatus: o.paymentStatus, total: o.totals.total };
    });
    if (!changed) continue;
    try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* full or unavailable: the screen still shows it */ }
  }
}

/**
 * Saved orders with their current status, read again when the window gets the focus. `failed` means the
 * connection or the API failed; an order the API no longer has is `missing`, not a failure.
 * `onlyOpen` (the app's home) asks only for the orders that can still change.
 */
export function useSavedOrders({ onlyOpen = false }: { onlyOpen?: boolean } = {}) {
  const [orders, setOrders] = useState<SavedOrder[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [checkedAt, setCheckedAt] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => { setFailed(false); setAttempt((n) => n + 1); }, []);

  useEffect(() => {
    const controller = new AbortController();
    const saved = readSavedOrders();
    const known = new Set(saved.map((o) => o.trackingToken));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount (browser-only; SSR-safe)
    setOrders((current) => {
      const before = new Map((current ?? []).filter((o) => known.has(o.trackingToken)).map((o) => [o.trackingToken, o]));
      return saved.map((o) => ({ ...o, tenantName: before.get(o.trackingToken)?.tenantName, missing: before.get(o.trackingToken)?.missing }));
    });
    setCheckedAt(Date.now());
    const latest = saved.filter((o) => !onlyOpen || !isFinished(o)).slice(0, REFRESH);
    void Promise.allSettled(latest.map((o) => getOrderTracking(o.trackingToken, controller.signal))).then((results) => {
      if (controller.signal.aborted) return;
      const fresh = new Map<string, CreatedOrder>();
      const missing = new Set<string>();
      let broken = false;
      results.forEach((r, i) => {
        const token = latest[i].trackingToken;
        if (r.status === 'fulfilled') fresh.set(token, r.value);
        else if (r.reason instanceof FlashApiError && r.reason.status === 404) missing.add(token);
        else broken = true;
      });
      setFailed(broken);
      saveFresh(fresh);
      setOrders((current) => (current ?? []).map((o) => {
        const r = fresh.get(o.trackingToken);
        if (r) return { ...o, status: r.status, total: r.totals.total, tenantName: r.tenant.name ?? o.tenantName, missing: false };
        return missing.has(o.trackingToken) ? { ...o, missing: true } : o;
      }));
    });
    return () => controller.abort();
  }, [attempt, onlyOpen]);

  useEffect(() => {
    let last = Date.now();
    const onFocus = () => {
      if (Date.now() - last < FOCUS_MS) return;
      last = Date.now();
      setAttempt((n) => n + 1);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  return { orders, failed, checkedAt, retry };
}
