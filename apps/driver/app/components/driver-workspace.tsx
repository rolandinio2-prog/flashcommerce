"use client";
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {getDriverEarnings,type DriverActiveDelivery,type DriverEarnings,type DriverNotice,type DriverProblemReason,type DriverSession,type JourneyPoint} from '../../lib/flash-api';
import {pickupName,placeName,stepTime} from '../../lib/delivery-labels';
import {bankName,firstName,fixedPay,kmFromStore,next,ofWhom,ruleText,step,type LifecycleAction} from '../../lib/delivery-steps';
import {formatMoney} from '../../lib/money';
import {notificationsAllowed,openLocationSettings} from '../../lib/native-bridge';
import type {DriverShiftControls} from '../../lib/use-driver-shift';
import {useOnline} from '../../lib/use-online';
import AppVersionLabel from './app-version-label';
import {CashBox,DeliveryScreen,OfferScreen,Progress,StepButton,type DriverGps,type RouteLeft} from './driver-delivery-screen';
import DriverEarningsView from './driver-earnings';
import DriverFleetsCard,{type DriverFleetLink} from './driver-fleets-card';
import {Icon} from './driver-icons';
import DriverPayoutAccount from './driver-payout-account';
import {CashStep,CodeStep,DeliveredScreen,type Delivered,type StepResult} from './driver-steps';

