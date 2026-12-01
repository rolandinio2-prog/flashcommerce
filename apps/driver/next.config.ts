import type { NextConfig } from "next";

const configuredInternalApiBase =
  process.env.FLASH_API_INTERNAL_URL?.trim();

const internalApiBase = (
  configuredInternalApiBase || "http://127.0.0.1:3001"
).replace(/\/+$/, "");

// M1: FLASH_MOBILE=1 builds the static bundle the Capacitor app ships (apps/mobile-driver).
// It calls the public API directly (NEXT_PUBLIC_FLASH_MOBILE_API_ORIGIN), so no rewrites.
const mobile = process.env.FLASH_MOBILE === "1";

const nextConfig: NextConfig = mobile
  ? {
      output: "export",
      images: { unoptimized: true },
      trailingSlash: true,
    }
  : {
      output: "standalone",
      async rewrites() {
        return [
          {
            source: "/api/v1/:path*",
            destination: `${internalApiBase}/api/v1/:path*`,
          },
        ];
      },
    };

export default nextConfig;
