import { MarketplaceOrders } from '../../components/marketplace-pages';

export const metadata = { title: 'Mis pedidos | FastPay', robots: { index: false, follow: false } };

export default function Page() {
  return <MarketplaceOrders />;
}
