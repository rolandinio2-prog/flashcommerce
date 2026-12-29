import { redirect } from 'next/navigation';

/** M7: orders belong to each store («Mis pedidos» there). Links saved before still open FastPay. */
export default function Page() {
  redirect('/tiendas');
}
