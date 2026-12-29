import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import ConfirmDialog from "./_shared/confirm-dialog";
import NativeDeepLinks from "./_shared/native-deep-links";
import NativeTextZoom from "./_shared/native-text-zoom";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "FlashCommerce | Pedidos en linea",
  description: "Compra en línea, paga con QR y sigue tu pedido con FlashCommerce.",
};

// "cover" makes env(safe-area-inset-*) report the real notch / home-indicator insets on iOS.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Matches --background in globals.css (light only).
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col"><NativeDeepLinks /><NativeTextZoom />{children}<ConfirmDialog /></body>
    </html>
  );
}
