import { useEffect, useSyncExternalStore } from "react";
import { apiRequest } from "./flash-api";

/**
 * CRM stage 2 (design/crm/PLAN.md): the unticked checkout box «Quiero recibir promociones de {tienda} por
 * WhatsApp.». Shared by the checkout panel and the order submission, like ship-choice.
 * `enabled` comes from the API: off until FastPay's promotions number works, so the box never shows a
 * promise («respondiendo BAJA») the code does not keep.
 */
interface State {
  enabled: boolean;
  accepted: boolean;
}

let state: State = { enabled: false, accepted: false };
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export const getStorePromotions = () => state;
export const setStorePromotionsAccepted = (accepted: boolean) => set({ accepted });

export function loadPromotionsStatus(): Promise<void> {
  loading ??= apiRequest<{ enabled: boolean }>("/api/v1/promotions/status").then(
    (r) => set({ enabled: r.enabled === true }),
    () => { loading = null; },
  );
  return loading;
}

export function useStorePromotions(): State {
  useEffect(() => { void loadPromotionsStatus(); }, []);
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => state,
    () => state,
  );
}
