/**
 * M1: inside the Capacitor app, the browser geolocation the driver screen already uses is backed by the
 * background-geolocation plugin (keeps reporting with the screen locked, with an Android notification),
 * and the screen stays on while GPS is active. On the web nothing here runs.
 *
 * The plugins are reached through Capacitor's global bridge, so the web build needs no native packages.
 */

type Watcher = (
  options: {
    backgroundTitle: string;
    backgroundMessage: string;
    requestPermissions: boolean;
    stale: boolean;
    distanceFilter: number;
  },
  callback: (
    location?: { latitude: number; longitude: number; accuracy: number; altitude: number | null; altitudeAccuracy?: number | null; bearing: number | null; speed: number | null; time: number | null },
    error?: { code?: string; message?: string },
  ) => void,
) => Promise<string>;

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    BackgroundGeolocation?: { addWatcher: Watcher; removeWatcher: (o: { id: string }) => Promise<void>; openSettings: () => Promise<void> };
    KeepAwake?: { keepAwake: () => Promise<void>; allowSleep: () => Promise<void> };
    BatteryOptimization?: { isIgnoring: () => Promise<{ ignoring: boolean }>; openSettings: () => Promise<void> };
  };
}

const cap = (): CapacitorGlobal | undefined =>
  typeof window === "undefined" ? undefined : (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;

export const isNativeApp = () => Boolean(cap()?.isNativePlatform?.());

/** true when the app is still under battery optimization (the GPS may be stopped). false on the web. */
export async function needsBatteryExemption(): Promise<boolean> {
  const plugin = cap()?.Plugins?.BatteryOptimization;
  if (!isNativeApp() || !plugin) return false;
  try {
    return !(await plugin.isIgnoring()).ignoring;
  } catch {
    return false;
  }
}

export const openBatterySettings = () =>
  cap()?.Plugins?.BatteryOptimization?.openSettings().catch(() => undefined) ?? Promise.resolve();

let installed = false;

export function installNativeBridge() {
  const c = cap();
  const bg = c?.Plugins?.BackgroundGeolocation;
  if (installed || !c?.isNativePlatform?.() || !bg) return;
  installed = true;
  const keep = c.Plugins?.KeepAwake;
  let nextId = 1;
  const watchers = new Map<number, Promise<string>>();

  const watchPosition: Geolocation["watchPosition"] = (success, error) => {
    const id = nextId++;
    // Through Capacitor.Plugins a callback method returns the watcher id directly (not a promise).
    const started = Promise.resolve(bg.addWatcher(
      {
        backgroundTitle: "Entrega en curso",
        backgroundMessage: "Compartiendo tu ubicación con el cliente.",
        requestPermissions: true,
        stale: false,
        distanceFilter: 10,
      },
      (location, err) => {
        if (err) {
          // Same codes the screen already handles: 1 = permission denied, 2 = position unavailable.
          error?.({ code: err.code === "NOT_AUTHORIZED" ? 1 : 2, message: err.message ?? "", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
          if (err.code === "NOT_AUTHORIZED") void bg.openSettings().catch(() => undefined);
          return;
        }
        if (!location) return;
        success({
          coords: {
            latitude: location.latitude,
            longitude: location.longitude,
            accuracy: location.accuracy,
            altitude: location.altitude,
            altitudeAccuracy: location.altitudeAccuracy ?? null,
            heading: location.bearing,
            speed: location.speed,
            toJSON() {
              return this;
            },
          },
          timestamp: location.time ?? Date.now(),
          toJSON() {
            return this;
          },
        } as GeolocationPosition);
      },
    ));
    // A start the system refuses (e.g. the app is in the background) is reported like any GPS error.
    started.catch((e: unknown) =>
      error?.({ code: 2, message: e instanceof Error ? e.message : "GPS no disponible", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError),
    );
    watchers.set(id, started);
    void keep?.keepAwake().catch(() => undefined);
    return id;
  };

  const clearWatch: Geolocation["clearWatch"] = (id) => {
    const started = watchers.get(id);
    watchers.delete(id);
    void started?.then((watcherId) => bg.removeWatcher({ id: watcherId })).catch(() => undefined);
    if (!watchers.size) void keep?.allowSleep().catch(() => undefined);
  };

  const geo = navigator.geolocation;
  Object.defineProperty(geo, "watchPosition", { value: watchPosition, configurable: true });
  Object.defineProperty(geo, "clearWatch", { value: clearWatch, configurable: true });
}
