"use client";

import { useEffect, useState } from "react";

import {
  installNativeBridge,
  needsBatteryExemption,
  needsFullScreenPermission,
  openBatterySettings,
  openFullScreenSettings,
} from "../../lib/native-bridge";

const bannerStyle = { background: "#fff4d6", color: "#5c4400", padding: "10px 16px", fontSize: 14, display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between" } as const;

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
      void needsBatteryExemption().then(setNeedsExemption);
      void needsFullScreenPermission().then(setNeedsFullScreen);
    };
    check();
    // Re-check when the driver comes back from the system settings.
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  return (
    <>
      {needsExemption && (
        <div role="alert" style={bannerStyle}>
          <span>Para que tu ubicación no se corte durante la entrega, quita la optimización de batería de esta app.</span>
          <button type="button" onClick={() => void openBatterySettings()} style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
            Configurar
          </button>
        </div>
      )}
      {needsFullScreen && (
        <div role="alert" style={bannerStyle}>
          <span>Para que los envíos nuevos enciendan la pantalla como una llamada, permite los avisos a pantalla completa.</span>
          <button type="button" onClick={() => void openFullScreenSettings()} style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
            Permitir
          </button>
        </div>
      )}
    </>
  );
}
