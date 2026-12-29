import { leaveStoreAddress } from '../../../lib/store-address';

/** Opened at a store's own address («Volver a FastPay»), these pages continue in FastPay. */
export default async function StoresLayout({ children }: { children: React.ReactNode }) {
  await leaveStoreAddress();
  return children;
}
