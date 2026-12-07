// Builds apps/driver as a static export for the app and copies it to ./www.
// FLASH_MOBILE_API_ORIGIN: https://api.fastpay.com.bo (production, default) or https://staging.fastpay.com.bo.
// FLASH_MAPS_KEY: the Google Maps browser key restricted for this app.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const driver = path.resolve(__dirname, "../driver");
const origin = (process.env.FLASH_MOBILE_API_ORIGIN || "https://api.fastpay.com.bo").replace(/\/+$/, "");
if (!/^https:\/\/[a-z0-9.-]+$/.test(origin)) throw new Error("FLASH_MOBILE_API_ORIGIN must be an https origin");
const env = {
  ...process.env,
  FLASH_MOBILE: "1",
  NEXT_PUBLIC_FLASH_MOBILE_API_ORIGIN: origin,
  NEXT_PUBLIC_FLASH_GOOGLE_MAPS_API_KEY: process.env.FLASH_MAPS_KEY || process.env.NEXT_PUBLIC_FLASH_GOOGLE_MAPS_API_KEY || "",
  NEXT_TELEMETRY_DISABLED: "1",
  // M2: Android push only in builds that carry the Firebase config (registering without it crashes the
  // app). iOS push goes straight to APNs and is always on.
  NEXT_PUBLIC_FLASH_PUSH: fs.existsSync(path.join(__dirname, "android/app/google-services.json")) ? "1" : "0",
};
// The app lets the driver pick the business; never bake one in.
delete env.NEXT_PUBLIC_FLASH_TENANT_CODE;
fs.rmSync(path.join(driver, "out"), { recursive: true, force: true });
const r = spawnSync("pnpm exec next build", { cwd: driver, env, stdio: "inherit", shell: true });
if (r.status !== 0) process.exit(r.status || 1);
fs.rmSync(path.join(__dirname, "www"), { recursive: true, force: true });
fs.cpSync(path.join(driver, "out"), path.join(__dirname, "www"), { recursive: true });
console.log(`WEB_READY api=${origin} maps_key=${env.NEXT_PUBLIC_FLASH_GOOGLE_MAPS_API_KEY ? "set" : "MISSING"} push=ios:on android:${env.NEXT_PUBLIC_FLASH_PUSH === "1" ? "on" : "off (no google-services.json)"}`);
