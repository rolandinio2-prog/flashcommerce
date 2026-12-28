'use client';

import { useResetOnChange } from '../../../lib/use-reset-on-change';
import { useEffect, useState } from 'react';
import { getPublicBranchServices, getShippingOptions, type FlashOrderType, type BranchServiceKey } from '../../../lib/flash-api';
import { setShipChoice, useShipChoice } from '../../../lib/ship-choice';
import { formatMoney } from '../../../lib/money';
import { Icon } from './fp-icons';
import styles from './order-design.module.css';

type Services = Awaited<ReturnType<typeof getPublicBranchServices>>;

const modes: { value: FlashOrderType; title: string; description: string; icon: 'bike' | 'store' | 'timer' | 'dine' }[] = [
  { value: 'DELIVERY', title: 'Envío a domicilio', description: 'A tu dirección', icon: 'bike' },
  { value: 'TAKEAWAY', title: 'Retiro en la tienda', description: 'Pides ahora y recoges', icon: 'store' },
  { value: 'PICKUP', title: 'Retiro programado', description: 'Eliges día y hora', icon: 'timer' },
  { value: 'DINE_IN', title: 'En el local', description: 'Consumo aquí', icon: 'dine' },
];

/** T5 "¿Cómo lo recibes?" (design/web gWo3J, DrpXG): only the modes the branch offers, with their times. */
export default function CheckoutModeSelector({ tenant, branch, value, locked, busy, onChange }: {
  tenant: string; branch: string;
  value: FlashOrderType | null; locked: boolean; busy: boolean;
  onChange: (value: FlashOrderType) => void;
}) {
  const [services,setServices]=useState<Services|null>(null);
  const ship=useShipChoice();
  useResetOnChange([tenant,branch],()=>setServices(null));
  // V5: the cities this store ships to; «Otra ciudad» is offered only when there is one.
  useEffect(()=>{
    const controller=new AbortController();
    getShippingOptions(tenant,branch,controller.signal).then(r=>setShipChoice({cities:r.cities}),()=>setShipChoice({cities:[]}));
    return()=>controller.abort();
  },[tenant,branch]);
  useEffect(()=>{
    let stopped=false,timer:ReturnType<typeof setTimeout>;const controller=new AbortController();
    const refresh=async()=>{try{const r=await getPublicBranchServices(tenant,branch,controller.signal);if(!stopped)setServices(r);}catch{if(!stopped)setServices(null);}finally{if(!stopped)timer=setTimeout(refresh,30000);}};
    void refresh();return()=>{stopped=true;controller.abort();clearTimeout(timer);};
  },[tenant,branch]);
  // A verified table or reservation already determines the fulfillment mode.
  if (locked) return null;
  const available = services?.available as Record<BranchServiceKey, boolean> | undefined;
  const detail = (mode: FlashOrderType) => {
    if (mode === 'DELIVERY' && services?.delivery) return `${services.delivery.etaMin}–${services.delivery.etaMax} min${services.delivery.feeFrom === 0 ? ', gratis' : services.delivery.feeFrom ? `, desde ${formatMoney(services.delivery.feeFrom)}` : ''}`;
    if (mode === 'TAKEAWAY' && services?.pickupMinutes) return `Listo en ${services.pickupMinutes} min`;
    return modes.find(m => m.value === mode)!.description;
  };
  // While loading, every mode is listed (disabled); afterwards only the modes the branch offers.
  const shown = available ? modes.filter(m => available[m.value]) : modes;
  return <fieldset disabled={busy} className={styles.checkoutModes}>
    <legend>¿Cómo lo recibes?</legend>
    {!available&&<p role="status" className={styles.checkoutNote}>Verificando servicios disponibles…</p>}
    {available&&!available.ORDERING&&<p role="status" className={styles.checkoutNote}>La sucursal no recibe nuevos pedidos por el momento. Tus pedidos existentes se conservan.</p>}
    <div className={styles.optionGrid}>
      {shown.map(mode => {const checked=value === mode.value && !(mode.value==='TAKEAWAY'&&ship.active);return <label key={mode.value}
        className={`${styles.payOption} ${checked ? styles.payOptionSelected : ''}`}>
        <Icon name={mode.icon} size={22} />
        <span><strong>{mode.title}</strong><small>{detail(mode.value)}</small></span>
        <input type="radio" name="checkout-mode" value={mode.value} checked={checked}
          disabled={!available?.ORDERING || !available?.[mode.value]} onChange={() => {setShipChoice({active:false});onChange(mode.value);}} />
      </label>;})}
      {available?.ORDERING && ship.cities.length>0 && <label
        className={`${styles.payOption} ${value==='TAKEAWAY'&&ship.active ? styles.payOptionSelected : ''}`}>
        <Icon name="box" size={22} />
        <span><strong>Envío a otra ciudad</strong><small>Encomienda</small></span>
        <input type="radio" name="checkout-mode" value="SHIP" checked={value==='TAKEAWAY'&&ship.active}
          onChange={() => {setShipChoice({active:true});onChange('TAKEAWAY');}} />
      </label>}
    </div>
  </fieldset>;
}
