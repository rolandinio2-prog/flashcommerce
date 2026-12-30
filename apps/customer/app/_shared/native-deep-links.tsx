'use client';

import { useEffect } from 'react';

import { listenToNoticeTaps } from '../../lib/customer-push';
import { stayHere } from '../../lib/stay-here';
import { isStoreHost, linkInApp } from '../../lib/store-host';

type AppPlugin = {
  getLaunchUrl?: () => Promise<{ url?: string } | undefined>;
  addListener?: (event: 'appUrlOpen', cb: (e: { url?: string }) => void) => Promise<{ remove: () => Promise<void> }>;
};
type CapacitorGlobal = { isNativePlatform?: () => boolean; Plugins?: { App?: AppPlugin } };

const HANDLED = 'fastpay.deeplink.handled';

/**
 * M4: in the FastPay customer app (Capacitor), a store link that opened the app (/menu/…, /tienda/…, /live/…, /track/…,
 * at app.fastpay.com.bo or at the store's subdomain) is shown instead of the home. No effect on the web.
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
      const next = url && linkInApp(url, window.location.host);
      if (next && next !== window.location.href) window.location.assign(next);
    };
    // Cold start: the app loads its home first; follow the link that launched it, once. That home is in FastPay's
    // address: a store's one keeps its own memory and would follow the link again.
    if (!isStoreHost(window.location.host)) void app.getLaunchUrl?.().then((launch) => {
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
