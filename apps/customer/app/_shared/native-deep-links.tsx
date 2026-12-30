'use client';

import { useEffect } from 'react';

import { listenToNoticeTaps } from '../../lib/customer-push';
import { stayHere } from '../../lib/stay-here';

type AppPlugin = {
  getLaunchUrl?: () => Promise<{ url?: string } | undefined>;
  addListener?: (event: 'appUrlOpen', cb: (e: { url?: string }) => void) => Promise<{ remove: () => Promise<void> }>;
};
type CapacitorGlobal = { isNativePlatform?: () => boolean; Plugins?: { App?: AppPlugin } };

const HANDLED = 'fastpay.deeplink.handled';

/** Only links to this site (the store host) are followed inside the app. */
function target(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.host !== window.location.host) return null;
    return u.pathname + u.search + u.hash;
  } catch {
    return null;
  }
}

/**
 * M4: in the FastPay customer app (Capacitor), a store link that opened the app (app.fastpay.com.bo/menu/… or /tienda/…,
 * /live/…, /track/…) is shown instead of the home. No effect on the web.
 */
export default function NativeDeepLinks() {
  useEffect(() => {
    const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
    const app = cap?.Plugins?.App;
    if (!cap?.isNativePlatform?.()) return;
    // The app keeps every store in FastPay's address: its notices and orders are here.
    stayHere('/');
    if (!app) return;
    const go = (url: string | undefined) => {
      const path = target(url);
      if (path && path !== window.location.pathname + window.location.search + window.location.hash) window.location.assign(path);
    };
    // Cold start: the app loads its home first; follow the link that launched it, once.
    void app.getLaunchUrl?.().then((launch) => {
      try {
        if (!launch?.url || sessionStorage.getItem(HANDLED) === launch.url) return;
        sessionStorage.setItem(HANDLED, launch.url);
      } catch {
        // storage unavailable: still follow the link
      }
      go(launch?.url);
    }).catch(() => undefined);
    // Link tapped while the app is open or in the background.
    let remove: (() => Promise<void>) | undefined;
    // The native bridge may return the handle directly instead of a promise: accept both.
    try {
      void Promise.resolve(app.addListener?.('appUrlOpen', (e) => go(e.url))).then((h) => { remove = h?.remove; }).catch(() => undefined);
    } catch { /* no deep links */ }
    // Etapa 4: a tapped order notice opens its tracking page.
    const stopTaps = listenToNoticeTaps();
    return () => { stopTaps(); void Promise.resolve().then(() => remove?.()).catch(() => undefined); };
  }, []);
  return null;
}
