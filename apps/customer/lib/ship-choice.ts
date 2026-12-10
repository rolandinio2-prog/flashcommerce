import { useSyncExternalStore } from "react";
import type { ShippingCity } from "./flash-api";

/**
 * V5 «Otra ciudad» in the checkout: a TAKEAWAY order sent by courier. The mode selector, the checkout
 * panel and the order submission share this small store instead of threading it through every hook.
 */
export interface ShipChoice {
  active: boolean;
  city: string;
  document: string;
  /** The cities this store sends to (empty: it does not ship). */
  cities: ShippingCity[];
}

let state: ShipChoice = { active: false, city: "", document: "", cities: [] };
const listeners = new Set<() => void>();

export function getShipChoice(): ShipChoice {
  return state;
}
export function setShipChoice(patch: Partial<ShipChoice>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function useShipChoice(): ShipChoice {
  return useSyncExternalStore(subscribe, getShipChoice, getShipChoice);
}

/** Bolivian ID card as the API accepts it: 5 to 10 digits, optional «-1B» and department. */
export function validShipDocument(v: string) {
  return /^\d{5,10}(-\d[A-Z])?( ?(LP|SC|CB|OR|PT|CH|TJ|BE|PD))?$/.test(v.trim().toUpperCase().replace(/\s+/g, " "));
}
