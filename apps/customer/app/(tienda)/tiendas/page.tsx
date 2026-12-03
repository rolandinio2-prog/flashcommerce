import StoreDirectory from '../components/store-directory';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Tiendas | FastPay', robots: { index: false, follow: false } };

/** Etapa 3: the customer app home — every FastPay store, search across them, live now. */
export default function StoresPage() {
  return <StoreDirectory />;
}
