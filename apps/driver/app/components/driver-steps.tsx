"use client";
import {useEffect,useRef,useState,type FormEvent,type ReactNode,type Ref} from 'react';
import type {DriverActiveDelivery,DriverEarnings} from '../../lib/flash-api';
import {cashSuggestions,firstName,parseAmount,toWhom} from '../../lib/delivery-steps';
import {stepTime} from '../../lib/delivery-labels';
import {formatMoney} from '../../lib/money';
import {Contact,Progress} from './driver-delivery-screen';
import {Icon} from './driver-icons';

type Item=DriverActiveDelivery;
type StepProps={item:Item;now:number;online:boolean;blocked:boolean;alert:ReactNode;heading:Ref<HTMLHeadingElement>;onBack:()=>void};
/** True when the API confirmed it; a text is the error to show next to the field; nothing, that the page already shows why. */
export type StepResult=true|string|void;

/** A step in its own page: back button, order and the time of the last step. */
function StepPage({item,note,blocked,heading,alert,onBack,onSubmit,bar,children}:{item:Item;note:string|null;blocked:boolean;heading:Ref<HTMLHeadingElement>;alert:ReactNode;onBack:()=>void;onSubmit:(e:FormEvent)=>void;bar:ReactNode;children:ReactNode}){
  return <form className="fp-step" onSubmit={onSubmit} noValidate>
    <div className="fp-step-head"><button type="button" className="fp-back" aria-label="Volver al envío" disabled={blocked} onClick={onBack}><Icon name="arrowLeft" size={24}/></button><h1 ref={heading} tabIndex={-1}>Pedido #{item.order.number}</h1>{note&&<span>{note}</span>}</div>
    <div className="fp-step-body">{alert}{children}</div>
    <div className="fp-live-bar"><Progress item={item}/>{bar}</div>
  </form>;
}

function Submit({icon,label,busy,disabled,online}:{icon:'cash'|'checkCircle';label:string;busy:boolean;disabled:boolean;online:boolean}){
  if(!online)return <button type="submit" className="fp-primary fp-next" disabled><Icon name="wifiOff"/>Esperando conexión</button>;
  return <button type="submit" className="fp-primary fp-next" disabled={disabled} aria-busy={busy}>{busy?'Procesando…':<><Icon name={icon}/>{label}</>}</button>;
}

/** Cash on delivery (Pencil dvnhx, af4e9). */
export function CashStep({item,now,online,blocked,alert,heading,onBack,onCash}:StepProps&{onCash:(amount:string)=>Promise<StepResult>}){
  const [amount,setAmount]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const flight=useRef(false),input=useRef<HTMLInputElement>(null);
  // The field is off while sending: the driver goes back to it after each failed try.
  const [tries,setTries]=useState(0);
  useEffect(()=>{if(tries)input.current?.focus();},[tries]);
  const payment=item.payment;
  if(!payment)return null;
  const who=firstName(item),money=(v:number)=>formatMoney(v,payment.currency);
  const given=parseAmount(amount),change=given===null?null:Math.round((given-payment.amount)*100)/100,short=change!==null&&change<0;
  async function submit(e:FormEvent){
    e.preventDefault();
    if(blocked||!online||flight.current)return;
    if(given===null||short){setError('Escribe cuánto te dio, en bolivianos.');setTries(n=>n+1);return;}
    flight.current=true;setBusy(true);setError('');
    try{const r=await onCash(String(given));if(r!==true){setError(r||'');setTries(n=>n+1);}}
    finally{flight.current=false;setBusy(false);}
  }
  const pick=(v:string)=>{setAmount(v);setError('');};
  const problem=short?`Faltan ${money(-change)} para completar el total.`:error;
  return <StepPage item={item} note={stepTime(item,now)} blocked={busy} heading={heading} alert={alert} onBack={onBack} onSubmit={submit}
    bar={<Submit icon="cash" label="Registrar cobro" busy={busy} disabled={blocked||busy||short} online={online}/>}>
    <div className="fp-step-card">
      <h2>Cobra {money(payment.amount)} {toWhom(who)}</h2>
      <div className="fp-cash big"><span>Total a cobrar en efectivo</span><strong>{money(payment.amount)}</strong></div>
      <div className="fp-given">
        <label htmlFor="cash-received">¿Cuánto te dio?</label>
        <div className="fp-bills" role="group" aria-label="Montos rápidos">{cashSuggestions(payment.amount).map(v=><button type="button" key={v} aria-pressed={given===v} disabled={blocked||busy} onClick={()=>pick(String(v))}>{money(v)}</button>)}</div>
        <div className={'fp-money-input'+(problem?' bad':'')}><span aria-hidden="true">{payment.currency==='BOB'?'Bs':payment.currency}</span><input ref={input} id="cash-received" value={amount} onChange={e=>pick(e.target.value)} inputMode="decimal" autoComplete="off" disabled={blocked||busy} aria-invalid={!!problem} aria-describedby="cash-result"/></div>
        <div id="cash-result" aria-live="polite">{problem?<p className="fp-error"><Icon name="alert" size={20}/>{problem}</p>:change!==null?<p className="fp-change-line">{change===0?'Te dio el monto exacto':`Dale ${toWhom(who)} ${money(change)} de cambio`}</p>:null}</div>
      </div>
      <Contact phone={item.recipient.phone} who={who} online={online}/>
    </div>
  </StepPage>;
}

