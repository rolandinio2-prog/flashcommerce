"use client";

import { useEffect, useState } from "react";

import { installNativeBridge, needsBatteryExemption, openBatterySettings } from "../../lib/native-bridge";

/** Runs once in the Capacitor app (no-op on the web) and asks for the battery exemption when missing. */
export default function NativeBridgeInstaller() {
  const [needsExemption, setNeedsExemption] = useState(false);

  useEffect(() => {
    installNativeBridge();
    const check = () => void needsBatteryExemption().then(setNeedsExemption);
    check();
    // Re-check when the driver comes back from the system settings.
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  if (!needsExemption) return null;
  return (
    <div
      role="alert"
      style={{ background: "#fff4d6", color: "#5c4400", padding: "10px 16px", fontSize: 14, display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between" }}
    >
      <span>Para que tu ubicación no se corte durante la entrega, quita la optimización de batería de esta app.</span>
      <button type="button" onClick={() => void openBatterySettings()} style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
        Configurar
      </button>
    </div>
  );
}
