'use client';

import { useEffect } from 'react';

type TextZoomPlugin = {
  getPreferred: () => Promise<{ value: number }>;
  set: (o: { value: number }) => Promise<void>;
};
type CapacitorGlobal = { isNativePlatform?: () => boolean; Plugins?: { TextZoom?: TextZoomPlugin } };

/**
 * In the FastPay customer app (Capacitor), follow the phone's text-size setting; pinch-zoom stays blocked
 * on purpose. Re-applied when the app returns to the foreground. No effect on the web.
 */
export default function NativeTextZoom() {
  useEffect(() => {
    const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
    const plugin = cap?.Plugins?.TextZoom;
    if (!cap?.isNativePlatform?.() || !plugin) return;
    const apply = async () => {
      try {
        const { value } = await plugin.getPreferred();
        if (Number.isFinite(value) && value > 0) await plugin.set({ value });
      } catch {
        // Keep the default size if the plugin fails.
      }
    };
    void apply();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void apply();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  return null;
}
