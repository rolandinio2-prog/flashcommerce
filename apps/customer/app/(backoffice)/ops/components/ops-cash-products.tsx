import type { OperationalOrder } from '../../../../lib/flash-api';
import { formatMoney } from '../../../../lib/money';
export default function OpsCashProducts({order}: {order: OperationalOrder}) {
  return <section aria-label="Productos del pedido" className="mt-4 space-y-3">
    {order.items.length === 0 ? <p role="alert">No se pudo obtener el detalle. Actualiza el pedido antes de cobrar.</p> :
      <ul className="divide-y divide-[var(--linea,#E2E4E9)]">{order.items.map((item, index) =>
        <li key={`${item.productId ?? 'historical'}-${index}`} className="flex flex-wrap items-start justify-between gap-2 py-3">
          <div className="min-w-0 flex-1 break-words"><p className="font-semibold">{item.quantity} {item.name}</p></div>
          <strong className="tabular-nums">{formatMoney(item.lineTotal, order.currency)}</strong>
        </li>)}</ul>}
  </section>;
}
