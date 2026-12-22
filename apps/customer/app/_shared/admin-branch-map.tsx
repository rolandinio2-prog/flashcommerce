'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {GOOGLE_MAP_ID,loadPickerMapLibraries} from '../../lib/google-maps';
import {containMapGestures} from '../../lib/map-gestures';
import {createDraggableMarker,type DraggableMarker} from '../../lib/draggable-map-marker';
import styles from './admin-branch-location.module.css';
export type BranchPoint={latitude:number;longitude:number};

/** Lote MAPA «Ubicación de la sucursal» (design fastpay-web.pen: He3Zb in r53Gm). The store point is dragged
 *  (Advanced Marker) and the map pans freely; dragging and off-screen states reuse the app's (WAE5d, Wa8Ng, W9Vcs).
 *  `fallbackCenter` centers the map (without choosing a point) while `point` is still empty. */
const STORE_SVG='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 7l2-4h16l2 4"/><path d="M4 7v13h16V7"/><path d="M2 7h20"/><path d="M9 20v-6h6v6"/></svg>';
const near=(a:BranchPoint,b:BranchPoint)=>Math.abs(a.latitude-b.latitude)<5e-7&&Math.abs(a.longitude-b.longitude)<5e-7;

export default function AdminBranchMap({point,onChange,disabled,fallbackCenter}:{point:BranchPoint|null;onChange:(p:BranchPoint)=>void;disabled:boolean;fallbackCenter?:BranchPoint|null}) {
  const container=useRef<HTMLDivElement>(null),map=useRef<google.maps.Map|null>(null),markerLib=useRef<google.maps.MarkerLibrary|null>(null);
  const marker=useRef<DraggableMarker|null>(null),alive=useRef(false),manual=useRef(0);
  const onChangeRef=useRef(onChange),disabledRef=useRef(disabled);
  const initial=useRef(point),gpsBusy=useRef(false);
  const latestPoint=useRef(point);
  // Keep the latest props for map listeners/GPS callbacks (synced before any other effect or event).
  useLayoutEffect(()=>{onChangeRef.current=onChange;disabledRef.current=disabled;latestPoint.current=point;});
  const [ready,setReady]=useState(false),[locating,setLocating]=useState(false),[dragging,setDragging]=useState(false),[hidden,setHidden]=useState(false),[error,setError]=useState('');
  const choose=(p:BranchPoint)=>{if(disabledRef.current)return;manual.current++;onChangeRef.current(p);};

  useEffect(()=>{
    let disposed=false;alive.current=true;const listeners:google.maps.MapsEventListener[]=[];let release:(()=>void)|undefined;
    void loadPickerMapLibraries(process.env.NEXT_PUBLIC_FLASH_GOOGLE_MAPS_API_KEY??'').then(({maps,marker:lib})=>{
      if(disposed||!container.current)return;
      const m=new maps.Map(container.current,{center:initial.current?{lat:initial.current.latitude,lng:initial.current.longitude}:{lat:0,lng:0},zoom:initial.current?17:2,minZoom:2,maxZoom:20,gestureHandling:'greedy',mapId:GOOGLE_MAP_ID,streetViewControl:false,mapTypeControl:false,fullscreenControl:false,clickableIcons:false});
      map.current=m;markerLib.current=lib;release=containMapGestures(container.current);
      // Until there is a point, a tap chooses it; afterwards the marker owns taps.
      listeners.push(m.addListener('click',(e:google.maps.MapMouseEvent)=>{if(!marker.current&&e.latLng)choose({latitude:e.latLng.lat(),longitude:e.latLng.lng()});}));
      listeners.push(m.addListener('idle',()=>setHidden(!(marker.current?.inView()??true))));
      setReady(true);
    }).catch(()=>{if(!disposed)setError('No se pudo cargar el mapa. Puedes ingresar las coordenadas manualmente o volver a abrirlo.');});
    return()=>{disposed=true;alive.current=false;release?.();listeners.forEach(l=>l.remove());marker.current?.dispose();marker.current=null;map.current?.unbindAll();map.current=null;};
  },[]);

  // The point comes from the props (saved value, typed coordinates, GPS, a drop): place the marker there.
  useEffect(()=>{
    if(!ready||!point||!map.current||!markerLib.current)return;
    if(!marker.current){
      const pin=document.createElement('div');pin.className=styles.storePoint;pin.innerHTML=STORE_SVG;
      marker.current=createDraggableMarker(map.current,markerLib.current,pin,point,'Punto de la tienda. Arrástralo o muévelo con las flechas.',{
        onPickUp:()=>setDragging(true),
        onDrop:p=>{setDragging(false);setHidden(false);if(disabledRef.current){const back=latestPoint.current;if(back)marker.current?.setPoint(back);return;}choose(p);},
      });
      marker.current.setEnabled(!disabledRef.current);
      return;
    }
    const current=marker.current.getPoint();
    if(!current||!near(current,point)){marker.current.setPoint(point);if(!marker.current.inView())map.current.panTo({lat:point.latitude,lng:point.longitude});}
  },[point?.latitude,point?.longitude,ready]);// eslint-disable-line react-hooks/exhaustive-deps -- the marker follows the coordinates only
  useEffect(()=>{marker.current?.setEnabled(!disabled);},[disabled]);
  useEffect(()=>{if(ready&&!point&&fallbackCenter){map.current?.setCenter({lat:fallbackCenter.latitude,lng:fallbackCenter.longitude});map.current?.setZoom(15);}},[ready,point,fallbackCenter?.latitude,fallbackCenter?.longitude]);// eslint-disable-line react-hooks/exhaustive-deps -- recenters on the coordinates only

  function showPoint(){const p=marker.current?.getPoint();if(p)map.current?.panTo({lat:p.latitude,lng:p.longitude});}
  function locate(){
    if(disabled||gpsBusy.current)return;
    if(!navigator.geolocation){setError('Este navegador no permite obtener la ubicación. Selecciónala en el mapa.');return;}
    gpsBusy.current=true;setLocating(true);setError('');const version=manual.current,startedAtPoint=JSON.stringify(latestPoint.current);
    navigator.geolocation.getCurrentPosition(position=>{
      if(!alive.current)return;gpsBusy.current=false;setLocating(false);
      if(disabledRef.current||version!==manual.current||startedAtPoint!==JSON.stringify(latestPoint.current))return;
      const p={latitude:position.coords.latitude,longitude:position.coords.longitude};
      if(!Number.isFinite(p.latitude)||!Number.isFinite(p.longitude))return;
      onChangeRef.current(p);map.current?.setCenter({lat:p.latitude,lng:p.longitude});map.current?.setZoom(18);
    },()=>{if(alive.current){gpsBusy.current=false;setLocating(false);setError('No pudimos obtener tu ubicación. Puedes elegirla en el mapa o ingresar las coordenadas.');}}, {enableHighAccuracy:true,timeout:10000,maximumAge:0});
  }
  const hint=dragging?'Suelta el punto en la puerta por donde sale el repartidor.':hidden?'El punto quedó fuera de la vista; sigue guardado así hasta que lo muevas.':ready?'Arrastra el punto o toca el lugar en el mapa.':error?'Mapa no disponible':'Cargando mapa…';
  return <><div className={styles.mapShell}><div className={styles.mapArea}><div ref={container} className={styles.map} aria-label="Mapa de ubicación de la sucursal"/>
      {ready&&<div className={styles.mapTools}>
        <button type="button" className={styles.mapTool} onClick={locate} disabled={disabled||locating}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/></svg>
          {locating?'Ubicando…':'Usar mi ubicación'}
        </button>
        {hidden&&!dragging&&<button type="button" className={styles.mapTool} onClick={showPoint}>Ver el punto</button>}
      </div>}
      {disabled&&<div className={styles.mapBlock}>Edición deshabilitada</div>}</div>
    <div className={styles.mapBar}><span className={styles.hint} role="status">{hint}</span></div></div>
    {error&&<p role="status" className={`${styles.notice} ${styles.error}`}>{error}</p>}<p className={styles.hint}>Usa tu ubicación solo si estás en la sucursal. Revisa el punto antes de guardar.</p></>;
}
