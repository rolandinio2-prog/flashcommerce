import type { Metadata } from "next";

import { SecurityPage } from "../../components/account-pages";

export const metadata: Metadata = { title: "Ingreso y seguridad | FastPay", robots: { index: false, follow: false } };

export default function Page() {
  return <SecurityPage />;
}
