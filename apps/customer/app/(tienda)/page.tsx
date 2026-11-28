import { headers } from 'next/headers';

import PublicEntryView from './components/public-entry-view';
import { resolvePublicEntry, resolveStorefront } from '../../lib/public-entry';
import type { EntryQuery } from '../../lib/entry-types';
import { storeSubdomainFromHost } from '../../lib/store-host';
export const dynamic = 'force-dynamic';
export const metadata = {title: 'Haz tu pedido | FlashCommerce', robots: {index: false, follow: false}};
export default async function Home({searchParams}: {searchParams: Promise<EntryQuery>}) {
  const query = await searchParams;
  // R4d: a business store opened at <subdomain>.fastpay.com.bo shows that business.
  const subdomain = storeSubdomainFromHost((await headers()).get('host'));
  if (subdomain && query.tableContext === undefined) {
    const store = await resolveStorefront(subdomain);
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
