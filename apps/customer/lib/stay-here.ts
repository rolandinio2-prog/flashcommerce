/** While it is set, a store opened by its FastPay path does not move to its own address (see store-address.ts). */
export const STAY_COOKIE = 'fastpay_stay';

/** `path`: what stays here. A day covers a purchase, coming back from Google or Apple, and reloading the page. */
export function stayHere(path: string) {
  document.cookie = `${STAY_COOKIE}=1; Path=${path}; Max-Age=86400; SameSite=Lax${window.location.protocol === 'https:' ? '; Secure' : ''}`;
}
