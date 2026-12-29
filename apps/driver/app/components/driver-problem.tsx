"use client";
import {useEffect,useId,useRef,useState} from 'react';
import type {DriverActiveDelivery,DriverProblemReason} from '../../lib/flash-api';
import {firstName} from '../../lib/delivery-steps';
import {Icon} from './driver-icons';

/** «¿Qué pasó con el pedido?» (Pencil GSrHU, PBd0X): tells the store; the delivery stays with the driver. */
export function ProblemSheet({item,onReport,onClose}:{item:DriverActiveDelivery;onReport:(reason:DriverProblemReason)=>Promise<true|string>;onClose:(sent:boolean)=>void}){
  const box=useRef<HTMLDialogElement>(null),id=useId(),sending=useRef(false);
  const [reason,setReason]=useState<DriverProblemReason|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{const d=box.current;if(d&&!d.open)d.showModal();},[]);
  const name=firstName(item),who=name.charAt(0).toUpperCase()+name.slice(1);
  const reasons:[DriverProblemReason,string][]=[['NO_ANSWER',`${who} no contesta`],['ADDRESS','No encuentro la dirección'],['REFUSED',`${who} ya no quiere el pedido`],['INCIDENT','Tuve un percance en el camino']];
  // Closed before it leaves the page: the browser then gives the focus back to «Problema».
  const leave=(sent:boolean)=>{box.current?.close();onClose(sent);};
  const close=()=>{if(!sending.current)leave(false);};
  async function send(){
    if(!reason||sending.current)return;
    sending.current=true;setBusy(true);setError('');
    const result=await onReport(reason);
    sending.current=false;setBusy(false);
    if(result===true)leave(true);else setError(result);
  }
  return <dialog ref={box} className="fp-problem" aria-labelledby={`${id}-title`} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget)close();}}>
    <form onSubmit={e=>{e.preventDefault();void send();}}>
      <div className="fp-problem-head"><h2 id={`${id}-title`}>¿Qué pasó con el pedido #{item.order.number}?</h2><button type="button" className="fp-problem-close" aria-label="Cerrar" disabled={busy} onClick={close}><Icon name="x"/></button></div>
      <div className="fp-problem-reasons" role="radiogroup" aria-labelledby={`${id}-title`}>{reasons.map(([value,text])=><label key={value}><input type="radio" name={`${id}-reason`} checked={reason===value} disabled={busy} onChange={()=>setReason(value)}/><span>{text}</span></label>)}</div>
      {!error&&<p>La tienda recibe el aviso al momento. El pedido sigue contigo mientras tanto.</p>}
      {error&&<p className="fp-error" role="alert"><Icon name="alert" size={20}/>{error}</p>}
      <button type="submit" className="fp-primary fp-next" disabled={!reason||busy} aria-busy={busy}>{busy?'Avisando…':<><Icon name="send"/>Avisar a la tienda</>}</button>
    </form>
  </dialog>;
}
