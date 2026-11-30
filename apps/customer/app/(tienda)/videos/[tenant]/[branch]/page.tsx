import VideosFeed from "../../../components/videos-feed";

export const dynamic = "force-dynamic";
export const metadata = { title: "Videos | FlashCommerce" };

export default async function VideosPage({ params }: { params: Promise<{ tenant: string; branch: string }> }) {
  const { tenant, branch } = await params;
  return <VideosFeed tenant={tenant} branch={branch} />;
}
