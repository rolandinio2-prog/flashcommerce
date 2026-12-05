import type { Metadata, Viewport } from "next";

import "./globals.css";
import DriverPageZoomGuard from "./components/driver-page-zoom-guard";
import NativeBridgeInstaller from "./components/native-bridge-installer";

export const metadata: Metadata = {
  title: "FastPay | Repartidor",
  description: "Gestión de recogidas y entregas",
};

// "cover" makes env(safe-area-inset-*) report the real notch / home-indicator insets on iOS.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // White header/card surface (light only).
  themeColor: "#ffffff",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" data-driver-page-zoom="fixed">
      <body><DriverPageZoomGuard /><NativeBridgeInstaller />{children}</body>
    </html>
  );
}