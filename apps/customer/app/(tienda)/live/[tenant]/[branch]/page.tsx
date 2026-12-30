import LiveClient from "../../../components/live-client";
import StayHere from "../../../components/stay-here";
import type { EntryQuery } from "../../../../../lib/entry-types";
import { keepToThisStore, withQuery } from "../../../../../lib/store-address";

export const dynamic = "force-dynamic";
export const metadata = { title: "En vivo | FlashCommerce", robots: { index: false, follow: false } };

export default async function LivePage({ params, searchParams }: { params: Promise<{ tenant: string; branch: string }>; searchParams: Promise<EntryQuery> }) {
  const { tenant, branch } = await params;
  await keepToThisStore(tenant, withQuery(`/live/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`, await searchParams));
  return <><StayHere /><LiveClient tenant={tenant} branch={branch} /></>;
}
