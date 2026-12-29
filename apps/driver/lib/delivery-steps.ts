import type {DriverActiveDelivery,DriverEarnings,JourneyPoint} from './flash-api';
import {pickupName} from './delivery-labels';
import {formatMoney} from './money';

type Item=DriverActiveDelivery;
export type LifecycleAction='accept'|'pickup'|'en-route'|'arrive';
export type NextAction=LifecycleAction|'cash'|'pod';

export const firstName=(i:Item)=>i.recipient.name.trim().split(/\s+/)[0]||'el cliente';
/** «a Ana», «al cliente»; «de Ana», «del cliente». */
export const toWhom=(who:string)=>who==='el cliente'?'al cliente':`a ${who}`;
export const ofWhom=(who:string)=>who==='el cliente'?'del cliente':`de ${who}`;
/** «BNB», «Unión»: a bank as people say it. */
export const bankName=(bank:string)=>bank.replace(/^Banco /,'').replace(/^Nacional de Bolivia$/,'BNB');

/** The store has not finished the order yet: the driver can go there, but not pick it up. */
export const preparing=(i:Item)=>i.delivery.status==='ACCEPTED'&&i.order.status!=='READY';

/** The one action the driver can take now; null while waiting for the store or for the payment. */
export function next(i:Item):{name:string;action:NextAction}|null{
  switch(i.delivery.status){
    case 'ASSIGNED':return {name:'Aceptar entrega',action:'accept'};
    case 'ACCEPTED':return preparing(i)?null:{name:'Recogí el pedido',action:'pickup'};
    case 'PICKED_UP':return {name:'Iniciar entrega',action:'en-route'};
    case 'EN_ROUTE':return {name:'Llegué',action:'arrive'};
    case 'ARRIVED':
      if(i.payment?.cashCollectionRequired)return {name:'Registrar cobro',action:'cash'};
      return ['PAID','NOT_REQUIRED'].includes(i.order.paymentStatus)?{name:'Entregar pedido',action:'pod'}:null;
    default:return null;
  }
}

/** The step the driver is on: 5 steps when the order is paid in cash, 4 otherwise. */
export function step(i:Item,business?:string|null):{n:number;total:number;label:string;title:string}|null{
  const total=i.payment?5:4,who=firstName(i),store=(i.pickup?null:business)||i.branchOrigin?.name||'el local';
  switch(i.delivery.status){
    case 'ACCEPTED':return {n:1,total,label:'recoger',title:`${preparing(i)?'Ve a':'Recoge en'} ${store}`};
    case 'PICKED_UP':return {n:2,total,label:'salir',title:`Sal hacia la casa ${ofWhom(who)}`};
    case 'EN_ROUTE':return {n:3,total,label:'llegar',title:`Lleva el pedido ${toWhom(who)}`};
    case 'ARRIVED':return i.payment?.cashCollectionRequired
      ?{n:4,total,label:'cobrar',title:`Cobra ${formatMoney(i.payment.amount,i.payment.currency)} ${toWhom(who)}`}
      :{n:total,total,label:'entregar',title:`Pide ${toWhom(who)} su código de entrega`};
    default:return null;
  }
}

/** Metres in a straight line; null when one of the points is missing. */
export function straightMeters(a:JourneyPoint|null|undefined,b:JourneyPoint|null|undefined):number|null{
  if(!a||!b||(!a.latitude&&!a.longitude)||(!b.latitude&&!b.longitude))return null;
  const r=Math.PI/180,dLat=(b.latitude-a.latitude)*r,dLng=(b.longitude-a.longitude)*r;
  const h=Math.sin(dLat/2)**2+Math.cos(a.latitude*r)*Math.cos(b.latitude*r)*Math.sin(dLng/2)**2;
  const d=12_742_000*Math.asin(Math.sqrt(h));
  return Number.isFinite(d)?d:null;
}

/** «700 m», «1,8 km». */
export function distanceText(meters:number):string{
  const m=Math.round(meters/10)*10;
  return m<1000?`${m} m`:`${(meters/1000).toLocaleString('es-BO',{minimumFractionDigits:1,maximumFractionDigits:1})} km`;
}

/** «1,8 km desde la tienda», in a straight line. */
export function kmFromStore(i:Item):string|null{
  const d=straightMeters(i.branchOrigin,i.destination.location);
  return d!==null&&d>=100?`${distanceText(d)} desde ${i.pickup?'el recojo':'la tienda'}`:null;
}

/** Where the driver has to go now: the store until the order is picked up, then the customer. */
export function target(i:Item,business?:string|null):{point:JourneyPoint|null;address:string;reference:string|null}{
  if(!['ASSIGNED','ACCEPTED'].includes(i.delivery.status))return {point:i.destination.location,address:i.destination.address,reference:i.destination.reference};
  return {point:i.branchOrigin??null,address:i.pickup?.address||i.pickupAddress||pickupName(i,business)||'Sucursal de recogida',reference:i.pickup?.reference??null};
}

/** Google Maps directions, by coordinates or, without them, by address. */
export function directionsUrl(to:{point:JourneyPoint|null;address:string}):string{
  const at=to.point?`${to.point.latitude},${to.point.longitude}`:to.address;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(at)}&travelmode=driving`;
}

/** wa.me needs the country code; phones of 8 digits are from Bolivia. */
export function whatsappUrl(phone:string):string|null{
  const digits=phone.replace(/\D/g,'');
  return digits.length<8?null:`https://wa.me/${digits.length===8?'591':''}${digits}`;
}

/** Bills the customer is likely to hand over: the exact amount and the next round ones. */
export function cashSuggestions(amount:number):number[]{
  const up=(bill:number)=>Math.ceil(amount/bill)*bill;
  return [...new Set([amount,up(10),up(50),up(100),up(200)])].sort((a,b)=>a-b).slice(0,4);
}

/** «82», «82,5» or «82.50» as a number; null while it is not an amount. */
export function parseAmount(text:string):number|null{
  const v=text.trim().replace(',','.');
  return /^\d+(\.\d{1,2})?$/.test(v)?Number(v):null;
}

/** What this delivery pays. A percentage depends on the shipping cost, which the app does not have. */
export const fixedPay=(e:DriverEarnings|null)=>e?.rule.mode==='FIXED_PER_DELIVERY'&&e.rule.value>0?e.rule.value:null;
export const ruleText=(r:DriverEarnings['rule'])=>r.mode==='FIXED_PER_DELIVERY'?`${formatMoney(r.value)} por envío`:r.mode==='PERCENT_OF_FEE'?`${r.value} % del costo de envío`:'Sin pago por envío';
