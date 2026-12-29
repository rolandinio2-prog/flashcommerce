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
    BatteryOptimization?: {
      isIgnoring: () => Promise<{ ignoring: boolean }>;
      openSettings: () => Promise<void>;
      canUseFullScreen?: () => Promise<{ allowed: boolean }>;
      openFullScreenSettings?: () => Promise<void>;
    };
    PushNotifications?: PushPlugin;
    TextZoom?: { getPreferred: () => Promise<{ value: number }>; set: (o: { value: number }) => Promise<void> };
  };
  getPlatform?: () => string;
}

interface PushPlugin {
  requestPermissions: () => Promise<{ receive: string }>;
  checkPermissions?: () => Promise<{ receive: string }>;
  register: () => Promise<void>;
  createChannel?: (c: { id: string; name: string; description?: string; importance: number; visibility?: number; sound?: string; vibration?: boolean; lights?: boolean; lightColor?: string }) => Promise<void>;
  deleteChannel?: (c: { id: string }) => Promise<void>;
  addListener: (event: string, cb: (data: PushEvent) => void) => Promise<{ remove: () => Promise<void> }>;
}

/** registration → value; received → data; tapped → notification.data (FCM data values are strings). */
interface PushEvent {
  value?: string;
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
  notification?: { title?: string; body?: string; data?: Record<string, unknown> };
}

/** A push as the app sees it: the delivery it is about (if any) and its text. */
export type PushNotice = { deliveryId: string | null; title: string; body: string };

const cap = (): CapacitorGlobal | undefined =>
  typeof window === "undefined" ? undefined : (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;

export const isNativeApp = () => Boolean(cap()?.isNativePlatform?.());

/**
 * Follows the phone's text-size setting (pinch-zoom stays blocked on purpose). The WebView ignores that
 * setting by default; the text-zoom plugin reads it and applies it. No-op on the web.
 */
export async function applyPreferredTextZoom(): Promise<void> {
  const plugin = cap()?.Plugins?.TextZoom;
  if (!isNativeApp() || !plugin) return;
  try {
    const { value } = await plugin.getPreferred();
    if (Number.isFinite(value) && value > 0) await plugin.set({ value });
  } catch {
    // Keep the default size if the plugin is missing or fails.
  }
}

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

/** M2: true when Android 14+ still blocks the full-screen "incoming delivery" notice. false on the web. */
export async function needsFullScreenPermission(): Promise<boolean> {
  const plugin = cap()?.Plugins?.BatteryOptimization;
  if (!androidPushBuilt || !isNativeApp() || !plugin?.canUseFullScreen) return false;
  try {
    return !(await plugin.canUseFullScreen()).allowed;
  } catch {
    return false;
  }
}

export const openFullScreenSettings = () =>
  cap()?.Plugins?.BatteryOptimization?.openFullScreenSettings?.().catch(() => undefined) ?? Promise.resolve();

/** The phone settings of the app, to allow the location after it was refused. False on the web. */
export async function openLocationSettings(): Promise<boolean> {
  const plugin = cap()?.Plugins?.BackgroundGeolocation;
  if (!isNativeApp() || !plugin) return false;
  try {
    await plugin.openSettings();
    return true;
  } catch {
    return false;
  }
}

export const openBatterySettings = () =>
  cap()?.Plugins?.BatteryOptimization?.openSettings().catch(() => undefined) ?? Promise.resolve();

/**
 * M2 push. On Android only in an app build made with Firebase (build-web sets NEXT_PUBLIC_FLASH_PUSH=1
 * when android/app/google-services.json exists): without it, registering would crash the app. iOS uses
 * APNs directly (the token goes to the API, which sends through Apple) and needs nothing in the build.
 */
const androidPushBuilt = process.env.NEXT_PUBLIC_FLASH_PUSH === "1";
const pushBuiltFor = (platform: string | undefined) => platform === "ios" || androidPushBuilt;
let pushToken: string | null = null;
let pushListeners: Array<{ remove: () => Promise<void> }> = [];

export type PushPlatform = "ANDROID" | "IOS";

/**
 * Asks for permission, registers, and hands the token to `onToken` (to send to the API). `onNotice` runs
 * when a notice arrives with the app open (tapped=false) or when the driver taps one (tapped=true), with
 * the delivery it is about, if any.
 */
export async function startPush(
  onToken: (token: string, platform: PushPlatform) => void,
  onNotice: (notice: PushNotice, tapped: boolean) => void,
): Promise<void> {
  const c = cap();
  const push = c?.Plugins?.PushNotifications;
  if (!pushBuiltFor(c?.getPlatform?.()) || !isNativeApp() || !push || pushListeners.length) return;
  const platform: PushPlatform = c?.getPlatform?.() === "ios" ? "IOS" : "ANDROID";
  try {
    if ((await push.requestPermissions()).receive !== "granted") return;
    // No `sound`: the plugin would look for res/raw/<sound> and leave the channel silent; unset = the phone's
    // notification tone. Android fixes a channel's settings when it is first created, so a change needs a
    // new channel id (the API sends to "deliveries_v2"): max importance (banner on top), content shown on
    // the lock screen, vibration and the LED in FastPay blue. The first channel is removed.
    // Channels exist only on Android: on iOS the plugin rejects these calls, which used to stop
    // registration before the token reached the API.
    if (platform === "ANDROID") {
      await push.deleteChannel?.({ id: "deliveries" }).catch(() => undefined);
      await push.createChannel?.({
        id: "deliveries_v2", name: "Envíos asignados", description: "Avisos de envíos nuevos para aceptar",
        importance: 5, visibility: 1, vibration: true, lights: true, lightColor: "#0234B4",
      });
    }
    pushListeners = await Promise.all([
      push.addListener("registration", ({ value }) => {
        if (!value) return;
        pushToken = value;
        onToken(value, platform);
      }),
      push.addListener("pushNotificationReceived", (e) =>
        onNotice({ deliveryId: noticeDelivery(e.data), title: e.title ?? text(e.data?.title), body: e.body ?? text(e.data?.body) }, false)),
      push.addListener("pushNotificationActionPerformed", (e) =>
        onNotice({ deliveryId: noticeDelivery(e.notification?.data), title: e.notification?.title ?? text(e.notification?.data?.title), body: e.notification?.body ?? text(e.notification?.data?.body) }, true)),
    ]);
    await push.register();
  } catch {
    // No push on this phone: the screen keeps refreshing on its own.
  }
}

/** «Mi cuenta»: whether the phone lets the app show notices (null on the web or when unknown). */
export async function notificationsAllowed(): Promise<boolean | null> {
  const push = cap()?.Plugins?.PushNotifications;
  if (!isNativeApp() || !push?.checkPermissions) return null;
  try {
    return (await push.checkPermissions()).receive === "granted";
  } catch {
    return null;
  }
}

const text = (v: unknown) => (typeof v === "string" ? v : "");

function noticeDelivery(data: Record<string, unknown> | undefined): string | null {
  const id = data?.deliveryId;
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

/** On sign-out: returns the token to unregister in the API and stops listening. */
export function stopPush(): { token: string; platform: PushPlatform } | null {
  const token = pushToken;
  for (const l of pushListeners) void l.remove().catch(() => undefined);
  pushListeners = [];
  pushToken = null;
  return token ? { token, platform: cap()?.getPlatform?.() === "ios" ? "IOS" : "ANDROID" } : null;
}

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
