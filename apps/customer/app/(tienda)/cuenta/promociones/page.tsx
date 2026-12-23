import type { Metadata } from "next";

import { PromotionsPage } from "../../components/account-pages";

export const metadata: Metadata = { title: "Promociones | FastPay", robots: { index: false, follow: false } };

export default function Page() {
  return <PromotionsPage />;
}
