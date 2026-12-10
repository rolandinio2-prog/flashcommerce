import StoreEntryPage from '../../../components/store-entry-page';
import type { EntryQuery } from '../../../../../lib/entry-types';
export const dynamic = 'force-dynamic';
export const metadata = {title: 'Haz tu pedido | FlashCommerce', robots: {index: false, follow: false}};
export default async function BranchPage({params,searchParams}: {params: Promise<{tenant:string;branch:string}>;searchParams:Promise<EntryQuery>}) {
  return <StoreEntryPage route="tienda" params={await params} searchParams={await searchParams} />;
}
