import { headers } from 'next/headers';

import PublicEntryView from './components/public-entry-view';
import StoreDirectory from './components/store-directory';
import { resolvePublicEntry, resolveStorefront } from '../../lib/public-entry';
import type { EntryQuery } from '../../lib/entry-types';
import { moveToCurrentAddress } from '../../lib/store-address';
import { customStoreHost, storeSubdomainFromHost } from '../../lib/store-host';
export const dynamic = 'force-dynamic';
const isGeneric = (q: EntryQuery) => q.tenant === undefined && q.branch === undefined && q.tableContext === undefined;
export async function generateMetadata({searchParams}: {searchParams: Promise<EntryQuery>}) {
  const host = (await headers()).get('host');
  const store = storeSubdomainFromHost(host) || customStoreHost(host);
  // The FastPay home (www) is the marketplace: every store, searchable, live now.
  if (!store && isGeneric(await searchParams))
    return {title: 'FastPay | Compra en las tiendas de Santa Cruz', description: 'Tiendas, productos y vivos de Santa Cruz en un solo lugar. Paga con QR y recibe en tu casa.'};
  return {title: 'Haz tu pedido | FlashCommerce', robots: {index: false, follow: false}};
}
export default async function Home({searchParams}: {searchParams: Promise<EntryQuery>}) {
  const query = await searchParams;
  // R4d: a business store opened at <subdomain>.fastpay.com.bo shows that business.
  const host = (await headers()).get('host');
  const subdomain = storeSubdomainFromHost(host);
  // A business's own domain (tienda.minegocio.com) works the same way.
  const custom = subdomain ? null : customStoreHost(host);
  if (subdomain || custom) {
    const store = subdomain ? await resolveStorefront(subdomain) : await resolveStorefront(custom!, 'host');
    if (store === 'temporary') return <PublicEntryView result={{kind: 'temporary'}} />;
    if (!store) return <PublicEntryView result={{kind: 'unavailable'}} />;
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) for (const v of [value].flat()) if (v !== undefined) search.append(key, v);
    moveToCurrentAddress(host, subdomain, store.subdomain, search.size ? `/?${search}` : '/');
    // A table QR brings its own branch, and only opens a table of this business.
    return <PublicEntryView result={await resolvePublicEntry(query, query.tableContext === undefined ? store : {tenant: store.tenant})} />;
  }
  // The generic entry (www.fastpay.com.bo) is the marketplace home; store links (?tenant=&branch=)
  // and table QR codes keep opening their store.
  if (isGeneric(query)) return <StoreDirectory />;
  return <PublicEntryView result={await resolvePublicEntry(query)} />;
}
