"use client";

import { useEffect } from "react";

import { installNativeBridge } from "../../lib/native-bridge";

/** Runs once in the Capacitor app (no-op on the web). */
export default function NativeBridgeInstaller() {
  useEffect(() => {
    installNativeBridge();
  }, []);
  return null;
}
