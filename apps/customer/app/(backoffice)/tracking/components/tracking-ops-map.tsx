"use client";

import { useEffect, useRef, useState } from "react";

import type { MapPoint } from "../../../../lib/flash-api";
import { loadTrackingMapLibraries } from "../../../../lib/google-maps";
import s from "./tracking.module.css";

export interface MapDriver {
  id: string;
  label: string;
  point: MapPoint;
  tone: "late" | "ontime" | "pickup";
}

const TONE = { late: "#D62828", ontime: "#0A7A45", pickup: "#5B6170" } as const;

function dot(color: string, square = false) {
  const shape = square
    ? `<rect x="3" y="3" width="26" height="26" rx="8" fill="${color}" stroke="#fff" stroke-width="3"/>`
    : `<circle cx="16" cy="16" r="13" fill="${color}" stroke="#fff" stroke-width="3"/>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32">${shape}</svg>`)}`;
}

/**
 * W3 map: the store, every driver (red when late) and the selected delivery's destination,
 * joined by a line. Points the API does not send are left out; with none, a plain note shows.
 */
export default function TrackingOpsMap({ origin, drivers, destination, selectedId, hasDrivers = true }: {
  origin: MapPoint | null;
  drivers: MapDriver[];
  destination: MapPoint | null;
  selectedId: string | null;
  /** V6: without FastPay drivers the map only shows the store and the destination. */
  hasDrivers?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const markers = useRef<google.maps.Marker[]>([]);
  const line = useRef<google.maps.Polyline | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    void loadTrackingMapLibraries(process.env.NEXT_PUBLIC_FLASH_GOOGLE_MAPS_API_KEY ?? "")
      .then(({ maps }) => {
        if (disposed || !box.current) return;
        map.current = new maps.Map(box.current, {
          center: { lat: -17.7833, lng: -63.1821 },
          zoom: 13,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
          clickableIcons: false,
        });
        setReady(true);
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
      markers.current.forEach((m) => m.setMap(null));
      line.current?.setMap(null);
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    markers.current.forEach((mk) => mk.setMap(null));
    markers.current = [];
    line.current?.setMap(null);
    const bounds = new google.maps.LatLngBounds();
    const add = (p: MapPoint, icon: string, title: string, label?: string) => {
      const pos = { lat: p.latitude, lng: p.longitude };
      markers.current.push(new google.maps.Marker({
        map: m, position: pos, title, icon: { url: icon, scaledSize: new google.maps.Size(32, 32), anchor: new google.maps.Point(16, 16) },
        label: label ? { text: label, color: "#141820", fontSize: "12px", fontWeight: "600", className: s.mapLabel } : undefined,
      }));
      bounds.extend(pos);
    };
    if (origin) add(origin, dot("#141820", true), "Tienda");
    for (const d of drivers) add(d.point, dot(TONE[d.tone]), `Pedido ${d.label}`, d.label);
    const selected = drivers.find((d) => d.id === selectedId);
    if (destination) {
      add(destination, dot("#141820"), "Destino del pedido elegido");
      if (selected) {
        line.current = new google.maps.Polyline({
          map: m, strokeColor: TONE[selected.tone], strokeWeight: 4, strokeOpacity: 0.9,
          path: [{ lat: selected.point.latitude, lng: selected.point.longitude }, { lat: destination.latitude, lng: destination.longitude }],
        });
      }
    }
    if (!bounds.isEmpty()) {
      m.fitBounds(bounds, 64);
      if (markers.current.length === 1) m.setZoom(15);
    }
  }, [ready, origin, drivers, destination, selectedId]);

  const empty = !origin && drivers.length === 0 && !destination;
  return (
    <div className={s.mapBox}>
      <div ref={box} className={s.map} aria-label={hasDrivers ? "Mapa de repartidores" : "Mapa de envíos"} role="region" />
      {(failed || (ready && empty)) && (
        <p className={s.mapNote} role="status">
          {failed ? "No se pudo cargar el mapa. La lista sigue al día." : "Estos envíos no tienen ubicación en el mapa. Revisa la dirección en la lista."}
        </p>
      )}
      <div className={s.legend} aria-hidden="true">
        <span><i className={s.legendSquare} />Tienda</span>
        <span><i style={{ background: "var(--tinta)" }} />Destino</span>
        {hasDrivers && <>
          <span><i style={{ background: TONE.late }} />Va tarde</span>
          <span><i style={{ background: TONE.ontime }} />A tiempo</span>
          <span><i style={{ background: TONE.pickup }} />Va a recoger</span>
        </>}
      </div>
    </div>
  );
}
