'use client';

import { useResetOnChange } from '../../../lib/use-reset-on-change';
import { useEffect, useRef, useState } from 'react';
import { GOOGLE_MAP_ID, loadPickerMapLibraries } from '../../../lib/google-maps';
import { containMapGestures } from '../../../lib/map-gestures';
import { createDraggableMarker, type DraggableMarker } from '../../../lib/draggable-map-marker';
import { getDeliveryMapContext, reverseDeliveryAddress, type DeliveryAddressLocation } from '../../../lib/flash-api';
import { pinAddress, validDeliveryPoint, type DeliveryPoint } from '../../../lib/address-map-selection';
import styles from './delivery-address-map.module.css';

/** Lote MAPA «Elegir dirección en el mapa» (design fastpay-app.pen: WAE5d, Wa8Ng moviendo la marca, W9Vcs marca fuera de vista).
 *  The marker is dragged (Advanced Marker); the map pans freely without moving it. */

const PIN_SVG = '<svg viewBox="0 0 40 52" width="40" height="52" aria-hidden="true"><path d="M20 1.5C9.8 1.5 1.5 9.6 1.5 19.6c0 12.6 15.4 28.3 17.2 30.1a1.8 1.8 0 0 0 2.6 0c1.8-1.8 17.2-17.5 17.2-30.1C38.5 9.6 30.2 1.5 20 1.5z"/><circle cx="20" cy="19" r="7"/></svg>';
const FALLBACK_DESCRIPTION = 'Punto seleccionado en el mapa';
const same = (a: DeliveryPoint | null, b: DeliveryPoint | null) => Boolean(a && b && Math.abs(a.latitude - b.latitude) < 1e-7 && Math.abs(a.longitude - b.longitude) < 1e-7);

type Nearby = { point: DeliveryPoint; location: DeliveryAddressLocation | null; text: string };

