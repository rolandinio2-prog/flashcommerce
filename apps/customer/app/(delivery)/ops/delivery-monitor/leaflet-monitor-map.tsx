'use client';

// Delivery monitor map for browsers without WebGL (graphics acceleration off, virtual machines,
// managed PCs). MapLibre needs WebGL; Leaflet draws OpenStreetMap raster tiles as plain images.
// Same markers as the MapLibre map; the route is drawn whole (MapLibre trims the part already driven).
import { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import type * as Leaflet from 'leaflet';
import type { DeliveryMonitorItem } from './delivery-monitor.types';
import styles from './maplibre-monitor-map.module.css';

const RASTER_TILE_URL =
  process.env.NEXT_PUBLIC_FLASH_OSM_RASTER_TILE_URL?.trim() ||
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

// Santa Cruz de la Sierra, as in the MapLibre map.
const FALLBACK_CENTER: [number, number] = [-17.7833, -63.1807];

function routeLatLngs(item: DeliveryMonitorItem): Array<[number, number]> {
  const geometry = item.route?.geoJson?.geometry as { type?: string; coordinates?: unknown } | undefined;
  if (geometry?.type !== 'LineString' || !Array.isArray(geometry.coordinates)) return [];
  return geometry.coordinates.flatMap((coordinate): Array<[number, number]> => {
    if (!Array.isArray(coordinate) || coordinate.length < 2) return [];
    const lng = Number(coordinate[0]);
    const lat = Number(coordinate[1]);
    return Number.isFinite(lat) && Number.isFinite(lng) ? [[lat, lng]] : [];
  });
}

export default function LeafletMonitorMap({ items }: { items: DeliveryMonitorItem[] }) {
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
    import('leaflet').then((module) => {
      const L = (module as unknown as { default?: typeof Leaflet }).default ?? (module as unknown as typeof Leaflet);
      const container = containerRef.current;
      if (cancelled || !container) return;
      map = L.map(container, { center: FALLBACK_CENTER, zoom: 12, minZoom: 3, maxZoom: 19 });
      L.tileLayer(RASTER_TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
      leafletRef.current = L;
      mapRef.current = map;
      layerRef.current = L.layerGroup().addTo(map);
      setReady(true);
    }, () => { if (!cancelled) setFailed(true); });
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
    const icon = (className: string) => L.divIcon({ className, iconSize: [22, 22], iconAnchor: [11, 11], html: '' });
    for (const item of items) {
      const route = routeLatLngs(item);
      if (route.length >= 2) L.polyline(route, { color: '#141820', weight: 4, opacity: 0.75 }).addTo(layer);
      if (item.trail.length >= 2) {
        L.polyline(item.trail.map((point) => [point.latitude, point.longitude] as [number, number]),
          { color: '#141820', weight: 5, opacity: 0.85, dashArray: '8 6' }).addTo(layer);
      }
      const destination: [number, number] = [item.destinationLocation.latitude, item.destinationLocation.longitude];
      L.marker(destination, { icon: icon(styles.destinationMarker), title: `Destino pedido ${item.orderNumber}`, keyboard: false }).addTo(layer);
      points.push(destination);
      if (item.latestLocation) {
        const driver: [number, number] = [item.latestLocation.latitude, item.latestLocation.longitude];
        L.marker(driver, { icon: icon(styles.driverMarker), title: `Conductor pedido ${item.orderNumber}`, keyboard: false, zIndexOffset: 100 }).addTo(layer);
        points.push(driver);
      }
    }
    if (!fittedRef.current && points.length === 1) {
      fittedRef.current = true;
      map.setView(points[0], Math.max(map.getZoom(), 14));
    } else if (!fittedRef.current && points.length > 1) {
      fittedRef.current = true;
      map.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: 16 });
    }
  }, [items, ready]);

  return (
    <div className={styles.mapViewport} style={{ minWidth: 0, maxWidth: '100%', overflow: 'hidden' }}>
      <div ref={containerRef} className={styles.mapCanvas} style={{ minWidth: 0, maxWidth: '100%' }} />
      {failed ? (
        <div className={styles.mapLoading} role="status">No se pudo cargar el mapa. La lista de entregas sigue actualizándose.</div>
      ) : !ready && (
        <div className={styles.mapLoading}>Cargando el mapa…</div>
      )}
    </div>
  );
}
