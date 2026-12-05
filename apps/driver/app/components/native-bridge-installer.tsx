"use client";

import { useEffect, useState } from "react";

import {
  applyPreferredTextZoom,
  installNativeBridge,
  needsBatteryExemption,
  needsFullScreenPermission,
  openBatterySettings,
  openFullScreenSettings,
} from "../../lib/native-bridge";

function GearIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

/** One setting the phone still needs: a short text in a card and a gear button that opens it. */
function SettingCard({ title, text, action, onOpen }: { title: string; text: string; action: string; onOpen: () => void }) {
  return (
    <div role="alert" className="fp-setting-card">
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
      <button type="button" className="fp-setting-gear" aria-label={action} title={action} onClick={onOpen}>
        <GearIcon />
      </button>
    </div>
  );
}

/**
 * Runs once in the Capacitor app (no-op on the web). Asks for what the driver phone needs: the battery
 * exemption (GPS keeps running) and, on Android 14+, full-screen notices (new deliveries ring like a call).
 */
export default function NativeBridgeInstaller() {
  const [needsExemption, setNeedsExemption] = useState(false);
  const [needsFullScreen, setNeedsFullScreen] = useState(false);

  useEffect(() => {
    installNativeBridge();
    const check = () => {
      // Also re-applied on return, in case the driver changed the text size in the phone settings.
      void applyPreferredTextZoom();
      void needsBatteryExemption().then(setNeedsExemption);
      void needsFullScreenPermission().then(setNeedsFullScreen);
    };
    check();
    // Re-check when the driver comes back from the system settings.
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  if (!needsExemption && !needsFullScreen) return null;
  return (
    <div className="fp-setting-cards">
      {needsExemption && (
        <SettingCard
          title="Batería"
          text="Quita la optimización para que el GPS no se corte."
          action="Configurar batería"
          onOpen={() => void openBatterySettings()}
        />
      )}
      {needsFullScreen && (
        <SettingCard
          title="Avisos"
          text="Permite los avisos a pantalla completa."
          action="Configurar avisos"
          onOpen={() => void openFullScreenSettings()}
        />
      )}
    </div>
  );
}
