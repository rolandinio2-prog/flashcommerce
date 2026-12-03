'use client';

import { useEffect, useState } from 'react';

import { getPublicBranchServices, type BranchServiceKey } from '../../../lib/flash-api';

type Info = { available: Record<BranchServiceKey, boolean>; cashOnDelivery: boolean };

/**
 * What the customer needs to know before choosing products: whether the store is taking orders,
 * how it delivers and how it can be paid. Refreshed every minute (the branch can pause orders).
 */
export default function StoreInfoBar({ tenant, branch }: { tenant: string; branch: string }) {
  const [info, setInfo] = useState<Info | null>(null);

  useEffect(() => {
    let stopped = false;
    const controller = new AbortController();
    const load = () =>
      getPublicBranchServices(tenant, branch, controller.signal)
        .then((r) => { if (!stopped) setInfo({ available: r.available, cashOnDelivery: Boolean(r.cashOnDelivery) }); })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => { stopped = true; controller.abort(); window.clearInterval(timer); };
  }, [tenant, branch]);

  if (!info) return null;
  const open = info.available.ORDERING;
  const ways = [
    info.available.DELIVERY && 'Delivery',
    (info.available.TAKEAWAY || info.available.PICKUP) && 'Retiro en local',
    info.available.DINE_IN && 'En el local',
  ].filter(Boolean) as string[];
  const payments = ['QR', info.available.DELIVERY && info.cashOnDelivery && 'Efectivo al recibir'].filter(Boolean) as string[];

  return (
    <ul className="mt-4 flex flex-wrap gap-2 text-sm" aria-label="Información de la tienda">
      <li className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-bold ${open ? 'bg-emerald-100 text-emerald-900' : 'bg-zinc-200 text-zinc-700'}`}>
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${open ? 'bg-emerald-600' : 'bg-zinc-500'}`} />
        {open ? 'Recibiendo pedidos' : 'No recibe pedidos por ahora'}
      </li>
      {open && ways.length > 0 && (
        <li className="rounded-full bg-zinc-100 px-3 py-1.5 font-semibold text-zinc-800">{ways.join(' · ')}</li>
      )}
      {open && info.available.DELIVERY && (
        <li className="rounded-full bg-zinc-100 px-3 py-1.5 font-semibold text-zinc-800">Envío según tu ubicación</li>
      )}
      {open && (
        <li className="rounded-full bg-zinc-100 px-3 py-1.5 font-semibold text-zinc-800">Pago: {payments.join(' o ')}</li>
      )}
    </ul>
  );
}
