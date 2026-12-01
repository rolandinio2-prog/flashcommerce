import { headers } from 'next/headers';

import PublicEntryView from './components/public-entry-view';
import { resolvePublicEntry, resolveStorefront } from '../../lib/public-entry';
import type { EntryQuery } from '../../lib/entry-types';
import { customStoreHost, storeSubdomainFromHost } from '../../lib/store-host';
export const dynamic = 'force-dynamic';
export const metadata = {title: 'Haz tu pedido | FlashCommerce', robots: {index: false, follow: false}};
export default async function Home({searchParams}: {searchParams: Promise<EntryQuery>}) {
  const query = await searchParams;
  // R4d: a business store opened at <subdomain>.fastpay.com.bo shows that business.
  const host = (await headers()).get('host');
  const subdomain = storeSubdomainFromHost(host);
  // A business's own domain (tienda.minegocio.com) works the same way.
  const custom = subdomain ? null : customStoreHost(host);
  if ((subdomain || custom) && query.tableContext === undefined) {
    const store = subdomain ? await resolveStorefront(subdomain) : await resolveStorefront(custom!, 'host');
    if (store === 'temporary') return <PublicEntryView result={{kind: 'temporary'}} />;
    if (!store) return <PublicEntryView result={{kind: 'unavailable'}} />;
    return <PublicEntryView result={await resolvePublicEntry(query, store)} />;
  }
  // Only a generic entry uses the default storefront; explicit QR contexts stay validated.
  const defaultStorefront = query.tenant === undefined &&
    query.branch === undefined && query.tableContext === undefined
      ? {tenant: 'POLLO001', branch: 'SUC001'}
      : undefined;
  return <PublicEntryView result={await resolvePublicEntry(query, defaultStorefront)} />;
}
