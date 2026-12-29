"use client";

import {useEffect,useRef,useState} from "react";
import {useResetOnChange} from "../../lib/use-reset-on-change";
import {loadDriverMapLibraries} from "../../lib/google-maps";
import {containMapGestures} from "../../lib/map-gestures";
import type {DriverJourney,DriverMapRoute,DriverNavigation,JourneyPoint} from "@/lib/flash-api";

type Props={
  tenantCode:string;
  pickupName:string;
  deliveryId:string;
  currentLocation:JourneyPoint|null;
  branchOrigin?:(JourneyPoint&{name:string})|null;
  destination:JourneyPoint;
  journey:DriverJourney|null;
  navigation:DriverNavigation|null;
  baseRoute?:DriverMapRoute["baseRoute"]|null;
};
const latLng=(p:JourneyPoint)=>({lat:p.latitude,lng:p.longitude});

/** Google draws the pins and lines, so it needs the values of --ok, --tinta, --primario, --piedra and --blanco. */
const COLOR={driver:"#0A7A45",store:"#141820",customer:"#D62828",travelled:"#5B6170",white:"#FFFFFF"};
const SHAPE={
  driver:'<path d="M5.5 20a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM18.5 20a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2ZM12 17.5V14l-3-3 4-3 2 3h2"/>',
  store:'<path d="M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M9 20v-6h6v6"/>',
  customer:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0"/>',
};
function pin(kind:keyof typeof SHAPE):google.maps.Icon{
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20.5" fill="${COLOR[kind]}" stroke="${COLOR.white}" stroke-width="3"/><g transform="translate(11 11) scale(.917)" fill="none" stroke="${COLOR.white}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${SHAPE[kind]}</g></svg>`;
  return {url:`data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,scaledSize:new google.maps.Size(44,44),anchor:new google.maps.Point(22,22)};
}

/** Map of the delivery screen (Pencil HoyJI, U16YSu, tHkGi): the store, the customer, the driver and what is left of the route. */
export default function DriverTrackingMap({tenantCode,pickupName,deliveryId,currentLocation,destination,branchOrigin,journey,navigation,baseRoute}:Props){
  const container=useRef<HTMLDivElement|null>(null);
  const driver=useRef<google.maps.Marker|null>(null),customer=useRef<google.maps.Marker|null>(null),store=useRef<google.maps.Marker|null>(null);
  const fitted=useRef(false);
  const [map,setMap]=useState<google.maps.Map|null>(null);
  const [failed,setFailed]=useState(false);
  const driverKnown=Boolean(currentLocation);
  useEffect(()=>{fitted.current=false;},[driverKnown,branchOrigin?.latitude,branchOrigin?.longitude,baseRoute?.identity,baseRoute?.route?.encodedPolyline]);

  useResetOnChange([deliveryId,tenantCode],()=>setMap(null));
  useEffect(()=>{
    let cancelled=false;
    let instance:google.maps.Map|null=null;
    fitted.current=false;
    const releaseGestures=container.current?containMapGestures(container.current):()=>{};
    void loadDriverMapLibraries(process.env.NEXT_PUBLIC_FLASH_GOOGLE_MAPS_API_KEY??"").then(({maps})=>{
      if(cancelled||!container.current)return;
      instance=new maps.Map(container.current,{zoom:15,center:latLng(currentLocation??branchOrigin??destination),gestureHandling:"greedy",disableDefaultUI:true,minZoom:3,maxZoom:20,clickableIcons:false});
      customer.current=new google.maps.Marker({map:instance,icon:pin("customer"),title:"Punto de entrega",zIndex:2});
      store.current=new google.maps.Marker({map:instance,icon:pin("store"),title:"Recojo",zIndex:3});
      driver.current=new google.maps.Marker({map:instance,icon:pin("driver"),title:"Tu ubicación",zIndex:4});
      setFailed(false);setMap(instance);
    }).catch(()=>{if(!cancelled)setFailed(true);});
    return()=>{
      cancelled=true;releaseGestures();
      for(const marker of [driver,customer,store]){marker.current?.setMap(null);marker.current=null;}
      if(instance)google.maps.event.clearInstanceListeners(instance);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the map is created once per delivery; the effects below move the pins
  },[deliveryId,tenantCode]);

  useEffect(()=>{
    if(!map)return;
    driver.current?.setVisible(Boolean(currentLocation));
    if(currentLocation)driver.current?.setPosition(latLng(currentLocation));
    store.current?.setVisible(Boolean(branchOrigin));
    if(branchOrigin){store.current?.setPosition(latLng(branchOrigin));store.current?.setTitle(`Recoger en ${pickupName||branchOrigin.name}`);}
    customer.current?.setPosition(latLng(destination));
    if(!fitted.current){
      const bounds=new google.maps.LatLngBounds();
      for(const p of [currentLocation,branchOrigin,destination,...(baseRoute?.path??[])])if(p)bounds.extend(latLng(p));
      map.fitBounds(bounds,{top:76,bottom:88,left:40,right:40});fitted.current=true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- compares coordinates, not object identity
  },[map,currentLocation?.latitude,currentLocation?.longitude,destination.latitude,destination.longitude,branchOrigin?.latitude,branchOrigin?.longitude,branchOrigin?.name,pickupName,baseRoute?.identity,baseRoute?.route?.encodedPolyline]);

  useEffect(()=>{
    if(!map)return;
    const lines:google.maps.Polyline[]=[];
    const line=(path:JourneyPoint[],strokeColor:string,strokeOpacity:number,zIndex:number)=>{if(path.length>=2)lines.push(new google.maps.Polyline({map,path:path.map(latLng),strokeColor,strokeWeight:6,strokeOpacity,zIndex}));};
    if(!((navigation?.revision??0)>0))line(baseRoute?.path??[],COLOR.customer,1,0);
    for(const segment of journey?.segments??[])line(segment,COLOR.travelled,0.6,2);
    line(navigation?.remainingPath??[],COLOR.customer,navigation?.status==="READY"?1:0.5,1);
    return()=>{for(const l of lines)l.setMap(null);};
  },[map,journey,navigation,baseRoute]);

  return <>
    <div data-driver-interactive-map="true" ref={container} className="fp-map" role="group" aria-label="Mapa del envío"/>
    {failed&&<p className="fp-map-failed" role="alert">No pudimos cargar el mapa. Usa «Cómo llegar» para abrir la ruta.</p>}
  </>;
}
