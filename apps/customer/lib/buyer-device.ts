import { DRAFT_PREFIX } from "./checkout-draft";

/* What this browser remembers about the buyer to fill in forms. */
export const PERSON_KEY = "fp-live-person";
export const SAVED_CI_KEY = "fp-ship-ci";

/** Name, phone, document and unfinished orders. «Mis pedidos» stays: it holds no personal data. */
export function forgetBuyer() {
  try {
    for (const key of Object.keys(window.localStorage))
      if (key === PERSON_KEY || key === SAVED_CI_KEY || key.startsWith(DRAFT_PREFIX)) window.localStorage.removeItem(key);
  } catch { /* Storage blocked: there is nothing saved. */ }
}
