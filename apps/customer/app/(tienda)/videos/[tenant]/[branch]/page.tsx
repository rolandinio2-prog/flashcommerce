import VideosFeed from "../../../components/videos-feed";
import { keepToThisStore } from "../../../../../lib/store-address";

export const dynamic = "force-dynamic";
export const metadata = { title: "Videos | FlashCommerce" };

export default async function VideosPage({ params }: { params: Promise<{ tenant: string; branch: string }> }) {
  const { tenant, branch } = await params;
  await keepToThisStore(tenant, `/videos/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`);
  return <VideosFeed tenant={tenant} branch={branch} />;
}
