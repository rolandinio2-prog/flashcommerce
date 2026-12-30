// Checks what iOS and Android ask for before they let the app open links (see README.md). Run it before publishing.
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const manifest = read("android/app/src/main/AndroidManifest.xml");
const entitlements = read("ios/App/App/App.entitlements");
const expected = (file) => JSON.stringify(JSON.parse(read(`../customer/public/.well-known/${file}`)));

// A wildcard is answered by the domain it hangs from.
const hosts = (text, pattern) => [...new Set([...text.matchAll(pattern)].map((m) => m[1].replace(/^\*\./, "")))];
const checks = [
  ...hosts(manifest, /android:host="([^"]+)"/g).map((host) => [host, "assetlinks.json"]),
  ...hosts(entitlements, /applinks:([^<]+)</g).map((host) => [host, "apple-app-site-association"]),
];

async function problem(host, file) {
  try {
    const res = await fetch(`https://${host}/.well-known/${file}`, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
    if (res.status !== 200) return `answers ${res.status}${res.headers.has("location") ? ` to ${res.headers.get("location")}` : ""}`;
    if (!res.headers.get("content-type")?.startsWith("application/json")) return "is not served as application/json";
    return JSON.stringify(await res.json()) === expected(file) ? null : "is not the one in apps/customer/public";
  } catch (e) {
    return `does not answer (${e.message})`;
  }
}

const problems = await Promise.all(checks.map(([host, file]) => problem(host, file)));
checks.forEach(([host, file], i) => console.log(`${problems[i] ? "FAIL" : "ok  "} ${host} ${file}${problems[i] ? `: ${problems[i]}` : ""}`));
const failed = !checks.length || problems.some(Boolean);
console.log(failed ? "Not ready: do not publish the app yet." : "Ready.");
process.exitCode = failed ? 1 : 0;