export default function DeliveryAddressMap({ tenantCode, branchCode, initial, onClose, onSelect }: {
  tenantCode: string; branchCode: string; initial: DeliveryAddressLocation | null;
  onClose: () => void; onSelect: (address: DeliveryAddressLocation) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const markerRef = useRef<DraggableMarker | null>(null);
  const alive = useRef(false);
  const lookup = useRef<AbortController | null>(null);
  const lookupVersion = useRef(0);
  const completed = useRef(false);
  const interacted = useRef(false);
  const manualMoves = useRef(0);
  const describeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Share the one-shot request across React's effect setup/cleanup replay.
  const gpsRequest = useRef<Promise<DeliveryPoint | null> | null>(null);
  const [ready, setReady] = useState(false);
  const [chosen, setChosen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [nearby, setNearby] = useState<Nearby | null>(null);
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState('Buscando tu ubicación…');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current!;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal(); document.body.style.overflow = 'hidden';
    return () => { dialog.close(); document.body.style.overflow = previousOverflow; previousFocus?.focus(); };
  }, []);

  /** Looks up the street near the point so the footer can show it. A failure only hides the name. */
  async function describe(point: DeliveryPoint): Promise<Nearby> {
    const version = ++lookupVersion.current;
    lookup.current?.abort();
    const controller = new AbortController(); lookup.current = controller;
    setLooking(true);
    let location: DeliveryAddressLocation | null = null;
    try {
      const response = await reverseDeliveryAddress(tenantCode, branchCode, point, controller.signal);
      if (response.tenant === tenantCode && response.branch === branchCode) location = response.location;
    } catch {
      // A missing street name does not invalidate the customer's exact destination.
    }
    const text = location?.formattedAddress?.trim();
    const result = { point, location, text: text && text.length >= 5 ? text : FALLBACK_DESCRIPTION };
    if (alive.current && version === lookupVersion.current && !controller.signal.aborted) { setNearby(result); setLooking(false); }
    return result;
  }

  useResetOnChange([tenantCode, branchCode, initial], () => { setReady(false); setChosen(false); setError(null); setNearby(null); });
  useEffect(() => {
    alive.current = true; completed.current = false; interacted.current = false;
    let disposed = false;
    const controller = new AbortController();
    const listeners: google.maps.MapsEventListener[] = [];
    let releaseGestures: (() => void) | undefined;
    if (!gpsRequest.current) gpsRequest.current = new Promise(resolve => {
      if (!navigator.geolocation) { resolve(null); return; }
      try {
        navigator.geolocation.getCurrentPosition(position => {
          const location = { latitude: position.coords.latitude, longitude: position.coords.longitude };
          resolve(validDeliveryPoint(location) ? location : null);
        }, () => resolve(null), { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
      } catch { resolve(null); }
    });
    void (async () => {
      try {
        const [{ maps, marker }, context] = await Promise.all([
          loadPickerMapLibraries(process.env.NEXT_PUBLIC_FLASH_GOOGLE_MAPS_API_KEY ?? ''),
          getDeliveryMapContext(tenantCode, branchCode, controller.signal),
        ]);
        if (disposed || !containerRef.current) return;
        if (context.tenant !== tenantCode || context.branch !== branchCode) throw new Error('Scope mismatch');
        const center = validDeliveryPoint(initial?.location) ? initial.location : context.center;
        if (!validDeliveryPoint(center)) throw new Error('Missing branch center');
        const map = new maps.Map(containerRef.current, {
          center: { lat: center.latitude, lng: center.longitude }, zoom: initial ? 17 : 14,
          minZoom: 3, maxZoom: 20, gestureHandling: 'greedy', mapId: GOOGLE_MAP_ID,
          disableDefaultUI: true, fullscreenControl: false, mapTypeControl: false,
          streetViewControl: false, zoomControl: false, clickableIcons: false, keyboardShortcuts: true,
        });
        mapRef.current = map; releaseGestures = containMapGestures(containerRef.current);
        const pin = document.createElement('div');
        pin.className = styles.marker; pin.innerHTML = PIN_SVG;
        markerRef.current = createDraggableMarker(map, marker, pin, center,
          'Marca de entrega. Arrástrala o muévela con las flechas.', {
            onPickUp: () => { interacted.current = true; manualMoves.current += 1; setDragging(true); setError(null); },
            onDrop: point => {
              interacted.current = true; manualMoves.current += 1;
              setDragging(false); setChosen(true); setHidden(false); setError(null); setLooking(true);
              // Arrow keys drop on every press: look the street up once the marker rests.
              if (describeTimer.current) clearTimeout(describeTimer.current);
              describeTimer.current = setTimeout(() => { describeTimer.current = null; void describe(point); }, 400);
            },
          });
        listeners.push(map.addListener('idle', () => setHidden(!(markerRef.current?.inView() ?? true))));
        setReady(true);
        const preselected = Boolean(initial?.selectedOnMap && validDeliveryPoint(initial.location));
        setChosen(preselected);
        if (preselected) { void describe(center); setMessage(''); }
        const location = await gpsRequest.current;
        if (disposed || interacted.current || completed.current || preselected) return;
        if (location) {
          markerRef.current?.setPoint(location);
          map.setCenter({ lat: location.latitude, lng: location.longitude }); map.setZoom(18);
          setChosen(true); setMessage('');
          void describe(location);
        } else {
          setMessage('No pudimos acceder a tu ubicación. Arrastra la marca o toca el lugar de entrega.');
        }
      } catch {
        if (!disposed) setError('No pudimos abrir el mapa. Cierra y vuelve a intentarlo.');
      }
    })();
    return () => {
      disposed = true; alive.current = false; lookupVersion.current += 1;
      if (describeTimer.current) clearTimeout(describeTimer.current);
      controller.abort(); lookup.current?.abort(); releaseGestures?.();
      listeners.forEach(listener => listener.remove());
      markerRef.current?.dispose(); markerRef.current = null;
      mapRef.current?.unbindAll(); mapRef.current = null;
    };
  }, [tenantCode, branchCode, initial]); // eslint-disable-line react-hooks/exhaustive-deps -- describe only reads tenantCode and branchCode

  function showMarker() {
    const point = markerRef.current?.getPoint();
    if (point) mapRef.current?.panTo({ lat: point.latitude, lng: point.longitude });
  }

  function useMyLocation() {
    if (locating) return;
    if (!navigator.geolocation) { setError('Este celular no permite obtener tu ubicación. Arrastra la marca o toca el mapa.'); return; }
    setLocating(true); setError(null);
    const started = manualMoves.current;
    navigator.geolocation.getCurrentPosition(position => {
      if (!alive.current) return;
      setLocating(false);
      if (started !== manualMoves.current) return; // The marker was placed by hand meanwhile: keep it.
      const point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      if (!validDeliveryPoint(point)) return;
      interacted.current = true;
      markerRef.current?.setPoint(point);
      mapRef.current?.panTo({ lat: point.latitude, lng: point.longitude }); mapRef.current?.setZoom(18);
      setChosen(true); setHidden(false); setMessage('');
      void describe(point);
    }, () => {
      if (!alive.current) return;
      setLocating(false); setError('No pudimos acceder a tu ubicación. Arrastra la marca o toca el lugar de entrega.');
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
  }

  async function selectAddress() {
    const point = markerRef.current?.getPoint() ?? null;
    if (!ready || !chosen || dragging || busy || completed.current) return;
    if (!validDeliveryPoint(point)) { setError('Mueve la marca y selecciona un punto válido.'); return; }
    interacted.current = true; // A late GPS result must never replace an explicitly selected point.
    setBusy(true); setError(null);
    const found = nearby && same(nearby.point, point) ? nearby : await describe(point);
    if (!alive.current) return;
    setBusy(false);
    if (!same(markerRef.current?.getPoint() ?? null, point)) { setError('Moviste la marca. Revisa el punto y vuelve a seleccionarlo.'); return; }
    completed.current = true;
    onSelect(pinAddress(point, found.text, found.location));
  }

  const title = dragging ? 'Suelta la marca en la puerta' : hidden ? 'La marca quedó fuera de la vista' : 'Elige dónde entregamos';
  const hint = dragging ? 'Puedes soltarla en cualquier lugar del mapa y volver a moverla.'
    : hidden ? 'Tu punto sigue elegido. Toca «Ver la marca» para volver a él.'
    : message || 'Arrastra la marca hasta la puerta o toca el lugar en el mapa.';
  const addressLabel = dragging ? 'Moviendo la marca' : chosen ? 'Entregamos cerca de' : 'Todavía no elegiste el punto';
  const addressLine = dragging ? 'Suelta la marca para ver la dirección'
    : !chosen ? 'Arrastra la marca o toca el mapa'
    : looking ? 'Buscando la dirección…' : nearby?.text ?? FALLBACK_DESCRIPTION;

  return <dialog ref={dialogRef} className={styles.dialog} aria-label="Seleccionar dirección de entrega"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className={styles.shell}>
      <div className={styles.mapFrame}>
        <div ref={containerRef} className={styles.map} data-customer-interactive-map="true" aria-label="Mapa para elegir la dirección" />
        {!ready && !error && <p className={styles.loading} role="status">Cargando mapa…</p>}
        <header className={styles.header}>
          <button type="button" className={styles.round} autoFocus aria-label="Volver al pedido" title="Volver al pedido" onClick={onClose}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7" /></svg>
          </button>
          <div className={styles.side}>
            {error
              ? <p role="alert" className={styles.error}>{error}</p>
              : <div className={styles.hint} role="status"><strong>{title}</strong><p>{hint}</p></div>}
            {ready && hidden && !dragging && (
              <button type="button" className={styles.showMarker} onClick={showMarker}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" /><circle cx="12" cy="10" r="3" /></svg>
                Ver la marca
              </button>
            )}
          </div>
        </header>
        {ready && (
          <button type="button" className={`${styles.round} ${styles.locate}`} onClick={useMyLocation} disabled={locating}
            aria-label={locating ? 'Buscando tu ubicación' : 'Usar mi ubicación'} title="Usar mi ubicación">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="2" x2="5" y1="12" y2="12" /><line x1="19" x2="22" y1="12" y2="12" /><line x1="12" x2="12" y1="2" y2="5" /><line x1="12" x2="12" y1="19" y2="22" /><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="3" /></svg>
          </button>
        )}
      </div>
      <footer className={styles.footer}>
        <div className={styles.address} aria-live="polite">
          <span className={styles.addressIcon} aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" /><circle cx="12" cy="10" r="3" /></svg>
          </span>
          <span className={styles.addressText}>
            <span className={styles.addressLabel}>{addressLabel}</span>
            <span className={chosen && !dragging && !looking ? styles.addressLine : styles.addressPending}>{addressLine}</span>
          </span>
        </div>
        <button type="button" className={styles.primary} disabled={!ready || !chosen || dragging || busy}
          onClick={() => void selectAddress()}>{busy ? 'Seleccionando…' : 'Seleccionar dirección'}</button>
      </footer>
    </div>
  </dialog>;
}
