import type { NextConfig } from "next";

const configuredInternalApiBase =
  process.env.FLASH_API_INTERNAL_URL?.trim();

const internalApiBase = (
  configuredInternalApiBase ||
  process.env.FLASH_API_URL?.trim() ||
  "http://127.0.0.1:3001"
).replace(/\/+$/, "");

// R3: the backoffice build is served on the same hosts as the store, routed by path in nginx.
// Its static files live under /_bo so they never collide with the store bundle (nginx strips it).
const assetPrefix = process.env.FLASH_APP_TARGET === "backoffice" ? "/_bo" : undefined;

const nextConfig: NextConfig = {
  output: "standalone",
  assetPrefix,
  allowedDevOrigins: ["192.168.0.17", "127.0.0.1", "localhost"],

  // M4 iOS: Apple reads this file (no extension) to let store links open the customer app; it must be JSON.
  async headers() {
    return [
      {
        source: "/.well-known/apple-app-site-association",
        headers: [{ key: "Content-Type", value: "application/json" }],
      },
    ];
  },

  async redirects() {
    return [
      {
        source: "/",
        has: [
          {
            type: "host",
            value: "ops.fastpay.com.bo",
          },
        ],
        destination: "/ops",
        permanent: false,
      },
      {
        source: "/",
        has: [
          {
            type: "host",
            value: "admin.fastpay.com.bo",
          },
        ],
        destination: "/admin",
        permanent: false,
      },
    ];
  },

  async rewrites() {
    return [
      {
        source: "/t/:token",
        has: [
          {
            type: "host",
            value: "q.fastpay.com.bo",
          },
        ],
        destination: `${internalApiBase}/api/v1/tables/public-qr/:token`,
      },
      {
        source: "/api/v1/:path*",
        destination: `${internalApiBase}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;