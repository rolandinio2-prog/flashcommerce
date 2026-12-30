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

/** What the branch offers right now, refreshed every minute. */
export function useBranchInfo(tenant: string, branch: string) {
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
  return { ...info, open, pickup: open && (info.available.TAKEAWAY || info.available.PICKUP), hasDelivery: open && info.available.DELIVERY };
}

/**
 * What the customer needs to know before choosing products (design v3 "Store Header"): whether the store
 * takes orders, delivery and pickup times, delivery fee and minimum, and how to pay.
 * `brief` (Fogón, Colección) keeps the first three and shows the rest with «Ver más».
 * `cards` is the T4 wording (d69kxx, xgr63): the time says what it is for and both payments share one line.
 */
export default function StoreInfoBar({ tenant, branch, cards = false, brief = false }: { tenant: string; branch: string; cards?: boolean; brief?: boolean }) {
  const info = useBranchInfo(tenant, branch);
  const [all, setAll] = useState(false);
  if (!info) return null;
  const { open, pickup, hasDelivery: delivery } = info;
  const cash = delivery && info.cashOnDelivery;

  const facts = [
      <Fact key="open" icon={open ? 'check' : 'cancel'} tone={open ? 'ok' : 'off'}>{open ? 'Recibiendo pedidos' : 'No recibe pedidos por ahora'}</Fact>,
      delivery && info.delivery && <Fact key="time" icon="timer">{`${cards ? 'Envío en ' : ''}${info.delivery.etaMin}–${info.delivery.etaMax} min`}</Fact>,
      delivery && info.delivery && info.delivery.feeFrom !== null && (
        <Fact key="fee" icon="bike">{info.delivery.feeFrom === 0 ? 'Envío gratis' : `Envío desde ${money(info.delivery.feeFrom)}`}</Fact>
      ),
      delivery && info.delivery?.minimumOrder ? <Fact key="min" icon="bag">{`Mínimo ${money(info.delivery.minimumOrder)}`}</Fact> : null,
      pickup && <Fact key="pickup" icon="store">{info.pickupMinutes ? `Retiro en ${info.pickupMinutes} min` : 'Retiro en la tienda'}</Fact>,
      open && <Fact key="pay" icon="qr">{cards ? (cash ? 'QR o efectivo al recibir' : 'Pago con QR') : 'Pago QR'}</Fact>,
      cash && !cards && <Fact key="cash" icon="cash">Efectivo al recibir</Fact>,
  ].filter(Boolean);
  const long = brief && facts.length > 3;

  return (
    <ul className={s.facts} aria-label="Información de la tienda">
      {long && !all ? facts.slice(0, 3) : facts}
      {long && <li><button type="button" className={s.factsMore} aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Ver menos' : 'Ver más'}<Icon name="chevron" size={16} /></button></li>}
    </ul>
  );
}

/** T4 «Entrega y pago» in a product (lpCqu, JDXOm): only what the branch offers now. */
export function DeliveryAndPayment({ tenant, branch }: { tenant: string; branch: string }) {
  const info = useBranchInfo(tenant, branch);
  if (!info) return null;
  const { delivery } = info;
  const fee = delivery?.feeFrom;
  const deliveryText = delivery && [
    fee === 0 ? 'Gratis' : typeof fee === 'number' ? `Desde ${money(fee)}` : null,
    `en ${delivery.etaMin}–${delivery.etaMax} min`,
    delivery.minimumOrder ? `mínimo ${money(delivery.minimumOrder)}` : null,
  ].filter(Boolean).join(', ');
  const rows: { icon: IconName; title: string; text: string | null }[] = info.open ? [
    ...(info.hasDelivery ? [{ icon: 'bike' as const, title: 'Envío a domicilio', text: deliveryText ? deliveryText[0].toUpperCase() + deliveryText.slice(1) : null }] : []),
    ...(info.pickup ? [{ icon: 'store' as const, title: 'Retiro en la tienda', text: info.pickupMinutes ? `Listo en ${info.pickupMinutes} min` : null }] : []),
    { icon: 'qr', title: 'Pago', text: info.hasDelivery && info.cashOnDelivery ? 'Con QR, o en efectivo al recibir' : 'Con QR' },
  ] : [{ icon: 'cancel', title: 'No recibe pedidos por ahora', text: null }];
  return (
    <ul className={s.receive} aria-label="Entrega y pago">
      {rows.map((r) => (
        <li key={r.title}><Icon name={r.icon} size={20} /><span><strong>{r.title}</strong>{r.text}</span></li>
      ))}
    </ul>
  );
}
