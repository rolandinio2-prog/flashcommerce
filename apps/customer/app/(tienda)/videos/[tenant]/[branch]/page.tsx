import VideosFeed from "../../../components/videos-feed";
import StayHere from "../../../components/stay-here";
import type { EntryQuery } from "../../../../../lib/entry-types";
import { keepToThisStore, withQuery } from "../../../../../lib/store-address";

export const dynamic = "force-dynamic";
export const metadata = { title: "Videos | FlashCommerce" };

export default async function VideosPage({ params, searchParams }: { params: Promise<{ tenant: string; branch: string }>; searchParams: Promise<EntryQuery> }) {
  const { tenant, branch } = await params;
  await keepToThisStore(tenant, withQuery(`/videos/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`, await searchParams));
  return <><StayHere /><VideosFeed tenant={tenant} branch={branch} /></>;
}
