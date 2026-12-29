'use client';
import { useResetOnChange } from '../../../../lib/use-reset-on-change';
import {useEffect,useRef,useState} from 'react';
import {FlashApiError,getStaffBranchLocation,saveStaffBranchLocation,type StaffBranchLocation} from '../../../../lib/flash-api';
import AdminBranchMap from '../../../_shared/admin-branch-map';
import { askConfirm } from '../../../_shared/confirm-dialog';
import a from './admin-shell.module.css';
import s from './admin.module.css';

function parsePoint(latitude:string,longitude:string){
  if(!latitude.trim()||!longitude.trim())return null;
  const lat=Number(latitude),lng=Number(longitude);
  return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{latitude:lat,longitude:lng}:null;
}
/** T8 «Sucursal» (gkqL6): the point every shipping cost is measured from. */
export default function AdminBranchLocationPanel({tenantCode,branchCode}:{tenantCode:string;branchCode:string}){
  const [saved,setSaved]=useState<StaffBranchLocation|null>(null),[address,setAddress]=useState(''),[latitude,setLatitude]=useState(''),[longitude,setLongitude]=useState('');
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reloadRequired,setReloadRequired]=useState(false),[loadVersion,setLoadVersion]=useState(0);
  const oneFlight=useRef(false),alive=useRef(false),generation=useRef(0);
  const point=parsePoint(latitude,longitude),cleanAddress=address.trim().replace(/\s+/g,' ');
  const dirty=!!saved&&(cleanAddress!==saved.address||(point?.latitude??null)!==saved.latitude||(point?.longitude??null)!==saved.longitude);
  const valid=cleanAddress.length>=8&&cleanAddress.length<=400&&!!point;
  function populate(value:StaffBranchLocation){setSaved(value);setAddress(value.address);setLatitude(value.latitude===null?'':String(value.latitude));setLongitude(value.longitude===null?'':String(value.longitude));}
  useResetOnChange([tenantCode,branchCode,loadVersion],()=>{setLoading(true);setSaved(null);setError('');setNotice('');setReloadRequired(false);});
  useEffect(()=>{
    alive.current=true;const id=++generation.current;const controller=new AbortController();
    getStaffBranchLocation(controller.signal).then(value=>{if(!alive.current||generation.current!==id)return;if(value.tenantCode!==tenantCode||value.branchCode!==branchCode)throw Error('scope');populate(value);}).catch(()=>{if(alive.current&&generation.current===id&&!controller.signal.aborted)setError('No pudimos cargar la sucursal. Verifica tu sesión de administrador y vuelve a cargar.');}).finally(()=>{if(alive.current&&generation.current===id)setLoading(false);});
    return()=>{alive.current=false;generation.current++;controller.abort();};
  },[tenantCode,branchCode,loadVersion]);
  useEffect(()=>{if(!dirty||busy)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty,busy]);
  async function save(){
    if(oneFlight.current||loading||reloadRequired||!saved||!valid||!point||!dirty)return;
    oneFlight.current=true;setBusy(true);setError('');setNotice('');const id=generation.current;
    try{const value=await saveStaffBranchLocation({address:cleanAddress,...point,revision:saved.revision});
      if(!alive.current||generation.current!==id)return;
      if(value.tenantCode!==tenantCode||value.branchCode!==branchCode)throw Error('scope');
      populate(value);setNotice('Dirección y ubicación guardadas correctamente.');
    }catch(cause){if(alive.current&&generation.current===id){setReloadRequired(true);setError(cause instanceof FlashApiError&&cause.status===409?'La sucursal cambió en otra sesión. Recarga los datos y revisa los cambios.':cause instanceof FlashApiError&&[401,403].includes(cause.status)?'La sesión venció o no tienes permiso. Inicia sesión como administrador y recarga los datos.':'No pudimos confirmar el guardado. Recarga los datos para comprobar el resultado antes de volver a guardar.');}}
    finally{oneFlight.current=false;if(alive.current&&generation.current===id)setBusy(false);}
  }
  async function reload(){if(busy)return;if(dirty&&!await askConfirm({title:'¿Recargar los datos guardados?',body:'Se descarta lo que editaste aquí.',ok:'Recargar',cancel:'Seguir editando',danger:true}))return;setLoadVersion(v=>v+1);}
  function changed(){setNotice('');}
  return <section className={s.card} aria-labelledby="branch-location-title">
    <div className={s.cardHead}><h2 id="branch-location-title" className={s.cardTitle}>Ubicación</h2><p className={s.help}>Desde este punto calculamos el costo y el tiempo de cada envío. Marca la puerta por donde salen los pedidos.</p></div>
    {loading?<p role="status" className={s.help}>Cargando datos de la sucursal…</p>:!saved?<><p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p><div><button className={a.button} type="button" onClick={()=>void reload()}>Volver a cargar</button></div></>:<form className={a.stack} onSubmit={e=>{e.preventDefault();void save();}}>
      <div><AdminBranchMap point={point} onChange={p=>{if(!busy&&!reloadRequired){setLatitude(p.latitude.toFixed(6));setLongitude(p.longitude.toFixed(6));changed();}}} disabled={busy||reloadRequired}/></div>
      <label className={s.label}>Dirección completa<textarea className={s.input} rows={2} required minLength={8} maxLength={400} disabled={busy||reloadRequired} placeholder="Calle o avenida, número, zona y ciudad" value={address} onChange={e=>{setAddress(e.target.value);changed();}}/></label>
      <div className={s.formRow2}>
        <label className={s.label}>Latitud<input className={s.input} type="number" step="any" min="-90" max="90" required disabled={busy||reloadRequired} value={latitude} onChange={e=>{setLatitude(e.target.value);changed();}}/></label>
        <label className={s.label}>Longitud<input className={s.input} type="number" step="any" min="-180" max="180" required disabled={busy||reloadRequired} value={longitude} onChange={e=>{setLongitude(e.target.value);changed();}}/></label>
      </div>
      {!saved.deliveryEnabled&&<p className={s.help}>Los envíos a domicilio están apagados. Después de guardar la ubicación, enciéndelos en «Envíos».</p>}
      {dirty&&!busy&&!error&&<p className={s.help}>Tienes cambios sin guardar. Quien ya cotizó su envío tendrá que calcularlo otra vez.</p>}
      {error&&<p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}{notice&&<p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}
      <div className={s.end}>{(dirty||reloadRequired)&&<button className={a.button} type="button" disabled={busy} onClick={()=>void reload()}>Recargar datos</button>}<button className={a.dark} type="submit" disabled={!valid||!dirty||busy||reloadRequired} aria-busy={busy}>{busy?'Guardando…':'Guardar ubicación'}</button></div>
    </form>}
  </section>;
}
