'use client';

import { useEffect, useState } from 'react';

import { getPublicBranchServices, type BranchServiceKey } from '../../../lib/flash-api';
import { formatMoney as money } from '../../../lib/money';
import { Icon, type IconName } from './fp-icons';
import s from './store-page.module.css';

type Info = {
  available: Record<BranchServiceKey, boolean>;
  cashOnDelivery: boolean;
  delivery: { etaMin: number; etaMax: number; feeFrom: number | null; minimumOrder: number | null } | null;
  pickupMinutes: number | null;
};

function Fact({ icon, children, tone }: { icon: IconName; children: string; tone?: 'ok' | 'off' }) {
  return <li className={`${s.fact} ${tone === 'ok' ? s.factOk : tone === 'off' ? s.factOff : ''}`}><Icon name={icon} size={16} />{children}</li>;
}

/**
 * What the customer needs to know before choosing products (design v3 "Store Header"): whether the store
 * takes orders, delivery and pickup times, delivery fee and minimum, and how to pay. Refreshed every minute.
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
  const delivery = open && info.available.DELIVERY;

  return (
    <ul className={s.facts} aria-label="Información de la tienda">
      <Fact icon={open ? 'check' : 'cancel'} tone={open ? 'ok' : 'off'}>{open ? 'Recibiendo pedidos' : 'No recibe pedidos por ahora'}</Fact>
      {delivery && info.delivery && <Fact icon="timer">{`${info.delivery.etaMin}–${info.delivery.etaMax} min`}</Fact>}
      {delivery && info.delivery && info.delivery.feeFrom !== null && (
        <Fact icon="bike">{info.delivery.feeFrom === 0 ? 'Envío gratis' : `Envío desde ${money(info.delivery.feeFrom)}`}</Fact>
      )}
      {delivery && info.delivery?.minimumOrder ? <Fact icon="bag">{`Mínimo ${money(info.delivery.minimumOrder)}`}</Fact> : null}
      {open && pickup && <Fact icon="store">{info.pickupMinutes ? `Retiro en ${info.pickupMinutes} min` : 'Retiro en tienda'}</Fact>}
      {open && <Fact icon="qr">Pago QR</Fact>}
      {delivery && info.cashOnDelivery && <Fact icon="cash">Efectivo al recibir</Fact>}
    </ul>
  );
}