type Item=DriverActiveDelivery;
type View='list'|'detail'|'account'|'cash'|'pod'|'done'|'notices'|'deposit'|'earnings';
export type DriverWorkspaceProps={
  session:DriverSession;items:Item[];loading:boolean;busyId:string|null;needsRefresh:boolean;loadFailed:false|'signal'|'session';message:string;notice:string;
  selectedId:string|null;gps:DriverGps;gpsMessage:string;location:JourneyPoint|null;route:RouteLeft;renderMap:(item:Item)=>ReactNode;
  onRefresh:()=>Promise<unknown>;onAction:(item:Item,action:LifecycleAction)=>Promise<boolean>;onCash:(item:Item,amount:string)=>Promise<StepResult>;onDeliver:(item:Item,pod:string)=>Promise<StepResult>;onReport:(item:Item,reason:DriverProblemReason)=>Promise<true|string>;
  onSelect:(id:string)=>void;onLogout:()=>Promise<unknown>;openRequest?:{id:string;seq:number}|null;loadNotices?:()=>Promise<DriverNotice[]>;
  incoming?:{deliveryId:string|null;title:string;body:string}|null;onIncoming?:(open:boolean)=>void;apiToken?:string;header?:ReactNode;fleets?:DriverFleetLink;shift?:DriverShiftControls;
};
const labels:Record<string,string>={ASSIGNED:'Por aceptar',ACCEPTED:'Aceptado',PICKED_UP:'Recogido',EN_ROUTE:'En camino',ARRIVED:'En destino',DELIVERED:'Entregado',CANCELLED:'Cancelado',PAID:'Pagado',NOT_REQUIRED:'Sin cobro pendiente',AWAITING_CONFIRMATION:'Pago pendiente',PENDING:'Pendiente',READY:'Listo para recoger'};
function label(value:string){return labels[value]??'Pendiente de actualización';}
/** Notice titles may end in «, pedido #62» (or the older « · Pedido #62»); the badge already shows it. */
function noticeTitle(t:string){return t.replace(/\s*(?:·|,)\s*pedido\s*#\d+\s*$/i,'')||t;}
function noticeWhen(iso:string){const d=new Date(iso),now=new Date(),time=d.toLocaleTimeString('es-BO',{hour:'2-digit',minute:'2-digit',hour12:false});return d.toDateString()===now.toDateString()?`Hoy, ${time}`:`${d.toLocaleDateString('es-BO',{day:'2-digit',month:'2-digit'})}, ${time}`;}
const TITLE:Partial<Record<View,string>>={list:'Mis entregas',notices:'Avisos',account:'Mi cuenta',deposit:'Cuenta para depósitos',earnings:'Ganancias'};
const clock=(d:Date)=>d.toLocaleTimeString('es-BO',{hour:'2-digit',minute:'2-digit',hour12:false});

export default function DriverWorkspace(p:DriverWorkspaceProps){
 const [view,setView]=useState<View>('list');
 const [notices,setNotices]=useState<DriverNotice[]|null>(null),[noticesError,setNoticesError]=useState(''),[noticeMissing,setNoticeMissing]=useState('');
 const [notifyAllowed,setNotifyAllowed]=useState<boolean|null>(null),[located,setLocated]=useState<'granted'|'unknown'|'refused'>('unknown');
 const [done,setDone]=useState<Delivered|null>(null);
 // The incoming notice is a modal: focus its main button, Escape means «Más tarde», and focus goes back to the page heading.
 const incomingRef=useRef<HTMLDivElement>(null),onIncoming=p.onIncoming,hasIncoming=!!p.incoming;
 useEffect(()=>{if(!hasIncoming)return;const box=incomingRef.current;box?.querySelector<HTMLElement>('button')?.focus();
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();onIncoming?.(false);return;}if(e.key!=='Tab'||!box)return;const f=[...box.querySelectorAll<HTMLElement>('button:not([disabled])')];if(!f.length)return;const first=f[0],last=f[f.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}};
  window.addEventListener('keydown',key);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- on close, focus whichever heading is shown then
  return()=>{window.removeEventListener('keydown',key);heading.current?.focus();};},[hasIncoming,onIncoming]);
 const online=useOnline();
 // What the driver earns: the day card, the offer, «Pedido entregado» and «Mi cuenta». Read again when a delivery starts or ends.
 const [earn,setEarn]=useState<DriverEarnings|null>(null),count=p.items.length;
 useEffect(()=>{if(!p.apiToken||!['list','account','done'].includes(view))return;let live=true;getDriverEarnings(p.apiToken).then(e=>{if(live)setEarn(e);},()=>{/* the day card is hidden; «Ganancias» shows its own error */});return()=>{live=false;};},[view,p.apiToken,count]);
 useEffect(()=>{if(view!=='account')return;let live=true;void notificationsAllowed().then(v=>{if(live)setNotifyAllowed(v);});
  void navigator.permissions?.query({name:'geolocation'}).then(s=>{if(live)setLocated(s.state==='granted'?'granted':s.state==='denied'?'refused':'unknown');},()=>{/* the browser cannot tell */});
  return()=>{live=false;};},[view]);
 const [detailId,setDetailId]=useState<string|null>(null);
 const flight=useRef(false),heading=useRef<HTMLHeadingElement>(null);
 const business=p.session.tenant.name??p.session.tenant.code,[now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const t=window.setInterval(()=>setNow(Date.now()),30_000);return()=>window.clearInterval(t);},[]);
 const item=p.items.find(i=>i.delivery.id===detailId)??null;
 const busy=p.busyId!==null||p.loading,blocked=busy||p.needsRefresh;
 const inProgress=p.items.filter(i=>i.delivery.status!=='ASSIGNED'),lone=inProgress.length===1?inProgress[0]:null;
 // With one delivery in progress and nothing else, «Entregas» is that delivery: map and next step.
 const live=view==='detail'?item:view==='list'&&lone&&p.items.length===1?lone:null;
 const liveId=live?.delivery.id,liveStatus=live?.delivery.status;
 useEffect(()=>{heading.current?.focus();},[view,liveId,liveStatus]);
 // The delivery on screen is the one the GPS and the route follow.
 const {onSelect,selectedId}=p,follow=live&&live.assignment.status==='ACCEPTED'&&['ACCEPTED','PICKED_UP','EN_ROUTE'].includes(live.delivery.status)?live.delivery.id:null;
 useEffect(()=>{if(follow&&selectedId!==follow)onSelect(follow);},[follow,selectedId,onSelect]);
 // Back online: read the deliveries again, the store may have changed something meanwhile.
 const wasOnline=useRef(true),{onRefresh}=p;
 useEffect(()=>{if(online&&!wasOnline.current)void onRefresh();wasOnline.current=online;},[online,onRefresh]);
 // Adjusted during render: leave views whose delivery or step no longer applies.
 if(view==='done'){if(!done)setView('list');}
 else if(!p.loading&&detailId&&!item){setDetailId(null);if(['detail','cash','pod'].includes(view))setView('list');}
 else if((view==='cash'||view==='pod')&&item&&next(item)?.action!==view)setView(next(item)?.action==='pod'?'pod':'detail');
 const changeView=(v:View)=>{if(busy)return;setView(v);};
 function open(i:Item){setDetailId(i.delivery.id);changeView('detail');}
 // M2: a tapped notification opens its delivery once the reloaded list has it.
 // Adjusted during render (like the view fallbacks above): take a new request, then open it when loaded.
 const [pendingOpen,setPendingOpen]=useState<string|null>(null),[handledSeq,setHandledSeq]=useState(0);
 if(p.openRequest&&p.openRequest.seq!==handledSeq){setHandledSeq(p.openRequest.seq);setPendingOpen(p.openRequest.id);}
 else if(pendingOpen&&!p.loading){const found=p.items.find(i=>i.delivery.id===pendingOpen);setPendingOpen(null);if(found){setNoticeMissing('');setDetailId(found.delivery.id);setView('detail');}else{setNoticeMissing('Ese envío ya no está asignado a ti o ya terminó.');setView('list');}}
 const loadNotices=p.loadNotices;
 async function refreshNotices(){if(!loadNotices)return;setNoticesError('');try{setNotices(await loadNotices());}catch{setNoticesError('No se pudieron cargar los avisos. Revisa tu conexión.');}}
 useEffect(()=>{if(view!=='notices'||!loadNotices)return;let live=true;loadNotices().then(n=>{if(live){setNotices(n);setNoticesError('');}},()=>{if(live)setNoticesError('No se pudieron cargar los avisos. Revisa tu conexión.');});return()=>{live=false;};// eslint-disable-next-line react-hooks/exhaustive-deps -- reload each time the tab opens
 },[view]);
 async function act(i:Item){const n=next(i);if(!n||blocked||flight.current)return;setDetailId(i.delivery.id);if(n.action==='cash'||n.action==='pod'){setView(n.action);return;}
  flight.current=true;try{const ok=await p.onAction(i,n.action);
   // «Llegué» goes on to what is left to do at the door.
   if(ok&&n.action==='arrive')setView(i.payment?.cashCollectionRequired?'cash':['PAID','NOT_REQUIRED'].includes(i.order.paymentStatus)?'pod':'detail');}finally{flight.current=false;}}
 async function deliver(i:Item,code:string){const r=await p.onDeliver(i,code);if(r===true){setDone({orderNumber:i.order.number,whose:ofWhom(firstName(i)),at:clock(new Date()),pay:fixedPay(earn)});setEarn(null);setView('done');}return r;}
 async function askLocation(){if(p.gps.denied||located==='refused'){if(await openLocationSettings())return;}
  navigator.geolocation?.getCurrentPosition(()=>setLocated('granted'),e=>setLocated(e.code===1?'refused':'unknown'),{timeout:15_000});}
 /** What went wrong, inside the screen the driver is looking at. */
 const alert=<>{p.needsRefresh?<div className="fp-warning" role="alert">{p.message||'No pudimos confirmar la operación.'} Revisa el estado de la entrega antes de continuar.<button type="button" className="fp-secondary" disabled={busy} onClick={()=>void p.onRefresh()}>{p.loading?'Revisando…':'Revisar estado'}</button></div>
  :p.message?<p className="fp-error" role="alert"><Icon name="alert" size={20}/>{p.message}</p>:p.notice&&<p className="fp-info" role="status">{p.notice}</p>}</>;
 const gpsNote=live&&online&&!p.gps.on&&p.gpsMessage?<p className="fp-info" role="status">{p.gpsMessage}</p>:null;
 /** E2 «Entregas» by shift state (Pencil MB894, nO0Nc, B3M3fi, S0PiTO, j2fzi); with a delivery, MHrOO is the usual list. */
 const shiftView=(part:'body'|'bar')=>{const sh=p.shift,st=sh?.shift;if(!sh||!st)return null;const off=st.status==='OFF',closed=off&&!!st.closedForNoSignalAt&&!sh.denied,hm=(iso:string|null)=>iso?new Date(iso).toLocaleTimeString('es-BO',{hour:'2-digit',minute:'2-digit',hour12:false}):'';
  const privacy=<p className="fp-tip"><Icon name="pin"/>Mientras estás en turno, {business} ve dónde estás. Al terminar el turno, deja de verlo.</p>;
  const body=off?sh.denied?<><h2>Permite la ubicación</h2><p>Para empezar el turno, la app necesita tu ubicación. {business} la usa para darte envíos cercanos y seguir cada entrega.</p><p className="fp-tip"><Icon name="settings"/>Si la rechazaste antes, actívala en los ajustes del teléfono, en Ubicación.</p></>:<><h2>Estás fuera de turno</h2><p>{closed?'Empieza otra vez tu turno cuando tengas señal y el GPS activo.':`Empieza tu turno para recibir envíos de ${business}. Fuera de turno no te llegan pedidos.`}</p>{privacy}</>
   :st.status==='PAUSED'?<><h2>Estás en pausa</h2><p>No te llegan envíos nuevos. {business} te ve en pausa y sigue viendo dónde estás.</p><p className="fp-tip"><Icon name="pinOff"/>Al terminar el turno, {business} deja de ver dónde estás.</p></>
   :<><h2>Esperando envíos</h2><p>Cuando {business} te asigne un pedido, el teléfono suena y te muestra el envío, aunque esté bloqueado.</p><p className="fp-tip"><Icon name="battery"/>Deja la app abierta y el GPS activo para recibir envíos cerca de ti.</p></>;
  const endButton=<button type="button" className="fp-secondary fp-shift-secondary" disabled={sh.busy} onClick={()=>void sh.end()}><Icon name="stop"/>Terminar turno</button>;
  if(part==='body')return <div className="fp-empty-state">{closed&&<p className="fp-shift-alert" role="status"><Icon name="wifiOff"/>Cerramos tu turno porque no recibimos tu ubicación durante 15 minutos.</p>}<span className="fp-empty-icon" aria-hidden="true"><Icon name="bike" size={32}/></span>{body}</div>;
  return <div className="fp-actionbar fp-list-bar fp-shift-bar">{sh.error&&!sh.denied&&<p className="fp-warning" role="alert">{sh.error}</p>}
  {off?<button type="button" className="fp-primary fp-next" disabled={sh.busy} aria-busy={sh.busy} onClick={()=>void sh.start()}>{sh.busy?'Procesando…':<><Icon name={sh.denied?'pin':'play'}/>{sh.denied?'Permitir ubicación':'Empezar turno'}</>}</button>
  :st.status==='PAUSED'?<><button type="button" className="fp-primary fp-next" disabled={sh.busy} aria-busy={sh.busy} onClick={()=>void sh.resume()}>{sh.busy?'Procesando…':<><Icon name="play"/>Seguir recibiendo envíos</>}</button>{endButton}</>
  :<><p className="fp-shift-note">En turno desde las {hm(st.startedAt)}</p><div className="fp-shift-row"><button type="button" className="fp-secondary fp-shift-secondary" disabled={sh.busy} onClick={()=>void sh.pause()}><Icon name="pause"/>Pausar</button>{endButton}</div></>}</div>;};
 const today=earn&&earn.rule.mode!=='NONE'?<div className="fp-today"><div><span>Ganaste hoy</span><strong>{formatMoney(earn.today.earnings)}</strong></div><div><b>{earn.today.deliveries} {earn.today.deliveries===1?'envío':'envíos'}</b><span>{ruleText(earn.rule)}</span></div></div>:null;
 const offer=(i:Item,later:()=>void,titleId?:string)=><OfferScreen item={i} business={business} map={p.renderMap(i)} pay={fixedPay(earn)} location={p.location} online={online} now={now} blocked={blocked} working={p.busyId===i.delivery.id} busy={busy} alert={alert} titleId={titleId} heading={titleId?undefined:heading} onAccept={()=>void act(i).then(()=>{if(titleId)p.onIncoming?.(true);})} onLater={later}/>;
 const shared={now,online,blocked,alert,heading};
 const full=!!live||['cash','pod','done'].includes(view),tabs=!(['cash','pod','done','deposit'].includes(view)||live?.delivery.status==='ASSIGNED');
 const waiting=!p.loading&&!p.items.length,unknown=waiting&&p.loadFailed,shiftOn=!!p.shift?.shift&&p.shift.shift.status!=='OFF';
 const locationOn=p.gps.on||shiftOn&&!p.shift?.denied||located==='granted';
 return <>
 {view==='list'&&!live&&p.header}
 <div className={'fp-workspace'+(full?' full':'')+(tabs?'':' no-tabs')}>
 {(()=>{if(!p.incoming)return null;const inc=p.incoming,it=inc.deliveryId?p.items.find(i=>i.delivery.id===inc.deliveryId&&i.delivery.status==='ASSIGNED'):undefined;
 if(it)return <div ref={incomingRef} className="fp-incoming full" role="alertdialog" aria-modal="true" aria-labelledby="fp-incoming-title"><div className="fp-incoming-screen">{offer(it,()=>p.onIncoming?.(false),'fp-incoming-title')}</div></div>;
 return <div ref={incomingRef} className="fp-incoming" role="alertdialog" aria-modal="true" aria-live="assertive" aria-labelledby="fp-incoming-title"><div className="fp-incoming-card"><span className="fp-incoming-icon" aria-hidden="true"><Icon name="bell"/></span><h2 id="fp-incoming-title">{p.incoming.title||'Nuevo envío asignado'}</h2>{p.incoming.body&&<p>{p.incoming.body}</p>}{p.incoming.deliveryId&&<button type="button" className="fp-primary" onClick={()=>p.onIncoming?.(true)}>Ver envío</button>}<button type="button" className="fp-secondary" onClick={()=>p.onIncoming?.(false)}>{p.incoming.deliveryId?'Más tarde':'Entendido'}</button></div></div>;})()}
 {live&&(live.delivery.status==='ASSIGNED'?offer(live,()=>changeView('list'))
  :<DeliveryScreen key={live.delivery.id} item={live} business={business} map={p.renderMap(live)} route={p.selectedId===live.delivery.id?p.route:null} location={p.location} online={online} gps={p.gps} now={now} blocked={blocked} working={p.busyId===live.delivery.id} alert={<>{alert}{gpsNote}</>} heading={heading} onAct={()=>void act(live)} onReport={reason=>p.onReport(live,reason)} onBack={p.items.length>1?()=>changeView('list'):undefined}/>)}
 {view==='cash'&&item&&<CashStep key={item.delivery.id} {...shared} item={item} onBack={()=>changeView('detail')} onCash={amount=>p.onCash(item,amount)}/>}
 {view==='pod'&&item&&<CodeStep key={item.delivery.id} {...shared} item={item} onBack={()=>changeView('detail')} onDeliver={code=>deliver(item,code)}/>}
 {view==='done'&&done&&<DeliveredScreen done={done} earn={earn} business={business} more={p.items.length>0} heading={heading} ending={!!p.shift?.busy} endShift={shiftOn&&!p.items.length&&!p.loadFailed?()=>{void p.shift?.end().then(()=>{setDone(null);setView('list');});}:null} onContinue={()=>{setDone(null);setView('list');}}/>}
 {!full&&<div className={'fp-page-heading'+(view==='deposit'?' fp-account-heading fp-earn-heading fp-deposit-heading':view==='list'?'':' fp-account-heading')}>{view==='deposit'&&<button type="button" className="fp-icon" aria-label="Volver a Mi cuenta" disabled={busy} onClick={()=>changeView('account')}><Icon name="arrowLeft"/></button>}<div><h1 ref={heading} tabIndex={-1} className={view==='list'&&!p.items.length?'sr-only':undefined}>{TITLE[view]}</h1></div></div>}
 {!full&&!(view==='list'&&unknown)&&alert}
 {noticeMissing&&['list','notices'].includes(view)&&!live&&<p className="fp-warning" role="status">{noticeMissing}</p>}
 {/* «Entregas» with no delivery (Pencil MOaR7, gLJEl) or with several: the cards, and the step bar of the one in progress. */}
 {view==='list'&&!live&&<section className={'fp-home'+(waiting?' waiting':'')} aria-label="Entregas asignadas">{today}
 {p.loading&&!p.items.length&&<p className="fp-info" role="status">Cargando tus entregas…</p>}
 {p.items.length>0&&<div className="fp-delivery-grid">{p.items.map(i=>i.delivery.status==='ASSIGNED'?<article className="fp-panel fp-delivery fp-new-card" key={i.assignment.id}><div className="fp-new-top"><span className="fp-new-icon" aria-hidden="true"><Icon name="bell"/></span><h2>Nuevo envío para ti</h2><strong>Pedido #{i.order.number}</strong></div><p>Recoge en {pickupName(i,business)||'la sucursal de recogida'}</p><p>Lleva a {i.destination.address}</p>{i.payment?.cashCollectionRequired&&<p className="fp-new-cash">Cobra {formatMoney(i.payment.amount,i.payment.currency)} en efectivo</p>}{i.delivery.isShared&&<p className="fp-muted">Son {i.delivery.memberCount} pedidos juntos</p>}<div className="fp-contact"><button type="button" className="fp-chip-button fp-outline" disabled={busy} onClick={()=>open(i)}>Ver envío</button><button type="button" className="fp-primary fp-accept" disabled={blocked||!online} aria-busy={p.busyId===i.delivery.id} onClick={()=>void act(i)}>{p.busyId===i.delivery.id?'Procesando…':'Aceptar entrega'}</button></div></article>
 :<article className="fp-panel fp-delivery" key={i.assignment.id}><div className="fp-delivery-top"><strong>Pedido #{i.order.number}</strong>{stepTime(i,now)&&<span>{stepTime(i,now)}</span>}</div><h2>{step(i,business)?.title??label(i.delivery.status)}</h2><p className="fp-sheet-note">{[i.destination.address,kmFromStore(i)].filter(Boolean).join(', ')}</p><CashBox item={i} label="Cobrar en efectivo"/>{i.delivery.isShared&&<p className="fp-muted">Son {i.delivery.memberCount} pedidos juntos</p>}<button type="button" className="fp-chip-button fp-outline" disabled={busy} onClick={()=>open(i)}>Ver envío</button></article>)}</div>}
 {unknown&&<div className="fp-empty-state" role="alert"><span className="fp-empty-icon" aria-hidden="true"><Icon name="wifiOff" size={32}/></span><h2>No pudimos cargar tus entregas</h2><p>Puedes tener un envío asignado. {p.message||'Revisa tu señal e inténtalo otra vez.'}</p>{p.loadFailed==='session'?<button type="button" className="fp-secondary fp-refresh" onClick={()=>void p.onLogout()}>Cerrar sesión</button>:<button type="button" className="fp-secondary fp-refresh" onClick={()=>void p.onRefresh()}><Icon name="refresh" size={20}/>Reintentar</button>}</div>}
 {waiting&&!unknown&&!p.shift?.shift&&<div className="fp-empty-state"><span className="fp-empty-icon" aria-hidden="true"><Icon name="bike" size={32}/></span><h2>No tienes entregas ahora</h2><p>Cuando la tienda te asigne un pedido, el teléfono suena y te muestra el envío, aunque esté bloqueado.</p><p className="fp-tip"><Icon name="battery"/>Deja la app abierta y el GPS activo para recibir envíos cerca de ti.</p></div>}{waiting&&!unknown&&shiftView('body')}
 {!unknown&&(!waiting||!p.shift?.shift)&&<button type="button" className="fp-secondary fp-refresh" disabled={busy} onClick={()=>void p.onRefresh()}><Icon name="refresh" size={20}/>{p.loading?'Actualizando…':'Actualizar entregas'}</button>}
 {waiting&&shiftView('bar')}{lone&&<div className="fp-actionbar fp-list-bar"><Progress item={lone}/><StepButton item={lone} online={online} blocked={blocked} working={p.busyId===lone.delivery.id} onAct={()=>void act(lone)}/></div>}</section>}
 {view==='notices'&&<section className="fp-notices" aria-label="Avisos recibidos">{noticesError&&<p className="fp-warning" role="alert">{noticesError}</p>}{notices===null&&!noticesError&&<p className="fp-info" role="status">Cargando avisos…</p>}{notices&&!notices.length&&<div className="fp-panel fp-empty"><Icon name="bell"/><h2>No tienes avisos</h2><p>Aquí verás las notificaciones de los últimos 30 días.</p></div>}
 {!!notices?.length&&<div className="fp-notice-list">{notices.map(n=>{const active=!!n.deliveryId&&p.items.some(i=>i.delivery.id===n.deliveryId);return <article className={'fp-notice'+(active?' active':'')} key={n.id}><span aria-hidden="true"><Icon name={n.deliveryStatus==='DELIVERED'?'boxCheck':n.deliveryId?'box':'bell'} size={20}/></span><div><h2>{noticeTitle(n.title)}{n.orderNumber!==null?`, pedido #${n.orderNumber}`:''}</h2><p>{n.body}</p><small>{noticeWhen(n.createdAt)}{n.deliveryStatus?'. '+(active&&n.deliveryStatus!=='ASSIGNED'?'En curso':label(n.deliveryStatus)):''}</small>{active&&<button type="button" className="fp-primary" disabled={busy} onClick={()=>{setNoticeMissing('');setDetailId(n.deliveryId);changeView('detail');}}>Ver envío</button>}</div></article>;})}</div>}
 <button type="button" className="fp-secondary fp-notices-refresh" disabled={busy} onClick={()=>void refreshNotices()}><Icon name="refresh"/>Actualizar avisos</button></section>}
 {view==='account'&&<section className="fp-account"><dl className="fp-card-list"><div><dt>Nombre</dt><dd>{p.session.driver.displayName}</dd></div>{p.fleets?<div><dt>Trabajando con</dt><dd>{business}</dd></div>:<>{placeName(business,p.session.driver.branches?.join(', '))&&<div><dt>Tienda</dt><dd>{placeName(business,p.session.driver.branches?.join(', '))}</dd></div>}<div><dt>Código</dt><dd>{p.session.driver.code}</dd></div></>}{p.session.driver.vehiclePlate&&<div><dt>Placa</dt><dd>{p.session.driver.vehiclePlate}</dd></div>}</dl>
 {p.fleets&&<DriverFleetsCard link={p.fleets} activeDriverId={p.session.driver.id} busyOrder={p.items[0]?.order.number??null} disabled={busy}/>}
 {p.apiToken&&<button type="button" className="fp-account-link" onClick={()=>changeView('deposit')}><Icon name="bank"/><span><strong>Cuenta para depósitos</strong><small>{!earn?'Donde FastPay te deposita':!earn.account?'Sin registrar':`${bankName(earn.account.bank)}, terminada en ${earn.account.lastDigits}${earn.account.status==='CONFIRMED'?'':', en revisión'}`}</small></span><Icon name="right" size={20}/></button>}
 <div className="fp-phone-state"><h2>Para recibir envíos</h2>{notifyAllowed!==null&&<div><Icon name={notifyAllowed?'bell':'alert'} size={20}/><p className={notifyAllowed?undefined:'off'}><strong>{notifyAllowed?'Notificaciones':'Notificaciones bloqueadas'}</strong>{!notifyAllowed&&<small>Actívalas en los ajustes del teléfono para saber cuándo te asignan un envío.</small>}</p>{notifyAllowed&&<b>Permitidas</b>}</div>}
 <div><Icon name={locationOn?'nav':'pinOff'} size={20}/><p className={locationOn?undefined:'off'}><strong>{locationOn?'Ubicación':'Ubicación apagada'}</strong>{!locationOn&&<small>{located==='refused'?'Actívala en los ajustes del teléfono, en Ubicación.':'Sin ella la tienda no ve tu recorrido.'}</small>}</p>{locationOn?<b>Permitida</b>:<button type="button" onClick={()=>void askLocation()}>Activar</button>}</div></div>
 <button type="button" className="fp-chip-button fp-logout" disabled={busy} onClick={()=>void p.onLogout()}><Icon name="logout"/>Cerrar sesión</button><AppVersionLabel className="fp-muted fp-app-version"/></section>}
 {view==='earnings'&&p.apiToken&&<DriverEarningsView token={p.apiToken} onAccount={()=>changeView('deposit')}/>}
 {view==='deposit'&&p.apiToken&&<DriverPayoutAccount token={p.apiToken} onBack={()=>changeView('account')}/>}
 {tabs&&<nav className="fp-bottom-nav" aria-label="Navegación principal">{([{key:'list',name:'Entregas',icon:'box'},{key:'earnings',name:'Ganancias',icon:'wallet'},{key:'notices',name:'Avisos',icon:'bell'},{key:'account',name:'Cuenta',icon:'user'}] as const).filter(v=>v.key!=='earnings'||p.apiToken).map(v=><button type="button" key={v.key} disabled={busy} aria-current={view===v.key||(view==='detail'&&v.key==='list')?'page':undefined} onClick={()=>changeView(v.key)}><Icon name={v.icon}/>{v.name}</button>)}</nav>}
 </div></>;
}
