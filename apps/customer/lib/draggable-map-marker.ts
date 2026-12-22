/* A point the person drags on a Google map (Advanced Marker), while the map itself pans freely.
   Used by the buyer's delivery address map and the store's branch location map (Lote MAPA). */

export type MapPoint = { latitude: number; longitude: number };

type Handlers = {
  /** The marker was picked up (pointer drag or first arrow key). */
  onPickUp?: () => void;
  /** The marker was put down at a new point: by dropping it, tapping the map or the arrow keys. */
  onDrop: (point: MapPoint) => void;
};

export type DraggableMarker = {
  getPoint: () => MapPoint | null;
  /** Moves the marker without telling onDrop (GPS, saved value, props). */
  setPoint: (point: MapPoint) => void;
  /** True when the marker is inside the visible part of the map. */
  inView: () => boolean;
  /** Locks or unlocks dragging, tapping and arrow keys. */
  setEnabled: (enabled: boolean) => void;
  dispose: () => void;
};

const toPoint = (value: google.maps.LatLng | google.maps.LatLngLiteral | google.maps.LatLngAltitudeLiteral | null | undefined): MapPoint | null => {
  if (!value) return null;
  const lat = typeof value.lat === 'function' ? value.lat() : value.lat;
  const lng = typeof value.lng === 'function' ? value.lng() : value.lng;
  return Number.isFinite(lat) && Number.isFinite(lng) ? { latitude: lat, longitude: lng } : null;
};

const KEY_STEP_PX = 24;
const ARROWS: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

/** Creates the marker. `content` is the visible pin; it gets focus, a label and arrow-key moves. */
export function createDraggableMarker(
  map: google.maps.Map,
  markerLibrary: google.maps.MarkerLibrary,
  content: HTMLElement,
  point: MapPoint,
  label: string,
  handlers: Handlers,
): DraggableMarker {
  content.tabIndex = 0;
  content.setAttribute('role', 'button');
  content.setAttribute('aria-label', label);
  const marker = new markerLibrary.AdvancedMarkerElement({
    // No `title`: the focusable content carries the name, so there is one stop and one label.
    map, content, gmpDraggable: true,
    position: { lat: point.latitude, lng: point.longitude },
  });
  let pickedByKeys = false;
  let enabled = true;
  const listeners: google.maps.MapsEventListener[] = [
    marker.addListener('dragstart', () => { content.dataset.lifted = 'true'; handlers.onPickUp?.(); }),
    marker.addListener('dragend', () => {
      delete content.dataset.lifted;
      const dropped = toPoint(marker.position);
      if (dropped) handlers.onDrop(dropped);
    }),
    // Tapping the map puts the marker there; panning the map never moves it.
    map.addListener('click', (event: google.maps.MapMouseEvent) => {
      const tapped = toPoint(event.latLng);
      if (!tapped || !enabled) return;
      marker.position = { lat: tapped.latitude, lng: tapped.longitude };
      handlers.onDrop(tapped);
    }),
  ];
  const onKey = (event: KeyboardEvent) => {
    const step = ARROWS[event.key];
    const current = toPoint(marker.position);
    if (!step || !current || !enabled) return;
    event.preventDefault(); event.stopPropagation();
    if (!pickedByKeys) { pickedByKeys = true; handlers.onPickUp?.(); }
    const degreesPerPx = 360 / (256 * 2 ** (map.getZoom() ?? 15));
    const next = {
      latitude: Math.max(-85, Math.min(85, current.latitude - step[1] * KEY_STEP_PX * degreesPerPx * Math.cos(current.latitude * Math.PI / 180))),
      longitude: current.longitude + step[0] * KEY_STEP_PX * degreesPerPx,
    };
    marker.position = { lat: next.latitude, lng: next.longitude };
    handlers.onDrop(next);
  };
  const onKeyUp = () => { pickedByKeys = false; };
  content.addEventListener('keydown', onKey);
  content.addEventListener('keyup', onKeyUp);
  return {
    getPoint: () => toPoint(marker.position),
    setPoint: (next) => { marker.position = { lat: next.latitude, lng: next.longitude }; },
    inView: () => {
      const position = toPoint(marker.position);
      const bounds = map.getBounds();
      return !position || !bounds || bounds.contains({ lat: position.latitude, lng: position.longitude });
    },
    setEnabled: (next) => { enabled = next; marker.gmpDraggable = next; content.setAttribute('aria-disabled', String(!next)); },
    dispose: () => {
      listeners.forEach(listener => listener.remove());
      content.removeEventListener('keydown', onKey);
      content.removeEventListener('keyup', onKeyUp);
      marker.map = null;
    },
  };
}
