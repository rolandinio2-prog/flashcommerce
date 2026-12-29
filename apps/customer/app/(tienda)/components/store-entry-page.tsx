import { redirect } from 'next/navigation';
import PublicEntryView from './public-entry-view';
import { resolvePublicEntry } from '../../../lib/public-entry';
import type { EntryQuery } from '../../../lib/entry-types';
import { keepToThisStore } from '../../../lib/store-address';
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
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, v);
  }
  const withQuery = (path: string) => (query.size ? `${path}?${query}` : path);
  await keepToThisStore(params.tenant, withQuery(`/${route}/${[params.tenant, params.branch].filter((c) => c !== undefined).map((c) => encodeURIComponent(c)).join('/')}`));
  const result = await resolvePublicEntry(searchParams, params);
  if (result.kind === 'catalog') {
    const category = (result.catalog.tenant as { businessCategory?: string | null }).businessCategory;
    const own = storePath(category, result.catalog.tenant.code, result.catalog.branch.code);
    if (!own.startsWith(`/${route}/`)) {
      redirect(withQuery(own));
    }
  }
  return <PublicEntryView result={result} basePath={`/${route}`} />;
}