/** Delivery code (Pencil Zcgzf). */
export function CodeStep({item,now,online,blocked,alert,heading,onBack,onDeliver}:StepProps&{onDeliver:(code:string)=>Promise<StepResult>}){
  const [code,setCode]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const flight=useRef(false),input=useRef<HTMLInputElement>(null);
  const [tries,setTries]=useState(0);
  useEffect(()=>{if(tries)input.current?.focus();},[tries]);
  const who=firstName(item);
  async function submit(e:FormEvent){
    e.preventDefault();
    if(blocked||!online||flight.current)return;
    if(!/^\d{4}$/.test(code)){setError('Escribe los 4 dígitos del código.');setTries(n=>n+1);return;}
    flight.current=true;setBusy(true);setError('');
    try{const r=await onDeliver(code);if(r!==true){setError(r||'');setTries(n=>n+1);}}
    finally{flight.current=false;setBusy(false);}
  }
  const collected=item.payment&&!item.payment.cashCollectionRequired?`Cobrado ${formatMoney(item.payment.amount,item.payment.currency)}`:null;
  return <StepPage item={item} note={collected??stepTime(item,now)} blocked={busy} heading={heading} alert={alert} onBack={onBack} onSubmit={submit}
    bar={<Submit icon="checkCircle" label="Entregar pedido" busy={busy} disabled={blocked||busy||(!!error&&code.length===4)} online={online}/>}>
    <div className="fp-step-card">
      <h2>Pide {toWhom(who)} su código de entrega</h2>
      <div className="fp-code"><label htmlFor="delivery-code" className="sr-only">Código de entrega</label>
        <input ref={input} id="delivery-code" className="fp-code-input" value={code} onChange={e=>{setCode(e.target.value.replace(/\D/g,'').slice(0,4));setError('');}} maxLength={4} inputMode="numeric" autoComplete="off" disabled={blocked||busy} aria-invalid={!!error} aria-describedby={error?'code-error code-help':'code-help'}/>
        <div className="fp-code-cells" aria-hidden="true">{[0,1,2,3].map(k=><span key={k} className={k===Math.min(code.length,3)?'current':undefined}>{code[k]??''}</span>)}</div></div>
      {error&&<p className="fp-error" role="alert" id="code-error"><Icon name="alert" size={20}/>{error}</p>}
      <Contact phone={item.recipient.phone} who={who} online={online}/>
    </div>
    <p className="fp-code-note" id="code-help"><Icon name="info" size={20}/>{who==='el cliente'?'El cliente':who} ve el código de 4 dígitos en el seguimiento de su pedido. No le pidas su código de recuperación.</p>
  </StepPage>;
}

export type Delivered={orderNumber:string;whose:string;at:string;pay:number|null};

/** «Pedido entregado» (Pencil aIhrz): what it paid, the day so far and the cash to hand in. */
export function DeliveredScreen({done,earn,business,more,endShift,ending,heading,onContinue}:{done:Delivered;earn:DriverEarnings|null;business:string;more:boolean;endShift:(()=>void)|null;ending:boolean;heading:Ref<HTMLHeadingElement>;onContinue:()=>void}){
  useEffect(()=>{navigator.vibrate?.(120);},[]);
  return <section className="fp-done">
    <div className="fp-done-body">
      <span className="fp-done-icon" aria-hidden="true"><Icon name="check" size={40}/></span>
      <div><h1 ref={heading} tabIndex={-1}>Entregaste el pedido {done.whose}</h1><p>Pedido #{done.orderNumber}, a las {done.at}</p></div>
      {(done.pay!==null||earn)&&<div className="fp-earn-card bare">
        {done.pay!==null&&<div><span><strong>Ganaste con este envío</strong></span><b className="ok">{formatMoney(done.pay)}</b></div>}
        {earn&&<div><span><strong>Hoy</strong><small>{earn.today.deliveries} {earn.today.deliveries===1?'envío entregado':'envíos entregados'}</small></span><b>{formatMoney(earn.today.earnings)}</b></div>}
      </div>}
      {earn&&earn.owedCash>0&&<div className="fp-owed"><Icon name="cash" size={24}/><div><strong>Tienes {formatMoney(earn.owedCash)} por rendir</strong><p>Entrégalos en {earn.store||business} antes de las 23:59 para que no se descuenten de tu depósito.</p></div></div>}
    </div>
    <div className="fp-live-bar"><button type="button" className="fp-primary fp-next" disabled={ending} onClick={onContinue}><Icon name={more?'box':'bike'}/>{more?'Ver mis entregas':'Recibir más envíos'}</button>
      {endShift&&<button type="button" className="fp-later" disabled={ending} onClick={endShift}>{ending?'Procesando…':'Terminar turno'}</button>}</div>
  </section>;
}
