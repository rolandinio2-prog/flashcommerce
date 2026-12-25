"use client";

// E3 «Consola de flota» map (Pencil IrZHZ, JDIYN): bases and the last position of drivers on shift.
// Leaflet with raster tiles works without WebGL, like the delivery monitor's fallback map.
import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";

import s from "./ops-fleet-panel.module.css";

const RASTER_TILE_URL =
  process.env.NEXT_PUBLIC_FLASH_OSM_RASTER_TILE_URL?.trim() || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const FALLBACK_CENTER: [number, number] = [-17.7833, -63.1807];

export type FleetMapBase = { code: string; name: string; latitude: number; longitude: number };
export type FleetMapDriver = {
  id: string;
  name: string;
  label: string;
  tone: "ok" | "busy" | "paused";
  latitude: number;
  longitude: number;
};

const escape = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

export default function OpsFleetMap({ bases, drivers }: { bases: FleetMapBase[]; drivers: FleetMapDriver[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const leafletRef = useRef<typeof Leaflet | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const layerRef = useRef<Leaflet.LayerGroup | null>(null);
  const fittedRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let map: Leaflet.Map | null = null;
    import("leaflet").then(
      (module) => {
        const L = (module as unknown as { default?: typeof Leaflet }).default ?? (module as unknown as typeof Leaflet);
        const container = containerRef.current;
        if (cancelled || !container) return;
        map = L.map(container, { center: FALLBACK_CENTER, zoom: 12, minZoom: 3, maxZoom: 19 });
        L.tileLayer(RASTER_TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
        leafletRef.current = L;
        mapRef.current = map;
        layerRef.current = L.layerGroup().addTo(map);
        setReady(true);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      layerRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!ready || !L || !map || !layer) return;
    layer.clearLayers();
    const points: Array<[number, number]> = [];
    for (const b of bases) {
      const at: [number, number] = [b.latitude, b.longitude];
      L.marker(at, {
        title: b.name,
        keyboard: false,
        icon: L.divIcon({
          className: s.markerWrap,
          iconSize: [44, 44],
          iconAnchor: [22, 22],
          html: `<span class="${s.basePin}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z"/><path d="M6 18h12M6 14h12"/></svg></span><span class="${s.baseTag}">${escape(b.name)}</span>`,
        }),
      }).addTo(layer);
      points.push(at);
    }
    for (const d of drivers) {
      const at: [number, number] = [d.latitude, d.longitude];
      const tone = d.tone === "ok" ? s.toneOk : d.tone === "paused" ? s.tonePaused : s.toneBusy;
      L.marker(at, {
        title: d.name,
        keyboard: false,
        zIndexOffset: 100,
        icon: L.divIcon({
          className: s.markerWrap,
          iconSize: [36, 36],
          iconAnchor: [18, 18],
          html: `<span class="${s.driverPin} ${tone}" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg></span><span class="${s.driverTag} ${tone}">${escape(d.label)}</span>`,
        }),
      }).addTo(layer);
      points.push(at);
    }
    if (!fittedRef.current && points.length === 1) {
      fittedRef.current = true;
      map.setView(points[0], 14);
    } else if (!fittedRef.current && points.length > 1) {
      fittedRef.current = true;
      map.fitBounds(L.latLngBounds(points), { padding: [56, 56], maxZoom: 16 });
    }
  }, [bases, drivers, ready]);

  return (
    <div className={s.mapViewport}>
      <div ref={containerRef} className={s.mapCanvas} />
      {failed ? (
        <div className={s.mapLoading} role="status">No pudimos cargar el mapa. La lista sigue actualizándose.</div>
      ) : (
        !ready && <div className={s.mapLoading}>Cargando el mapa…</div>
      )}
    </div>
  );
}
