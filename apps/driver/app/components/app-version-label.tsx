'use client';

import { useEffect, useState } from 'react';

type AppInfo = { version: string; build: string };
type CapacitorGlobal = { isNativePlatform?: () => boolean; Plugins?: { App?: { getInfo: () => Promise<AppInfo> } } };

/**
 * «Versión 1.0.0 (2)» inside the FastPay Repartidor app (Capacitor), read from the native binary with
 * @capacitor/app, so it always matches what the store shipped. Renders nothing on the web.
 * Version and build are set with the app-version skill, never here.
 */
export default function AppVersionLabel({ className }: { className?: string }) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
    const app = cap?.Plugins?.App;
    if (!cap?.isNativePlatform?.() || !app) return;
    let active = true;
    app.getInfo().then(value => { if (active) setInfo(value); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  if (!info) return null;
  return <p className={className}>Versión {info.version} ({info.build})</p>;
}
