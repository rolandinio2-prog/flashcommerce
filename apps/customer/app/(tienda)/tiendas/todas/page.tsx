import { MarketplaceStores } from '../../components/marketplace-pages';
import { rubroFromSlug } from '../../components/marketplace-rubros';

export const metadata = { title: 'Tiendas | FastPay', robots: { index: false, follow: false } };

/** `?rubro=ropa` opens the list on that rubro; an unknown one shows every store. */
export default async function Page({ searchParams }: { searchParams: Promise<{ rubro?: string | string[] }> }) {
  const { rubro } = await searchParams;
  const initial = rubroFromSlug(Array.isArray(rubro) ? rubro[0] : rubro);
  return <MarketplaceStores key={initial ?? 'all'} initialRubro={initial} />;
}
