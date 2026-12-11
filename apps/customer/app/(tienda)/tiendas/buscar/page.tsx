import MarketplaceBrowse from '../../components/marketplace-browse';
import { RUBROS, rubroFromSlug } from '../../components/marketplace-rubros';

export const dynamic = 'force-dynamic';

type Params = { q?: string | string[]; rubro?: string | string[] };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

export async function generateMetadata({ searchParams }: { searchParams: Promise<Params> }) {
  const rubro = rubroFromSlug(one((await searchParams).rubro));
  return { title: `${rubro ? RUBROS[rubro].label : 'Buscar'} | FastPay`, robots: { index: false, follow: false } };
}

/** M2: a rubro's products, or a search across every FastPay store. */
export default async function BrowsePage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const query = one(params.q).trim().replace(/\s+/g, ' ').slice(0, 60);
  const rubro = rubroFromSlug(one(params.rubro));
  return <MarketplaceBrowse key={`${rubro}-${query}`} query={query} rubro={rubro} />;
}
