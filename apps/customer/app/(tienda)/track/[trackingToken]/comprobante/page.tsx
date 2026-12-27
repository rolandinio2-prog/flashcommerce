import type { Metadata } from "next";

import ReceiptPageClient from "./receipt-page-client";

export const metadata: Metadata = {
  title: "Comprobante de venta | FastPay",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function OrderReceiptPage({ params }: { params: Promise<{ trackingToken: string }> }) {
  const { trackingToken } = await params;
  return <ReceiptPageClient trackingToken={trackingToken} />;
}
