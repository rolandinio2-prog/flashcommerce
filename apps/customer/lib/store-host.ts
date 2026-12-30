/**
 * R4d: business store addresses. https://<sub>.fastpay.com.bo (production) and
 * https://<sub>-staging.fastpay.com.bo (staging). Mirrors apps/api/src/platform/store-domains.ts;
 * the API decides which business owns a subdomain.
 */
const BASE = (process.env.FLASH_STORE_BASE_DOMAIN ?? 'fastpay.com.bo').trim().toLowerCase();
const FORMAT = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;
// Platform hosts that are never a business store (they have their own nginx routes anyway).
const PLATFORM = new Set(['app', 'ops', 'admin', 'api', 'driver', 'q', 'realtime', 'staging', 'staging-driver', 'www']);

export function storeSubdomainFromHost(host: string | null | undefined): string | null {
  const h = (host ?? '').split(':')[0].trim().toLowerCase();
  const suffix = `.${BASE}`;
  if (!h.endsWith(suffix)) return null;
  const label = h.slice(0, -suffix.length).replace(/-staging$/, '');
  if (!FORMAT.test(label) || label.includes('--') || PLATFORM.has(label)) return null;
  return label;
}

/**
 * A business's own domain (e.g. tienda.boutiquelisbeth.com): any proper hostname outside the platform
 * domain. The API only answers for domains it has verified, so anything else shows "unavailable".
 */
export function customStoreHost(host: string | null | undefined): string | null {
  const h = (host ?? '').split(':')[0].trim().toLowerCase();
  if (!h || h === BASE || h.endsWith(`.${BASE}`) || h === 'localhost' || /^[0-9.]+$/.test(h) || h.includes('[')) return null;
  return /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h) ? h : null;
}

/** The public web home (www.<base>). There the marketplace lives at "/"; "/tiendas" is the app's start page. */
export function isWebHomeHost(host: string | null | undefined): boolean {
  return (host ?? '').split(':')[0].trim().toLowerCase() === `www.${BASE}`;
}

const isStaging = (h: string) => h === `staging.${BASE}` || h.endsWith(`-staging.${BASE}`);

/**
 * M7: the address of a store that has a subdomain, in the same environment as `host`.
 * Null outside the platform domain (local development, tests): there the store opens by its path.
 */
export function storeOrigin(subdomain: string | null | undefined, host: string | null | undefined): string | null {
  const h = (host ?? '').split(':')[0].trim().toLowerCase();
  if (!subdomain || !FORMAT.test(subdomain) || (h !== BASE && !h.endsWith(`.${BASE}`))) return null;
  return `https://${subdomain}${isStaging(h) ? '-staging' : ''}.${BASE}`;
}

/** M7: FastPay itself (every store), seen from a store's own address. */
export function fastPayOrigin(host: string | null | undefined): string {
  const h = (host ?? '').split(':')[0].trim().toLowerCase();
  return `https://${isStaging(h) ? 'staging' : 'app'}.${BASE}`;
}

/**
 * Where the installed app shows a link: FastPay's own address, whatever store address the link came with, because the
 * cart, the orders and the notices of the app are there. Null for a link of another site or environment.
 */
export function linkInApp(url: string, host: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const path = u.pathname + u.search + u.hash;
  const ours = (h: string) => h === BASE || h.endsWith(`.${BASE}`);
  if (ours(u.host) && ours(host) && isStaging(u.host) === isStaging(host)) return `${fastPayOrigin(host)}${path}`;
  return u.host === host ? `${u.origin}${path}` : null;
}

/** The host belongs to one store: its subdomain or its own domain. */
export function isStoreHost(host: string | null | undefined): boolean {
  return Boolean(storeSubdomainFromHost(host) || customStoreHost(host));
}
