"use client";
import {useEffect,useRef,useState,type ReactNode,type Ref} from 'react';
import type {DriverActiveDelivery,DriverProblemReason} from '../../lib/flash-api';
import {ago,pickupName,stepTime} from '../../lib/delivery-labels';
import {directionsUrl,distanceText,kmFromStore,next,preparing,step,straightMeters,target,toWhom,whatsappUrl,type NextAction} from '../../lib/delivery-steps';
import type {JourneyPoint} from '../../lib/flash-api';
import {formatMoney} from '../../lib/money';
import {Icon,type IconName} from './driver-icons';
import {ProblemSheet} from './driver-problem';

type Item=DriverActiveDelivery;
export type DriverGps={on:boolean;denied:boolean;start:()=>void};
export type RouteLeft={distanceMeters:number;durationSeconds:number}|null;
const nextIcon:Record<NextAction,IconName>={accept:'check',pickup:'box','en-route':'bike',arrive:'pin',cash:'cash',pod:'checkCircle'};

export function CashBox({item,label}:{item:Item;label:string}){
  return item.payment?.cashCollectionRequired?<div className="fp-cash"><span><Icon name="cash"/>{label}</span><strong>{formatMoney(item.payment.amount,item.payment.currency)}</strong></div>:null;
}

export function Progress({item}:{item:Item}){
  const st=step(item);
  return st?<div className="fp-progress"><span>Paso {st.n} de {st.total}: {st.label}</span><div aria-hidden="true">{Array.from({length:st.total},(_,k)=><i key={k} className={k<st.n?'on':undefined}/>)}</div></div>:null;
}

/** «Llamar» and «WhatsApp» to one phone. WhatsApp needs a connection; a call does not. */
export function Contact({phone,who,online,stacked,children}:{phone:string|null|undefined;who:string;online:boolean;stacked?:boolean;children?:ReactNode}){
  if(!phone)return children?<div className="fp-contact stacked">{children}</div>:null;
  const chat=whatsappUrl(phone);
  return <div className={'fp-contact'+(stacked?' stacked':'')}>
    <a className="fp-chip-button" href={`tel:${phone}`} aria-label={`Llamar ${toWhom(who)}`}><Icon name="phone" size={20}/>{stacked||who.length>12?'Llamar':`Llamar ${toWhom(who)}`}</a>
    {chat&&(online?<a className="fp-chip-button" href={chat} target="_blank" rel="noreferrer noopener" aria-label={`Escribir ${toWhom(who)} por WhatsApp`}><Icon name="chat" size={20}/>WhatsApp</a>
      :<button type="button" className="fp-chip-button" disabled><Icon name="chat" size={20}/>WhatsApp</button>)}
    {children}
  </div>;
}

/** The main button of the current step, or why there is none. */
export function StepButton({item,online,blocked,working,onAct}:{item:Item;online:boolean;blocked:boolean;working:boolean;onAct:()=>void}){
  if(!online)return <><button type="button" className="fp-primary fp-next" disabled><Icon name="wifiOff"/>Esperando conexión</button><p className="fp-step-help">{item.delivery.status==='ASSIGNED'?'':'Puedes ver la dirección y llamar. '}El botón se activa cuando vuelva la señal.</p></>;
  const n=next(item);
  if(n)return <button type="button" className="fp-primary fp-next" disabled={blocked} aria-busy={working} onClick={onAct}>{working?'Procesando…':<><Icon name={nextIcon[n.action]}/>{n.name}</>}</button>;
  if(preparing(item))return <><button type="button" className="fp-primary fp-next" disabled><Icon name="box"/>Recogí el pedido</button><p className="fp-step-help">Podrás tocarlo cuando la tienda marque el pedido como listo.</p></>;
  return <p className="fp-info" role="status">El pago de este pedido todavía no está confirmado. Consulta con la tienda antes de entregarlo.</p>;
}

function MapTop({item,online,gps,onBack}:{item:Item;online:boolean;gps:DriverGps|null;onBack?:()=>void}){
  const order=`Pedido #${item.order.number}`;
  return <div className="fp-map-top">
    {onBack?<button type="button" className="fp-map-pill" onClick={onBack} aria-label={`${order}. Volver a tus entregas`}><Icon name="arrowLeft" size={18}/>{order}</button>:<span className="fp-map-pill">{order}</span>}
    {!online?<span className="fp-map-pill bad" role="status"><Icon name="wifiOff" size={18}/>Sin señal</span>
      :!gps?null:gps.on?<span className="fp-map-pill good"><Icon name="nav" size={18}/>GPS activo</span>
      :<button type="button" className="fp-map-pill" onClick={gps.start}><Icon name="nav" size={18}/>Activar GPS</button>}
  </div>;
}

