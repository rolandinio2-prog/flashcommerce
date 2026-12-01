import LiveQr from "../../../../components/live-qr";

export const dynamic = "force-dynamic";
export const metadata = { title: "QR del vivo | FlashCommerce", robots: { index: false, follow: false } };

/** Live Social: a big QR to show on screen during the live (OBS browser source or a second phone). */
export default async function LiveQrPage({ params }: { params: Promise<{ tenant: string; branch: string }> }) {
  const { tenant, branch } = await params;
  return <LiveQr tenant={tenant} branch={branch} />;
}
