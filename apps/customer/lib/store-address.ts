import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { resolveStorefront } from './public-entry';
import { customStoreHost, fastPayOrigin, isStoreHost, storeSubdomainFromHost } from './store-host';

/** M7: the list of stores lives in FastPay, not in a store's own address. */
export async function leaveStoreAddress() {
  const host = (await headers()).get('host');
  if (isStoreHost(host)) redirect(`${fastPayOrigin(host)}/tiendas`);
}

/** M7: a store's own address shows only that store; the path of another one opens in FastPay. */
export async function keepToThisStore(tenant: string, path: string) {
  const host = (await headers()).get('host');
  const subdomain = storeSubdomainFromHost(host);
  const custom = subdomain ? null : customStoreHost(host);
  if (!subdomain && !custom) return;
  const owner = subdomain ? await resolveStorefront(subdomain) : await resolveStorefront(custom!, 'host');
  // Unknown owner or the API is down: the page itself tells what happens.
  if (!owner || owner === 'temporary' || owner.tenant.toUpperCase() === tenant.toUpperCase()) return;
  redirect(`${fastPayOrigin(host)}${path}`);
}
