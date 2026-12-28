"use client";
import { useResetOnChange } from '../../../../lib/use-reset-on-change';
import {createMonitorSnapshotSync} from '../../../_shared/delivery-monitor-snapshot-sync';


import Link from "next/link";
import { Icon, type IconName } from "../../components/fp-icons";
import { formatMoney } from "../../../../lib/money";
import styles from './tracking-design.module.css';
import TrackingMapClient from "../../components/tracking-map-client";
import {
  getBuyerReceipt,
  getOrderPayment,
  getOrderDeliveryLocation,
  getShipment,
  getStoreDeliveryTracking,
  shipmentReceiptUrl,
  type PublicDeliveryLocation,
  type ShipmentInfo,
  type StoreDeliveryView,
} from "../../../../lib/flash-api";
import { useCallback, useEffect, useRef, useState } from "react";
import { followOrderOnThisPhone } from "../../../../lib/customer-push";
import { FollowFromOrder } from "../../components/live-follow";
import { useTrackChanges, type TrackChange } from "../../../../lib/track-realtime";

import {
  getOrderTracking,
  type CreatedOrder,
  type FlashOrderStatus,
  type OrderPaymentStatus,
} from "../../../../lib/flash-api";

const STALE_LOCATION_MS = 2 * 60 * 1000;

function HistoryIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>;
}

const ORDER_TYPE_LABELS: Record<CreatedOrder["orderType"], string> = {
  DINE_IN: "En el local",
  TAKEAWAY: "Retiro en la tienda",
  PICKUP: "Retiro programado",
  DELIVERY: "Envío a domicilio",
};

const ORDER_TYPE_ICONS: Record<CreatedOrder["orderType"], IconName> = { DINE_IN: "dine", TAKEAWAY: "store", PICKUP: "timer", DELIVERY: "bike" };

const PAYMENT_LABELS: Record<OrderPaymentStatus, string> = {
  NOT_REQUIRED: "No requerido",
  PENDING: "Pendiente",
  AWAITING_CONFIRMATION: "Esperando confirmación",
  PAID: "Pagado",
  FAILED: "Fallido",
  EXPIRED: "Expirado",
  CANCELLED: "Cancelado",
  REFUND_PENDING: "Reembolso pendiente",
  REFUNDED: "Reembolsado",
  REVIEW_REQUIRED: "Revisión requerida",
};

const STATUS_MESSAGES: Record<FlashOrderStatus, string> = {
  PENDING: "Tu pedido fue recibido y está pendiente de confirmación.",
  CONFIRMED: "Todo está confirmado. El pedido puede pasar a preparación.",
  PREPARING: "Estamos preparando tu pedido.",
  READY: "Tu pedido ya está listo.",
  COMPLETED: "Gracias. El pedido fue completado correctamente.",
  CANCELLED: "Este pedido fue cancelado.",
};

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}


function trackingErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";

  if (/404|not found|no encontrado/i.test(message)) {
    return "No encontramos un pedido para este enlace.";
  }

  return "No pudimos actualizar el pedido. Intenta nuevamente en unos segundos.";
}

