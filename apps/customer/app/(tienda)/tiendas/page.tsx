import { headers } from 'next/headers';
import { permanentRedirect } from 'next/navigation';

import StoreDirectory from '../components/store-directory';
import { isWebHomeHost } from '../../../lib/store-host';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Tiendas | FastPay', robots: { index: false, follow: false } };

/**
 * Etapa 3: the customer app home — every FastPay store, search across them, live now.
 * On www the same page is the home ("/"), so "/tiendas" sends there to keep one address.
 */
export default async function StoresPage() {
  if (isWebHomeHost((await headers()).get('host'))) permanentRedirect('/');
  return <StoreDirectory />;
}
