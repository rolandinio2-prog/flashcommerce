#!/usr/bin/env node
// FastPay app versioning for the Capacitor apps (apps/mobile-customer, apps/mobile-driver).
// One version per app, written to every place a store reads it:
//   package.json "version"                      -> X.Y.Z
//   iOS  MARKETING_VERSION (CFBundleShortVersionString)  -> X.Y.Z
//   iOS  CURRENT_PROJECT_VERSION (CFBundleVersion)       -> build
//   Android versionName                         -> X.Y.Z
//   Android versionCode                         -> build
// The build number is one integer shared by iOS and Android and always goes up.
//
// Usage (from the repo root):
//   node .claude/skills/app-version/scripts/app-version.mjs status
//   node .claude/skills/app-version/scripts/app-version.mjs check
//   node .claude/skills/app-version/scripts/app-version.mjs bump <patch|minor|major|build> [--app customer|driver|all] [--dry-run]
//   node .claude/skills/app-version/scripts/app-version.mjs set <X.Y.Z> [--app ...] [--dry-run]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const APPS = { customer: "apps/mobile-customer", driver: "apps/mobile-driver" };
const MAX_VERSION_CODE = 2100000000;

const files = (dir) => ({
  pkg: join(dir, "package.json"),
  pbx: join(dir, "ios/App/App.xcodeproj/project.pbxproj"),
  gradle: join(dir, "android/app/build.gradle"),
});

function fail(msg) {
  console.error("ERROR: " + msg);
  process.exit(1);
}

function normalize(v) {
  const parts = String(v).trim().split(".");
  if (!parts.every((p) => /^\d+$/.test(p)) || parts.length < 1 || parts.length > 3) return null;
  while (parts.length < 3) parts.push("0");
  return parts.map(Number).join(".");
}

function all(re, text) {
  return [...text.matchAll(re)].map((m) => m[1]);
}

function read(app) {
  const dir = APPS[app];
  const f = files(dir);
  for (const p of Object.values(f)) if (!existsSync(p)) fail(`${app}: missing ${p}`);
  const pkg = JSON.parse(readFileSync(f.pkg, "utf8")).version;
  const pbx = readFileSync(f.pbx, "utf8");
  const gradle = readFileSync(f.gradle, "utf8");
  return {
    app,
    pkg,
    iosVersions: all(/MARKETING_VERSION = ([^;]+);/g, pbx),
    iosBuilds: all(/CURRENT_PROJECT_VERSION = ([^;]+);/g, pbx),
    androidVersion: all(/versionName "([^"]+)"/g, gradle),
    androidBuild: all(/versionCode (\d+)/g, gradle),
  };
}

function problems(s) {
  const out = [];
  const versions = [s.pkg, ...s.iosVersions, ...s.androidVersion].map(normalize);
  const builds = [...s.iosBuilds, ...s.androidBuild];
  if (!s.iosVersions.length || !s.iosBuilds.length) out.push("iOS version settings not found in project.pbxproj");
  if (s.androidVersion.length !== 1 || s.androidBuild.length !== 1) out.push("expected exactly one versionName and one versionCode in build.gradle");
  if (versions.some((v) => v === null)) out.push("a version is not numeric X.Y.Z");
  if (new Set(versions).size > 1) out.push(`versions differ: package.json ${s.pkg}, iOS ${s.iosVersions.join("/")}, Android ${s.androidVersion.join("/")}`);
  if (new Set(builds).size > 1) out.push(`build numbers differ: iOS ${s.iosBuilds.join("/")}, Android ${s.androidBuild.join("/")}`);
  if (builds.some((b) => !/^\d+$/.test(b))) out.push("a build number is not an integer");
  return out;
}

function show(s) {
  console.log(`${s.app.padEnd(9)} version ${normalize(s.pkg) ?? s.pkg} (package.json) | iOS ${s.iosVersions.join("/")} build ${s.iosBuilds.join("/")} | Android ${s.androidVersion.join("/")} code ${s.androidBuild.join("/")}`);
}

function nextVersion(current, kind) {
  const [maj, min, pat] = current.split(".").map(Number);
  if (kind === "major") return `${maj + 1}.0.0`;
  if (kind === "minor") return `${maj}.${min + 1}.0`;
  if (kind === "patch") return `${maj}.${min}.${pat + 1}`;
  return current; // "build": only the build number moves
}

function write(app, version, build, dryRun) {
  const f = files(APPS[app]);
  const edits = [
    [f.pkg, (t) => t.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`)],
    [f.pbx, (t) => t.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`).replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${build};`)],
    [f.gradle, (t) => t.replace(/versionName "[^"]+"/, `versionName "${version}"`).replace(/versionCode \d+/, `versionCode ${build}`)],
  ];
  for (const [path, edit] of edits) {
    const before = readFileSync(path, "utf8");
    const after = edit(before);
    if (!dryRun && after !== before) writeFileSync(path, after);
  }
}

const [cmd, arg, ...rest] = process.argv.slice(2);
const flags = [arg, ...rest].filter(Boolean);
const appFlag = flags.includes("--app") ? flags[flags.indexOf("--app") + 1] : "all";
const dryRun = flags.includes("--dry-run");
if (!["customer", "driver", "all"].includes(appFlag)) fail("--app must be customer, driver or all");
const targets = appFlag === "all" ? Object.keys(APPS) : [appFlag];

if (cmd === "status" || cmd === "check") {
  let bad = 0;
  for (const app of targets) {
    const s = read(app);
    show(s);
    for (const p of problems(s)) { console.log(`  ! ${p}`); bad += 1; }
  }
  if (cmd === "check") {
    if (bad) fail(`${bad} problem(s); run "bump build" or "set <X.Y.Z>" to realign`);
    console.log("OK: package.json, iOS and Android agree for each app.");
  }
} else if (cmd === "bump" || cmd === "set") {
  if (cmd === "bump" && !["patch", "minor", "major", "build"].includes(arg)) fail("bump needs patch, minor, major or build");
  if (cmd === "set" && !normalize(arg)) fail("set needs a version like 1.2.0");
  for (const app of targets) {
    const s = read(app);
    const versions = [s.pkg, ...s.iosVersions, ...s.androidVersion].map(normalize).filter(Boolean);
    const current = versions.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).at(-1) ?? "0.0.0";
    const version = cmd === "set" ? normalize(arg) : nextVersion(current, arg);
    if (cmd === "set" && version.localeCompare(current, undefined, { numeric: true }) < 0) fail(`${app}: ${version} is lower than the current ${current}; stores reject a lower version`);
    const build = Math.max(0, ...[...s.iosBuilds, ...s.androidBuild].map(Number).filter(Number.isFinite)) + 1;
    if (build > MAX_VERSION_CODE) fail(`${app}: build ${build} exceeds the Play versionCode limit`);
    write(app, version, build, dryRun);
    console.log(`${dryRun ? "[dry-run] " : ""}${app}: ${current} -> ${version}, build -> ${build}`);
  }
  if (!dryRun) console.log("Next: build the web assets and run `npx cap sync` in each app before archiving.");
} else {
  console.log("Usage: app-version.mjs status | check | bump <patch|minor|major|build> [--app customer|driver|all] [--dry-run] | set <X.Y.Z> [--app ...] [--dry-run]");
  process.exit(cmd ? 1 : 0);
}