function ChatIcon() { return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>; }
function BackIcon() { return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m10 6-6 6 6 6M4 12h16"/></svg>; }
export function confirmationHref(order: CreatedOrder, token: string) {
  return '/menu/'+encodeURIComponent(order.tenant.code)+'/'+encodeURIComponent(order.branch.code)+'#order='+encodeURIComponent(token);
}
/** CV2, inside the order card since T5 (GahaN, w5w9c): only with a paid order, in a store that can give receipts. */
function ReceiptLink({trackingToken}:{trackingToken:string}) {
  const [offered,setOffered]=useState(false);
  useEffect(()=>{
    const abort=new AbortController();
    getBuyerReceipt(trackingToken,abort.signal).then(r=>{if(!abort.signal.aborted)setOffered(!!r.number||(r.ready&&!r.cancelled));},()=>{/* Without it the order page still works. */});
    return()=>abort.abort();
  },[trackingToken]);
  if(!offered)return null;
  return <Link className={`${styles.receipt} ${styles.saleReceipt}`} href={`/track/${encodeURIComponent(trackingToken)}/comprobante`} aria-label="Comprobante de venta, descárgalo en PDF">
    <i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7ZM14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg></i>
    <span><strong>Comprobante de venta</strong><small>Descárgalo en PDF</small></span>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>
  </Link>;
}
export default function TrackingPageClient({trackingToken}:{trackingToken:string}) {
  // Etapa 4: in the FastPay app this phone gets this order's updates.
  useEffect(()=>{ void followOrderOnThisPhone('', trackingToken); },[trackingToken]);
  const [mapExpanded,setMapExpanded]=useState(false);
  const expandButton=useRef<HTMLButtonElement>(null);
  const scrollBeforeExpand=useRef(0);
  useResetOnChange([trackingToken],()=>setMapExpanded(false));
  useEffect(()=>{
    if(!mapExpanded)return;
    const previousOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();setMapExpanded(false);expandButton.current?.focus({preventScroll:true});}};
    window.addEventListener('keydown',onKey);
    return ()=>{document.body.style.overflow=previousOverflow;window.removeEventListener('keydown',onKey);window.scrollTo({top:scrollBeforeExpand.current,behavior:'instant'});};
  },[mapExpanded]);
  const [order,setOrder]=useState<CreatedOrder|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState<string|null>(null);
  const [fcG4114DeliveryLocation,setFcG4114DeliveryLocation]=useState<PublicDeliveryLocation|null>(null);
  const [fcG4114DeliveryLocationError,setFcG4114DeliveryLocationError]=useState<string|null>(null);


  // Real time: the database signals a change and the page reads it at once; while the connection is up
  // the polling below slows down to a safety refresh (order 30 s, location 60 s).
  const orderSyncRef=useRef<{request():Promise<void>}|null>(null);
  const locationSyncRef=useRef<{request():Promise<void>}|null>(null);
  const realtimeUpRef=useRef(false);
  const onTrackChange=useCallback((what:TrackChange)=>{
    if(what!=='location')void orderSyncRef.current?.request();
    if(what!=='order')void locationSyncRef.current?.request();
  },[]);
  const realtimeUp=useTrackChanges(trackingToken,isUuid(trackingToken)&&order?.status!=='COMPLETED'&&order?.status!=='CANCELLED',onTrackChange);
  useEffect(()=>{realtimeUpRef.current=realtimeUp;},[realtimeUp]);
  useResetOnChange([trackingToken], () => {
    setOrder(null); setFcG4114DeliveryLocation(null); setFcG4114DeliveryLocationError(null);
    if (isUuid(trackingToken)) { setLoading(true); setError(null); } else { setError('El enlace de seguimiento no es válido.'); setLoading(false); }
  });
  useEffect(() => {
    if (!isUuid(trackingToken)) return;
    const sync = createMonitorSnapshotSync<CreatedOrder>({
      fetchSnapshot: signal => getOrderTracking(trackingToken,signal),
      onSnapshot: next => { setOrder(next); setError(null); setLoading(false); if (next.status === 'COMPLETED' || next.status === 'CANCELLED') sync.dispose(); },
      onError: error => { setError(trackingErrorMessage(error)); setLoading(false); },
      onLoading: () => {}, isVisible: () => document.visibilityState !== 'hidden',
      intervalMs: () => realtimeUpRef.current ? 30000 : 5000,
    });
    orderSyncRef.current = sync;
    const wake = () => { void sync.request(); };
    document.addEventListener('visibilitychange',wake); window.addEventListener('online',wake); wake();
    return () => { sync.dispose(); if (orderSyncRef.current === sync) orderSyncRef.current = null; document.removeEventListener('visibilitychange',wake); window.removeEventListener('online',wake); };
  }, [trackingToken]);
  useEffect(() => {
    if (!isUuid(trackingToken) || order?.orderType !== 'DELIVERY' || order.status === 'COMPLETED' || order.status === 'CANCELLED') return;
    const sync = createMonitorSnapshotSync<PublicDeliveryLocation>({
      fetchSnapshot: signal => getOrderDeliveryLocation(trackingToken,signal),
      onSnapshot: value => { setFcG4114DeliveryLocation(value); setFcG4114DeliveryLocationError(null); },
      onError: error => setFcG4114DeliveryLocationError(error instanceof Error ? error.message : 'No se pudo actualizar la ubicación.'),
      onLoading: () => {}, isVisible: () => document.visibilityState !== 'hidden',
      intervalMs: () => realtimeUpRef.current ? 60000 : 10000,
    });
    locationSyncRef.current = sync;
    const wake = () => { void sync.request(); };
    document.addEventListener('visibilitychange',wake); window.addEventListener('online',wake); wake();
    return () => { sync.dispose(); if (locationSyncRef.current === sync) locationSyncRef.current = null; document.removeEventListener('visibilitychange',wake); window.removeEventListener('online',wake); };
  }, [trackingToken,order?.orderType,order?.status]);
  // V5: a courier shipment to another city (null for every other order).
  const [shipment,setShipment]=useState<ShipmentInfo|null>(null);
  const [waybillCopied,setWaybillCopied]=useState(false);
  useResetOnChange([trackingToken],()=>setShipment(null));
  useEffect(()=>{
    if(!isUuid(trackingToken)||order?.orderType!=='TAKEAWAY')return;
    const controller=new AbortController();
    getShipment(trackingToken,controller.signal).then(r=>setShipment(r.shipment),()=>undefined);
    return()=>controller.abort();
  },[trackingToken,order?.orderType,order?.status]);
  // V6: on the way with the store's own delivery (Yango, PedidosYa…): company, driver and link, no map.
  const [storeDelivery,setStoreDelivery]=useState<StoreDeliveryView|null>(null);
  useResetOnChange([trackingToken],()=>setStoreDelivery(null));
  useEffect(()=>{
    // Every refresh of the order reads it again: the store can add the driver or the link after it left.
    if(!isUuid(trackingToken)||order?.orderType!=='DELIVERY')return;
    const controller=new AbortController();
    getStoreDeliveryTracking(trackingToken,controller.signal).then(r=>setStoreDelivery(r.delivery),()=>undefined);
    return()=>controller.abort();
  },[trackingToken,order,fcG4114DeliveryLocation?.delivery.status]);
  // Cash on delivery: the order only says it is unpaid, its payment says how it will be paid.
  const [cashToDriver,setCashToDriver]=useState(false);
  const [paymentTry,setPaymentTry]=useState(0);
  useResetOnChange([trackingToken],()=>setCashToDriver(false));
  const waitsPayment=order?.orderType==='DELIVERY'&&order.status!=='CANCELLED'&&(order.paymentStatus==='PENDING'||order.paymentStatus==='AWAITING_CONFIRMATION');
  useEffect(()=>{
    if(!isUuid(trackingToken)||!waitsPayment)return;
    let stopped=false;
    let retry:ReturnType<typeof setTimeout>|undefined;
    getOrderPayment(trackingToken).then(r=>{if(!stopped)setCashToDriver(r.payment?.provider==='DRIVER_COD'&&r.payment.status!=='PAID');},()=>{if(!stopped)retry=setTimeout(()=>setPaymentTry(n=>n+1),15000);});
    return()=>{stopped=true;clearTimeout(retry);};
  },[trackingToken,waitsPayment,order?.status,order?.paymentStatus,paymentTry]);
  // Pencil upP4o: a clock so «Ubicación de hace N min» keeps counting between location polls.
  const [nowMs,setNowMs]=useState(()=>Date.now());
  useEffect(()=>{const timer=setInterval(()=>setNowMs(Date.now()),15000);return()=>clearInterval(timer);},[]);
  if(loading || (order && order.trackingToken!==trackingToken))return <main className={styles.page}><div className={styles.shell}><p role="status" className={styles.notice}>Cargando tu pedido…</p></div></main>;
  if(!order)return <main className={styles.page}><div className={styles.shell}><header className={styles.header}><h1>Seguimiento del pedido</h1></header><div className={styles.notice} role="status"><h2>No pudimos mostrar el pedido</h2><p>{error}</p>{isUuid(trackingToken)&&<p>Volveremos a intentarlo automáticamente.</p>}</div><Link className={styles.back} href="/">Ir al inicio</Link></div></main>;
  const lastEvent=order.tracking?.[order.tracking.length-1];
  const terminal=order.status==='COMPLETED'||order.status==='CANCELLED';
  const backHref=confirmationHref(order,trackingToken);
  // Design v3 Seguimiento (JoCwX): a blue band with the state, the ETA and four steps.
  const isDelivery=order.orderType==='DELIVERY';
  const deliveryStatus=isDelivery?(storeDelivery?.status??fcG4114DeliveryLocation?.delivery.status):undefined;
  const storeName=order.tenant.name||order.branch.name||'La tienda';
  const enRoute=deliveryStatus==='EN_ROUTE', arrived=deliveryStatus==='ARRIVED';
  // Pencil upP4o: while on the way, a GPS position older than 2 minutes is shown as stale.
  const locationAt=enRoute?Date.parse(fcG4114DeliveryLocation?.location?.capturedAt??''):NaN;
  const staleMinutes=Number.isFinite(locationAt)&&nowMs-locationAt>STALE_LOCATION_MS?Math.max(2,Math.floor((nowMs-locationAt)/60000)):null;
  const staleLabel=staleMinutes===null?'':staleMinutes>=60?'más de 1 hora':`${staleMinutes} min`;
  const shipped=shipment?.status==='SHIPPED';
  // Design V5 «Seguimiento, enviado por encomienda» (PfRzd): Pagado, Preparando, Enviado, Recogido.
  // The no-break space keeps «En camino» in one line at 360 px.
  const steps=shipment?['Pagado','Preparando','Enviado','Recogido']:storeDelivery?['Pagado','Preparando','En\u00a0camino','Entregado']:isDelivery?['Confirmado','Preparando','En\u00a0camino','Entregado']:['Confirmado','Preparando',order.orderType==='DINE_IN'?'Listo para servir':'Listo para retirar',order.orderType==='DINE_IN'?'Servido':'Retirado'];
  const current=shipment?(shipped?2:order.status==='PREPARING'||order.status==='READY'?1:order.paymentStatus==='PAID'?0:-1):order.status==='COMPLETED'||deliveryStatus==='DELIVERED'?3:enRoute||arrived?2:order.status==='READY'?(isDelivery?1:2):order.status==='PREPARING'?1:order.status==='CONFIRMED'?0:-1;
  const title=order.status==='CANCELLED'?'Pedido cancelado':shipment?(shipped?`Enviado a ${shipment.city.name}`:current>=0?'Preparando tu envío':'Pedido recibido'):current===3?(isDelivery?'Entregado':'Pedido completado'):arrived?'Tu pedido llegó':enRoute?(storeDelivery?.company?`En camino con ${storeDelivery.company}`:'En camino'):order.status==='READY'?(isDelivery?'Listo para salir':'Listo para retirar'):order.status==='PREPARING'?'Preparando':order.status==='CONFIRMED'?'Confirmado':'Pedido recibido';
  // LQ5 (Pencil TFLOU / fuUGe): the business registered a return; FastPay transfers it in the daily cut.
  const refund=order.refund??null;
  const refundDone=Boolean(refund?.paidAt);
  const refundBank=refund?refund.bank.replace(/^Banco\s+/i,''):'';
  // Pencil WlBh0: help goes to the store's WhatsApp (set in Administración, Tienda); hidden without it.
  const waDigits=(order.tenant.whatsapp??'').replace(/\D/g,'');
  const waNumber=waDigits.length===8?`591${waDigits}`:waDigits;
  const helpHref=waNumber.length>=8?`https://wa.me/${waNumber}?text=${encodeURIComponent(`Hola, tengo una consulta sobre ${refund?'la devolución de mi':'mi'} pedido #${order.orderNumber}.`)}`:null;
  const seconds=fcG4114DeliveryLocation?.route?.durationSeconds;
  const storeSentAt=storeDelivery?.sentAt?new Date(storeDelivery.sentAt).toLocaleTimeString('es-BO',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'America/La_Paz'}):null;
  const eta=storeDelivery&&enRoute?`${storeName} lo envió${storeSentAt?` a las ${storeSentAt}`:''}.`:shipment?(shipped?`Llega en ${shipment.eta} a la oficina de ${shipment.carrier}`:order.paymentStatus==='PAID'?`Va a ${shipment.city.name}. Te avisamos cuando lo despachemos.`:'Paga con QR para que despachemos tu pedido.'):enRoute&&typeof seconds==='number'&&Number.isFinite(seconds)&&seconds>=0?`Llega en unos ${Math.max(1,Math.ceil(seconds/60))} minutos`:arrived?'El repartidor está en tu dirección':STATUS_MESSAGES[order.status];
  const showMap=!refund&&isDelivery&&!storeDelivery&&Boolean(fcG4114DeliveryLocation?.destination||fcG4114DeliveryLocation?.branchOrigin);
  const updated=`Se actualiza solo${lastEvent?.changedAt?`. Último cambio a las ${new Date(lastEvent.changedAt).toLocaleTimeString('es-BO',{hour:'2-digit',minute:'2-digit',hour12:false})}`:''}`;
  const when=(value:string)=>new Date(value).toLocaleString('es-BO',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'America/La_Paz'});
  const {fulfillment}=order;
  // «Entrega»: how the order reaches the buyer and what they wrote for it.
  const facts:{icon:IconName;title:string;text:string}[]=[
    shipment?{icon:'box',title:'Envío a otra ciudad',text:shipment.city.name}
      :{icon:ORDER_TYPE_ICONS[order.orderType],title:ORDER_TYPE_LABELS[order.orderType],
        text:fulfillment.deliveryAddress||(fulfillment.scheduledFor?when(fulfillment.scheduledFor):fulfillment.tableCode?`Mesa ${fulfillment.tableCode}`:order.branch.name||storeName)},
    ...(order.reservation?[{icon:'calendar' as const,title:`Reserva ${order.reservation.reservationCode}`,text:when(order.reservation.reservedFor)}]:[]),
    ...(fulfillment.customerNotes?[{icon:'sms' as const,title:isDelivery?'Referencia':'Nota',text:fulfillment.customerNotes}]:[]),
  ];
  // T5 (design/web GahaN, w5w9c): map and delivery on the left, state and order on the right; without a map, one column.
  return <main className={`${styles.page} ${styles.v3} ${styles.track} ${showMap ? styles.withMap : ""} ${mapExpanded ? styles.mapExpanded : ""}`}>
    <header className={styles.bar} hidden={mapExpanded}><div>
      <a href={backHref} aria-label="Volver al pedido"><BackIcon/></a><p>Seguimiento de tu pedido</p>{!terminal&&<small>{updated}</small>}
    </div></header>
    <div className={styles.shell}>
    <a className={styles.backFloating} href={backHref} aria-label="Volver al pedido"><BackIcon/></a>
    {showMap&&fcG4114DeliveryLocation&&<section id="tracking-map-region" data-fc-g4114-public-customer-map="true" className={styles.mapTop}>
      <TrackingMapClient
        key={trackingToken+':'+(fcG4114DeliveryLocation.routeIdentity??'legacy')}
        trackingToken={trackingToken+':'+(fcG4114DeliveryLocation.routeIdentity??'legacy')}
        driverPosition={fcG4114DeliveryLocation.location?{latitude:fcG4114DeliveryLocation.location.latitude,longitude:fcG4114DeliveryLocation.location.longitude}:null}
        driverStale={staleMinutes!==null}
        branchOrigin={fcG4114DeliveryLocation.branchOrigin ?? null}
        destination={fcG4114DeliveryLocation.destination}
        encodedPolyline={fcG4114DeliveryLocation.route?.encodedPolyline ?? null}
      />
      <button ref={expandButton} type="button" className={styles.expandMap} aria-expanded={mapExpanded} aria-label={mapExpanded?'Reducir mapa':'Ampliar mapa'} aria-controls="tracking-map-region" onClick={()=>{if(!mapExpanded)scrollBeforeExpand.current=window.scrollY;setMapExpanded(value=>!value);}}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={mapExpanded?'M8 3v5H3m13-5v5h5M8 21v-5H3m13 5v-5h5':'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5'}/></svg><span>{mapExpanded?'Reducir':'Ampliar'}</span>
      </button>
      {staleMinutes!==null&&<p className={styles.staleLocation}><HistoryIcon/>Ubicación de hace {staleLabel}</p>}
      {fcG4114DeliveryLocation.routeStatus==='MISSING_ORIGIN'&&<p role="status" className={styles.mapNote}>La sucursal no tiene ubicación configurada para calcular la ruta.</p>}
      {fcG4114DeliveryLocation.routeStatus==='UNAVAILABLE'&&<p role="status" className={styles.mapNote}>No se pudo cargar la ruta por calles. El seguimiento sigue actualizándose.</p>}
      {fcG4114DeliveryLocationError&&<p className={styles.mapNote}>{fcG4114DeliveryLocationError}</p>}
    </section>}
    <div className={styles.content} hidden={mapExpanded}><div className={styles.side}>
      {refund?<section className={`${styles.band} ${styles.bandRefund}`} data-done={refundDone} aria-labelledby="tracking-title">
        <p className={styles.bandOrder}>Pedido #{order.orderNumber} de {order.tenant.name||order.branch.name||order.branch.code}</p>
        <h1 id="tracking-title" aria-live="polite" aria-atomic="true">{refundDone?'Devuelto':'En devolución'}</h1>
        <p className={styles.bandEta}>{refundDone
          ?`Te transferimos ${formatMoney(refund.amount,order.currency)} el ${new Date(refund.paidAt!).toLocaleDateString('es-BO',{day:'numeric',month:'long',timeZone:'America/La_Paz'})} a tu cuenta del ${refundBank} terminada en ${refund.lastDigits}.`
          :`${order.tenant.name||order.branch.name||'La tienda'} te devuelve ${formatMoney(refund.amount,order.currency)}. Te los transferimos en el próximo depósito a tu cuenta del ${refundBank} terminada en ${refund.lastDigits}.`}</p>
        <ol className={styles.steps} aria-label="Progreso de la devolución">{[order.status==='CANCELLED'?'Cancelado':'Entregado','Devolución','Devuelto'].map((label,index)=>{const at=refundDone?2:1;return <li key={label} data-reached={index<=at} aria-current={index===at?'step':undefined}><span aria-hidden="true"/>{label}</li>;})}</ol>
      </section>:
      <section className={`${styles.band} ${order.status==='CANCELLED'?styles.bandCancelled:''}`} aria-labelledby="tracking-title">
        <p className={styles.bandOrder}>Pedido #{order.orderNumber} de {order.tenant.name||order.branch.name||order.branch.code}</p>
        <h1 id="tracking-title" aria-live="polite" aria-atomic="true">{title}</h1>
        <p className={styles.bandEta}>{order.status==='CANCELLED'?(order.paidWithQr?`Te devolvemos los ${formatMoney(order.totals.total,order.currency)} que pagaste. ${order.tenant.name||order.branch.name||'La tienda'} te pedirá los datos de tu cuenta bancaria y te transferimos en el siguiente depósito.`:'Este pedido no continuará.'):eta}</p>
        {order.status!=='CANCELLED'&&<ol className={styles.steps} aria-label="Progreso del pedido">{steps.map((label,index)=><li key={label} data-reached={index<=current} aria-current={index===current?'step':undefined}><span aria-hidden="true"/>{label}</li>)}</ol>}
      </section>}
      {error && <p role="status" className={styles.warning}>No pudimos actualizar. Mostramos la última información y volvemos a intentar.</p>}
      {!terminal&&<p className={styles.liveNote}>{updated}</p>}
      {!refund&&isDelivery&&fcG4114DeliveryLocation?.driver&&<section aria-labelledby="rider-title" className={styles.block}>
        <h2 id="rider-title">Tu repartidor</h2>
        <div className={styles.rider}><span aria-hidden="true">{fcG4114DeliveryLocation.driver.firstName.slice(0,1).toUpperCase()}</span><div><strong>{fcG4114DeliveryLocation.driver.firstName}</strong>{fcG4114DeliveryLocation.fleet&&<small>Envío por {fcG4114DeliveryLocation.fleet.name}</small>}{fcG4114DeliveryLocation.driver.plate&&<small>Placa {fcG4114DeliveryLocation.driver.plate}</small>}</div></div>
        {staleMinutes!==null&&<p className={styles.staleNote}>El teléfono del repartidor no envía su ubicación desde hace {staleLabel}. Puede estar sin señal; tu pedido sigue en camino.</p>}
      </section>}
      {/* Design V6 `Seguimiento, en camino con el delivery de la tienda` (f2hmP). */}
      {!refund&&storeDelivery&&enRoute&&<section aria-labelledby="store-delivery-title" className={`${styles.block} ${styles.pickup}`}>
        <h2 id="store-delivery-title">Tu envío</h2>
        <p className={styles.pickupLead}>{storeName} lo envía con su propio delivery.{storeDelivery.trackingUrl?` Para saber dónde va, sigue al conductor en ${storeDelivery.company??'su app'}.`:''}</p>
        {storeDelivery.driver&&<div className={styles.pickupRow}>
          <span><small>Conductor{storeDelivery.company?` de ${storeDelivery.company}`:''}</small><strong>{storeDelivery.driver.replace(/[,\s]*\+?[\d\s]{7,}$/,'')||storeDelivery.driver}</strong></span>
          {(()=>{const tel=(storeDelivery.driver.match(/\+?\d[\d\s]{6,}\d/)?.[0]??'').replace(/\s/g,'');return tel?<a className={styles.copyButton} href={`tel:${tel}`}>Llamar</a>:null;})()}
        </div>}
        {storeDelivery.trackingUrl&&<a className={styles.pickupRow} href={storeDelivery.trackingUrl} target="_blank" rel="noopener noreferrer">
          <span><small>Dónde va tu pedido</small><strong>Abrir seguimiento{storeDelivery.company?` de ${storeDelivery.company}`:''}</strong></span>
        </a>}
      </section>}
      {/* Design V5 UX v2 «Seguimiento, enviado por encomienda v2» (sytUg): what to take to the courier office, first. */}
      {shipped&&shipment&&<section aria-labelledby="pickup-title" className={`${styles.block} ${styles.pickup}`}>
        <h2 id="pickup-title">Para recoger tu pedido</h2>
        <p className={styles.pickupLead}>Ve a la oficina de {shipment.carrier} en {shipment.city.name} y muestra esto:</p>
        {shipment.waybill&&<div className={styles.pickupRow}>
          <span><small>Número de guía</small><strong className={styles.pickupWaybill}>{shipment.waybill}</strong></span>
          <button type="button" className={styles.copyButton} onClick={()=>{navigator.clipboard?.writeText(shipment.waybill??'').then(()=>{setWaybillCopied(true);setTimeout(()=>setWaybillCopied(false),3000);},()=>undefined);}}>{waybillCopied?'Copiado':'Copiar'}</button>
        </div>}
        <div className={styles.pickupRow}><span><small>Carnet de quien recoge</small><strong>{shipment.recipient.name}, {shipment.recipient.document}</strong></span></div>
        <span role="status" className={styles.srOnly}>{waybillCopied?'Número de guía copiado':''}</span>
      </section>}
      {shipment&&<section aria-labelledby="ship-title" className={styles.block}>
        <h2 id="ship-title">Envío</h2>
        <dl className={styles.facts}>
          {shipment.carrier&&<div><dt>Empresa</dt><dd>{shipment.carrier}</dd></div>}
          {!shipped&&<div><dt>Recoge</dt><dd>{shipment.recipient.name}, CI {shipment.recipient.document}</dd></div>}
        </dl>
        {shipment.hasReceipt&&<a className={styles.receipt} href={shipmentReceiptUrl(trackingToken)} target="_blank" rel="noopener">
          {/* eslint-disable-next-line @next/next/no-img-element -- private receipt photo served by the API */}
          <img src={shipmentReceiptUrl(trackingToken)} alt="" width={56} height={56}/>
          <span><strong>Comprobante de envío</strong><small>Toca para verlo completo</small></span>
        </a>}
      </section>}
      <section aria-labelledby="order-title" className={styles.block}>
        <h2 id="order-title">Tu pedido</h2>
        <div className={styles.orderBox}>
          <ul aria-label="Productos del pedido">{order.items.map((item,index)=><li key={index}><span>{item.quantity} {item.product.name}</span><strong>{formatMoney(item.lineTotal,order.currency)}</strong></li>)}</ul>
          {order.totals.discountTotal>0&&<p><span>Descuento</span><strong>−{formatMoney(order.totals.discountTotal,order.currency)}</strong></p>}
          {shipment&&<p><span>Envío a {shipment.city.name}</span><strong>{formatMoney(order.totals.deliveryFee,order.currency)}</strong></p>}
          {isDelivery&&<p><span>Envío</span><strong>{formatMoney(order.totals.deliveryFee,order.currency)}</strong></p>}
          <p className={styles.orderTotal}><span>{order.paymentStatus==='PAID'?(order.paidWithQr||shipment?'Total pagado con QR':'Total pagado'):cashToDriver?'Total':`Total, pago ${PAYMENT_LABELS[order.paymentStatus].toLowerCase()}`}</span><strong>{formatMoney(order.totals.total,order.currency)}</strong></p>
          {cashToDriver&&<p className={styles.cashNote}>Pagas {formatMoney(order.totals.total,order.currency)} en efectivo al repartidor.</p>}
          {refund&&<p className={styles.refundLine}><span>{refundDone?'Te devolvimos':'Te devolveremos'}</span><strong>{formatMoney(refund.amount,order.currency)}</strong></p>}
          {refund&&order.status==='CANCELLED'&&<p className={styles.refundNote}>{refund.reason}. Se devuelve todo lo que pagaste.</p>}
          {refund&&order.status!=='CANCELLED'&&<p className={styles.refundNote}>{refund.reason}. Se devuelve {refund.items.map(i=>`${i.quantity} ${i.name}`).join(', ')}{isDelivery?'; el envío no entra':''}{order.items.length>refund.items.length?'. El resto del pedido no se devuelve':''}.</p>}
        </div>
        {['PAID','REFUND_PENDING','REFUNDED'].includes(order.paymentStatus)&&<ReceiptLink trackingToken={trackingToken}/>}
      </section>
      {/* L3: opt in to the store's live notices (FastPay app only, starts unchecked). */}
      <FollowFromOrder tenant={order.tenant.code} branch={order.branch.code} store={order.tenant.name||order.branch.name||order.branch.code} />
      {helpHref&&<a className={styles.helpButton} href={helpHref} target="_blank" rel="noopener"><ChatIcon/>{refund?'¿Dudas con tu devolución?':'¿Problemas con tu pedido?'}<span className={styles.srOnly}> (abre WhatsApp de la tienda)</span></a>}
      <a className={styles.backButton} href={backHref}>Volver al pedido</a>
    </div>
      <section aria-labelledby="delivery-title" className={`${styles.block} ${styles.delivery}`}>
        <h2 id="delivery-title">Entrega</h2>
        <ul>{facts.map(fact=><li key={fact.title}><Icon name={fact.icon}/><span><strong>{fact.title}</strong>{fact.text}</span></li>)}</ul>
      </section>
    </div>
  </div></main>;
}
