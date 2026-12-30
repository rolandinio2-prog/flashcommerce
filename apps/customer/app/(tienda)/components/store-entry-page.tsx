import { redirect } from 'next/navigation';
import PublicEntryView from './public-entry-view';
import StayHere from './stay-here';
import { resolvePublicEntry } from '../../../lib/public-entry';
import type { EntryQuery } from '../../../lib/entry-types';
import { keepToThisStore, withQuery } from '../../../lib/store-address';
import { storePath } from '../../../lib/store-wording';

/**
 * Shared by /menu/… (restaurants) and /tienda/… (every other business): both show the same store.
 * A store opened under the other prefix moves to its own one, keeping the query (table QR, product, reservation),
 * so printed QR codes and links shared before /tienda existed keep working.
 */
export default async function StoreEntryPage({ route, params, searchParams }: {
  route: 'menu' | 'tienda';
  params: { tenant: string; branch?: string };
  searchParams: EntryQuery;
}) {
  await keepToThisStore(params.tenant, withQuery(`/${route}/${[params.tenant, params.branch].filter((c) => c !== undefined).map((c) => encodeURIComponent(c)).join('/')}`, searchParams));
  const result = await resolvePublicEntry(searchParams, params);
  // With a single branch there is nothing to choose, like at the store's bare address.
  if (result.kind === 'branches' && result.directory.branches.length === 1) {
    const { tenant, branches } = result.directory;
    redirect(withQuery(`/${route}/${encodeURIComponent(tenant.code)}/${encodeURIComponent(branches[0].code)}`, searchParams));
  }
  if (result.kind === 'catalog') {
    const category = (result.catalog.tenant as { businessCategory?: string | null }).businessCategory;
    const own = storePath(category, result.catalog.tenant.code, result.catalog.branch.code);
    if (!own.startsWith(`/${route}/`)) {
      redirect(withQuery(own, searchParams));
    }
  }
  return <>
    {(result.kind === 'catalog' || result.kind === 'branches') && <StayHere />}
    <PublicEntryView result={result} basePath={`/${route}`} />
  </>;
}
