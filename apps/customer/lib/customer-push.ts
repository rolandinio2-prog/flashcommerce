'use client';

/**
 * Etapa 4: push notifications in the FastPay customer app (Capacitor, opening this site). On the web
 * these do nothing. The phone follows an order when it is placed or its tracking is opened, and a tapped
 * notice opens that order's tracking page.
 */

type PushEvent = { value?: string; notification?: { data?: Record<string, unknown> } };
type PushPlugin = {
  requestPermissions: () => Promise<{ receive: string }>;
  checkPermissions?: () => Promise<{ receive: string }>;
  register: () => Promise<void>;
  createChannel?: (c: { id: string; name: string; description?: string; importance: number; visibility?: number; vibration?: boolean }) => Promise<void>;
  addListener: (event: string, cb: (e: PushEvent) => void) => Promise<{ remove: () => Promise<void> }>;
};
type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: { PushNotifications?: PushPlugin } };

const cap = () =>
  typeof window === 'undefined' ? undefined : (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;

function pushPlugin(): PushPlugin | null {
  const c = cap();
  return c?.isNativePlatform?.() && c.Plugins?.PushNotifications ? c.Plugins.PushNotifications : null;
}

let tokenPromise: Promise<string | null> | null = null;

/** Asks once for permission and resolves this phone's push token (null when unavailable or refused). */
function phoneToken(push: PushPlugin): Promise<string | null> {
  tokenPromise ??= (async () => {
    try {
      if ((await push.requestPermissions()).receive !== 'granted') return null;
      // Notification channels exist only on Android; on iOS the call rejects and must not stop the token.
      if (cap()?.getPlatform?.() === 'android') {
        await push.createChannel?.({ id: 'pedidos', name: 'Mis pedidos', description: 'Estado de tus pedidos', importance: 4, visibility: 1, vibration: true }).catch(() => undefined);
        await push.createChannel?.({ id: 'vivos', name: 'Vivos de tiendas', description: 'Cuando una tienda que sigues empieza un vivo', importance: 4, visibility: 1, vibration: true }).catch(() => undefined);
      }
      const token = new Promise<string | null>((resolve) => {
        const timer = window.setTimeout(() => resolve(null), 15_000);
        void push.addListener('registration', (e) => { window.clearTimeout(timer); resolve(e.value ?? null); });
        void push.addListener('registrationError', () => { window.clearTimeout(timer); resolve(null); });
      });
      await push.register();
      return await token;
    } catch {
      return null;
    }
  })();
  const pending = tokenPromise;
  // A failed attempt (refused, timed out) is not remembered: the next tap asks again.
  void pending.then((token) => {
    if (!token && tokenPromise === pending) tokenPromise = null;
  });
  return pending;
}

/** This phone receives the updates of the order (no effect on the web). Never throws. */
export async function followOrderOnThisPhone(apiBase: string, trackingToken: string): Promise<void> {
  const push = pushPlugin();
  if (!push || !/^[0-9a-f-]{36}$/i.test(trackingToken)) return;
  const token = await phoneToken(push);
  if (!token) return;
  try {
    const key = `fastpay.push.order.${trackingToken}`;
    if (sessionStorage.getItem(key) === token) return;
    const res = await fetch(`${apiBase.replace(/\/+$/, '')}/api/v1/orders/track/${encodeURIComponent(trackingToken)}/push-device`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, platform: cap()?.getPlatform?.() === 'ios' ? 'IOS' : 'ANDROID' }),
    });
    if (res.ok) sessionStorage.setItem(key, token);
  } catch {
    // The tracking page keeps refreshing on its own.
  }
}

/** A tapped order notice opens its tracking page (registered once by the app shell). */
export function listenToNoticeTaps(): () => void {
  const push = pushPlugin();
  if (!push) return () => undefined;
  let remove: (() => Promise<void>) | undefined;
  // The native bridge may return the handle directly instead of a promise: accept both.
  try {
    void Promise.resolve(push.addListener('pushNotificationActionPerformed', (e) => {
      const url = e.notification?.data?.url;
      if (typeof url === 'string' && (url.startsWith('/track/') || url.startsWith('/live/'))) window.location.assign(url);
    }))
      .then((h) => { remove = h?.remove; })
      .catch(() => undefined);
  } catch { /* no notification taps */ }
  return () => { void Promise.resolve().then(() => remove?.()).catch(() => undefined); };
}

/** L3: true inside the FastPay app, where live notices can be delivered. */
export const canNotify = () => pushPlugin() !== null;

export type Phone = { token: string; platform: 'IOS' | 'ANDROID' };

/**
 * L3: this phone's push identity. With `ask`, it asks for permission when needed; without it, it only
 * answers when permission was already given (so a page can show the current state without a prompt).
 */
export async function thisPhone(ask: boolean): Promise<Phone | null> {
  const push = pushPlugin();
  if (!push) return null;
  if (!ask) {
    try {
      if ((await push.checkPermissions?.())?.receive !== 'granted') return null;
    } catch {
      return null;
    }
  }
  const token = await phoneToken(push);
  return token ? { token, platform: cap()?.getPlatform?.() === 'ios' ? 'IOS' : 'ANDROID' } : null;
}
