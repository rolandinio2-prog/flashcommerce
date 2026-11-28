import LiveClient from "../../../components/live-client";

export const dynamic = "force-dynamic";
export const metadata = { title: "En vivo | FlashCommerce", robots: { index: false, follow: false } };

export default async function LivePage({ params }: { params: Promise<{ tenant: string; branch: string }> }) {
  const { tenant, branch } = await params;
  return <LiveClient tenant={tenant} branch={branch} />;
}