/** A delivery in progress: the map and the next step on one screen (Pencil HoyJI, WJ8cs, m9df9, U16YSu, vhzhs). */
export function DeliveryScreen({item,business,map,route,location,online,gps,now,blocked,working,alert,heading,onAct,onReport,onBack}:{
  item:Item;business?:string|null;map:ReactNode;route:RouteLeft;location:JourneyPoint|null;online:boolean;gps:DriverGps;now:number;
  blocked:boolean;working:boolean;alert:ReactNode;heading:Ref<HTMLHeadingElement>;onAct:()=>void;onReport:(reason:DriverProblemReason)=>Promise<true|string>;onBack?:()=>void;
}){
  const status=item.delivery.status,toStore=status==='ACCEPTED',to=target(item,business);
  const toPickup=toStore?straightMeters(location,to.point):null;
  const left=toStore?(toPickup!==null?`A ${distanceText(toPickup)} de ti`:null)
    :status==='ARRIVED'?null
    :route?`Unos ${Math.max(1,Math.ceil(route.durationSeconds/60))} min, ${distanceText(route.distanceMeters)}`:kmFromStore(item);
  const who=item.recipient.name.trim().split(/\s+/)[0]||'el cliente';
  // «Problema» (GSrHU, vEpg4): only with the order in hand; an older API does not send `problem`.
  const [asking,setAsking]=useState(false),[justSent,setJustSent]=useState(false),sent=useRef<HTMLParagraphElement>(null);
  const reportable=item.problem!==undefined&&!toStore,reported=reportable&&!!item.problem;
  useEffect(()=>{if(justSent&&!asking&&reported){sent.current?.focus();}},[justSent,asking,reported]);
  return <section className="fp-live" aria-label={`Envío del pedido #${item.order.number}`}>
    <div className="fp-live-map">{map}<MapTop item={item} online={online} gps={status==='ARRIVED'?null:gps} onBack={onBack}/>
      <a className="fp-directions" href={directionsUrl(to)} target="_blank" rel="noreferrer noopener"><Icon name="nav" size={20}/>Cómo llegar</a></div>
    <div className="fp-sheet">
      {alert}
      {reported&&<p ref={sent} tabIndex={-1} className="fp-sent" role="status"><Icon name="checkCircle" size={20}/>Avisaste del problema a la tienda.</p>}
      <div className="fp-sheet-top"><strong>{left??`Pedido #${item.order.number}`}</strong><span>{stepTime(item,now)}</span></div>
      <h1 ref={heading} tabIndex={-1}>{step(item,business)?.title}</h1>
      <div><p className="fp-sheet-address">{to.address}</p>
        {to.reference&&<p className="fp-sheet-note">{to.reference}</p>}
        {toStore&&<p className="fp-sheet-note" role="status">{preparing(item)?'Están preparando el pedido':'Listo para recoger'}</p>}
        {item.pickup?.packageDescription&&<p className="fp-sheet-note">Lleva: {item.pickup.packageDescription}</p>}</div>
      <CashBox item={item} label={toStore?`Después cobras ${toWhom(who)}`:'Cobrar en efectivo'}/>
      {toStore?<Contact phone={item.pickup?.phone} who={item.branchOrigin?.name??'el local'} online={online} stacked/>:<Contact phone={item.recipient.phone} who={who} online={online} stacked>{reportable&&<button type="button" className="fp-chip-button" disabled={!online||blocked} aria-haspopup="dialog" onClick={()=>{setJustSent(false);setAsking(true);}}><Icon name="help" size={20}/>Problema</button>}</Contact>}
      {item.delivery.isShared&&<details><summary>Son {item.delivery.memberCount} pedidos juntos</summary><ul>{item.delivery.memberOrders.map(o=><li key={o.number}>Pedido #{o.number}</li>)}</ul></details>}
    </div>
    <div className="fp-live-bar"><Progress item={item}/><StepButton item={item} online={online} blocked={blocked} working={working} onAct={onAct}/></div>
    {asking&&<ProblemSheet item={item} onReport={onReport} onClose={ok=>{setAsking(false);setJustSent(ok);}}/>}
  </section>;
}

/** A delivery to accept, with the map and what it pays (Pencil tHkGi). */
export function OfferScreen({item,business,map,pay,location,online,now,blocked,working,busy,alert,titleId,heading,onAccept,onLater}:{
  item:Item;business?:string|null;map:ReactNode;pay:number|null;location:JourneyPoint|null;online:boolean;now:number;
  blocked:boolean;working:boolean;busy:boolean;alert:ReactNode;titleId?:string;heading?:Ref<HTMLHeadingElement>;onAccept:()=>void;onLater:()=>void;
}){
  const away=straightMeters(location,item.branchOrigin),pickup=item.pickup?.address||item.pickupAddress;
  return <section className="fp-live offer" aria-labelledby={titleId}>
    <div className="fp-live-map">{map}</div>
    <div className="fp-sheet">
      {alert}
      <div className="fp-sheet-top"><strong>Pedido #{item.order.number}</strong><span>{ago(item.assignment.assignedAt,now)?.replace(/^h/,'H')}</span></div>
      <h1 id={titleId} ref={heading} tabIndex={-1}>Nuevo envío para ti</h1>
      {pay!==null&&<div className="fp-pay"><span>Ganas por este envío</span><strong>{formatMoney(pay)}</strong></div>}
      <div className="fp-stops">
        <div className="fp-stop"><span className="fp-stop-icon" aria-hidden="true"><Icon name="store" size={20}/></span><div><span>Recoger en</span><strong>{pickupName(item,business)||'Sucursal de recogida'}</strong><p>{[pickup,away!==null?`a ${distanceText(away)} de ti`:null].filter(Boolean).join(', ')}</p>{item.pickup?.packageDescription&&<p>Lleva: {item.pickup.packageDescription}</p>}</div></div>
        <div className="fp-stop"><span className="fp-stop-icon" aria-hidden="true"><Icon name="pin" size={20}/></span><div><span>Entregar en</span><strong>{item.destination.address}</strong><p>{[item.recipient.name.trim().split(/\s+/)[0],kmFromStore(item)].filter(Boolean).join(', ')}</p></div></div>
      </div>
      <CashBox item={item} label="Cobrar en efectivo"/>
      {item.delivery.isShared&&<p className="fp-sheet-note">Son {item.delivery.memberCount} pedidos juntos</p>}
    </div>
    <div className="fp-live-bar"><StepButton item={item} online={online} blocked={blocked} working={working} onAct={onAccept}/><button type="button" className="fp-later" disabled={busy} onClick={onLater}>Más tarde</button></div>
  </section>;
}
