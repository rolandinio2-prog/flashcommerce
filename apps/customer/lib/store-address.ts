import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { resolveStorefront } from './public-entry';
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

/** M7: a store's own address shows only that store; the path of another one opens in FastPay. */
export async function keepToThisStore(tenant: string, path: string) {
  const host = (await headers()).get('host');
  const subdomain = storeSubdomainFromHost(host);
  const custom = subdomain ? null : customStoreHost(host);
  if (!subdomain && !custom) return;
  const owner = subdomain ? await resolveStorefront(subdomain) : await resolveStorefront(custom!, 'host');
  // Unknown owner or the API is down: the page itself tells what happens.
  if (!owner || owner === 'temporary') return;
  if (owner.tenant.toUpperCase() === tenant.toUpperCase()) return moveToCurrentAddress(host, subdomain, owner.subdomain, path);
  redirect(`${fastPayOrigin(host)}${path}`);
}
