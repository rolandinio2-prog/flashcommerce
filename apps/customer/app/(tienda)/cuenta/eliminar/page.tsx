import type { Metadata } from "next";

import { DeleteAccountPage } from "../../components/account-delete";

export const metadata: Metadata = { title: "Eliminar mi cuenta | FastPay", robots: { index: false, follow: false } };

export default function Page() {
  return <DeleteAccountPage />;
}
