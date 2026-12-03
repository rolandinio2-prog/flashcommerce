'use client';

import { useEffect, useState } from 'react';

import { getPublicBranchServices, type BranchServiceKey } from '../../../lib/flash-api';

type Info = {
  available: Record<BranchServiceKey, boolean>;
  cashOnDelivery: boolean;
  delivery: { etaMin: number; etaMax: number; feeFrom: number | null; minimumOrder: number | null } | null;
  pickupMinutes: number | null;
};

const money = (v: number) => `Bs ${v.toLocaleString('es-BO', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

/**
 * What the customer needs to know before choosing products (audit mockup v2): whether the store takes
 * orders, delivery and pickup times, delivery fee and minimum, and how to pay. Refreshed every minute.
 */
export default function StoreInfoBar({ tenant, branch }: { tenant: string; branch: string }) {
  const [info, setInfo] = useState<Info | null>(null);

  useEffect(() => {
    let stopped = false;
    const controller = new AbortController();
    const load = () =>
      getPublicBranchServices(tenant, branch, controller.signal)
        .then((r) => {
          if (!stopped)
            setInfo({ available: r.available, cashOnDelivery: Boolean(r.cashOnDelivery), delivery: r.delivery ?? null, pickupMinutes: r.pickupMinutes ?? null });
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => { stopped = true; controller.abort(); window.clearInterval(timer); };
  }, [tenant, branch]);

  if (!info) return null;
  const open = info.available.ORDERING;
  const pickup = info.available.TAKEAWAY || info.available.PICKUP;
  const chip = 'inline-flex min-h-9 items-center rounded-full bg-zinc-100 px-3 py-1.5 font-semibold text-zinc-800';

  return (
    <ul className="mt-4 flex flex-wrap gap-2 text-sm" aria-label="Información de la tienda">
      <li className={`inline-flex min-h-9 items-center gap-2 rounded-full px-3 py-1.5 font-bold ${open ? 'bg-emerald-100 text-emerald-900' : 'bg-zinc-200 text-zinc-700'}`}>
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${open ? 'bg-emerald-600' : 'bg-zinc-500'}`} />
        {open ? 'Recibiendo pedidos' : 'No recibe pedidos por ahora'}
      </li>
      {open && info.available.DELIVERY && (
        <li className={chip}>Delivery{info.delivery ? ` · ${info.delivery.etaMin}–${info.delivery.etaMax} min` : ''}</li>
      )}
      {open && pickup && <li className={chip}>Retiro{info.pickupMinutes ? ` · ${info.pickupMinutes} min` : ''}</li>}
      {open && info.delivery && info.delivery.feeFrom !== null && (
        <li className={chip}>{info.delivery.feeFrom === 0 ? 'Envío gratis' : `Envío desde ${money(info.delivery.feeFrom)}`}</li>
      )}
      {open && info.delivery && info.delivery.minimumOrder ? <li className={chip}>Mín. {money(info.delivery.minimumOrder)}</li> : null}
      {open && <li className={chip}>{info.available.DELIVERY && info.cashOnDelivery ? 'QR o efectivo' : 'Pago QR'}</li>}
    </ul>
  );
}
