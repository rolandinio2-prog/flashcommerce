---
name: app-version
description: Version and build numbers of the FastPay Capacitor apps (apps/mobile-customer and apps/mobile-driver) — use it before every TestFlight/App Store or Play upload, when bumping a release, when an upload fails for a reused or lower version (ITMS-4238, ITMS-90062, ITMS-90186, "Version code has already been used"), when iOS and Android versions disagree, or when asked what version an app is. Keeps package.json, iOS MARKETING_VERSION/CURRENT_PROJECT_VERSION and Android versionName/versionCode in step with one script, and covers the in-app "Versión X (build)" label. Triggers on "versión", "build", "subir a TestFlight", "publicar en App Store / Play Store", "bump".
---

# FastPay app versions

Answer the user in Spanish.

## The rule

Each Capacitor app has one version and one build number, written in five places:

| Where | Field | Value |
|---|---|---|
| `apps/mobile-<app>/package.json` | `version` | X.Y.Z |
| iOS build settings (`ios/App/App.xcodeproj/project.pbxproj`) | `MARKETING_VERSION` → `CFBundleShortVersionString` | X.Y.Z |
| iOS build settings | `CURRENT_PROJECT_VERSION` → `CFBundleVersion` | build |
| `android/app/build.gradle` | `versionName` | X.Y.Z |
| `android/app/build.gradle` | `versionCode` | build |

- The version (X.Y.Z) is what the user sees. It must go up for every store release: `patch` for fixes, `minor` for new features, `major` for big changes.
- The build is one integer shared by iOS and Android. It must go up for **every upload**, including a second TestFlight build of the same version.
- `Info.plist` references `$(MARKETING_VERSION)` and `$(CURRENT_PROJECT_VERSION)`; never edit the plist literals or the numbers in Xcode by hand.
- The customer app loads the live site (`server.url`), so a web-only change ships without a new build. A new build is needed only when something native changes (plugins, icons, permissions, Capacitor version, `capacitor.config.json`).

## The script

Run from the repo root:

```bash
node .claude/skills/app-version/scripts/app-version.mjs status          # show every value per app
node .claude/skills/app-version/scripts/app-version.mjs check           # exit 1 if any place disagrees
node .claude/skills/app-version/scripts/app-version.mjs bump build      # same version, next build (new TestFlight build)
node .claude/skills/app-version/scripts/app-version.mjs bump patch      # 1.0.0 -> 1.0.1 and next build
node .claude/skills/app-version/scripts/app-version.mjs bump minor      # 1.0.1 -> 1.1.0 and next build
node .claude/skills/app-version/scripts/app-version.mjs set 1.2.0       # explicit version (never lower) and next build
```

Add `--app customer` or `--app driver` to touch one app (default: both), and `--dry-run` to preview. The script refuses a lower version and a build above Play's limit (2100000000).

## Release procedure

1. `check`. If it fails, realign with `set` or `bump` before anything else.
2. Bump on a branch (`release/<app>-X.Y.Z`): `bump patch|minor|major --app <app>`. For another upload of the same version use `bump build`.
3. Build and sync the native project: in `apps/mobile-driver` run `node build-web.cjs` first (it bakes the driver web build into `www`); then in each app `npx cap sync`.
4. `check` again, then commit the version change with the release (the user runs git add/commit/push).
5. Archive and upload following the `capacitor-app-store` skill. Before an iOS submission beyond a trivial update, run `capacitor-apple-review-preflight`.
6. After the upload is accepted, tag the commit `mobile-<app>-vX.Y.Z+<build>` (the user pushes tags).

## In-app version label

Each app shows «Versión X.Y.Z (build)» in its account/help area, read at runtime with `App.getInfo()` from `@capacitor/app` through the Capacitor bridge (`window.Capacitor.Plugins.App`). Only inside the native app; on the web nothing is shown. Because the value comes from the native binary, it always matches what the store shipped; never hardcode it in the web code.

## Errors

| Error | Fix |
|---|---|
| ITMS-4238 Redundant Binary Upload | `bump build` |
| ITMS-90062 version must be higher than the approved one | `bump patch` (or minor/major) |
| ITMS-90186 Invalid Pre-Release Train | That version was already released: `bump patch` |
| Play: Version code N has already been used | `bump build` |
| `check` says versions or builds differ | `set <the highest version>` realigns everything and moves the build up |
