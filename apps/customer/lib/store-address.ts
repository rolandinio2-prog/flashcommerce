import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';

import type { EntryQuery } from './entry-types';
import { readStoreAddress, resolveStorefront } from './public-entry';
import { STAY_COOKIE } from './stay-here';
import { customStoreHost, fastPayOrigin, isStoreHost, storeOrigin, storeSubdomainFromHost } from './store-host';

/** M7: the list of stores lives in FastPay, not in a store's own address. */
export async function leaveStoreAddress() {
  const host = (await headers()).get('host');
  if (isStoreHost(host)) redirect(`${fastPayOrigin(host)}/tiendas`);
}

/** The store changed its subdomain: the previous one (printed QR codes, shared links) moves to the current one. */
export function moveToCurrentAddress(host: string | null, opened: string | null, current: string | null | undefined, path: string) {
  const origin = opened && current && current !== opened ? storeOrigin(current, host) : null;
  if (origin) redirect(`${origin}${path}`);
}

export function withQuery(path: string, query: EntryQuery) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) for (const v of [value].flat()) if (v !== undefined) search.append(key, v);
  return search.size ? `${path}?${search}` : path;
}

/**
 * Links and QR codes made before every store had its own address open there now. Only for who arrives from outside:
 * the cart, the orders and the sign-in live in the browser per address, so who is already buying in FastPay stays,
 * and so does the installed app.
 */
async function openAtOwnAddress(host: string | null, tenant: string, path: string) {
  const h = await headers();
  const site = h.get('sec-fetch-site');
  // Browsers that do not say it (Safari before 16.4) still tell the previous page.
  if (site ? site === 'same-origin' : h.get('referer')?.split('/')[2] === host) return;
  if ((await cookies()).has(STAY_COOKIE)) return;
  // Outside the platform domain (local, tests) the store opens by its path.
  if (!storeOrigin('x', host)) return;
  const address = await readStoreAddress(tenant);
  const custom = customStoreHost(address?.customHost);
  const origin = custom ? `https://${custom}` : storeOrigin(address?.subdomain, host);
  if (origin) redirect(`${origin}${path}`);
}

/** M7: each store opens at its own address, and that address shows only that store; another one opens in FastPay. */
export async function keepToThisStore(tenant: string, path: string) {
  const host = (await headers()).get('host');
  const subdomain = storeSubdomainFromHost(host);
  const custom = subdomain ? null : customStoreHost(host);
  if (!subdomain && !custom) return openAtOwnAddress(host, tenant, path);
  const owner = subdomain ? await resolveStorefront(subdomain) : await resolveStorefront(custom!, 'host');
  // Unknown owner or the API is down: the page itself tells what happens.
  if (!owner || owner === 'temporary') return;
  if (owner.tenant.toUpperCase() === tenant.toUpperCase()) return moveToCurrentAddress(host, subdomain, owner.subdomain, path);
  redirect(`${fastPayOrigin(host)}${path}`);
}
