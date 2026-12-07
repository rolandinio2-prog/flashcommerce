# FastPay Repartidor (Android) — M1

Capacitor app around `apps/driver`, built as a static export. The driver enters their business code
once; the app calls the public API with a Bearer token. Inside the app, the delivery GPS runs through
`@capacitor-community/background-geolocation` (keeps reporting with the screen locked, with an
"Entrega en curso" notification) and the screen stays on while GPS is active
(`@capacitor-community/keep-awake`). See `apps/driver/lib/native-bridge.ts`.

## Requirements (once)
- Android Studio (includes the Android SDK and the JDK used by Gradle).
- pnpm install in this folder.

## Build a test APK
```bash
# API to use: production (default) or staging
export FLASH_MOBILE_API_ORIGIN=https://api.fastpay.com.bo
# Google Maps browser key restricted for this app (Android package bo.com.fastpay.repartidor)
export FLASH_MAPS_KEY=...
pnpm web           # builds apps/driver for the app into ./www
pnpm sync          # copies it and the plugins into ./android
pnpm open          # Android Studio → Run, or Build > Build APK(s)
```
`pnpm apk` does the three steps and runs `gradlew assembleDebug`
(output: `android/app/build/outputs/apk/debug/fastpay-repartidor-debug.apk`).

## Push (M2)
- "Nuevo envío asignado" arrives when operations assigns a delivery (`@capacitor/push-notifications`,
  Firebase Cloud Messaging). After sign-in the app sends its token to `POST /api/v1/driver/push-devices`
  and removes it on sign-out; a received or tapped notice reloads the deliveries.
- Put the Firebase file at `android/app/google-services.json` (never committed). Without it the build
  still works with push off (`build-web` prints `push=off`).
- API: `FLASH_PUSH_PROVIDER=fcm` with `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` (Firebase
  service account), or `simulated` in staging (nothing is sent; see `public.push_messages`).

## Notes
- `android.useLegacyBridge: true` is required: with the new bridge, the background-geolocation
  locations stopped arriving with the screen locked (tested 2026-12-01; works with the legacy bridge).
- Local plugin `BatteryOptimization` (`MainActivity` registers it): when the app is still battery
  optimized, the driver screen shows a banner that opens the system list ("No optimizar").
- The API accepts the app origins `https://localhost` (Android) and `capacitor://localhost` (iOS) in
  CORS (token routes only; cookie routes keep their own origin checks).
- staging.fastpay.com.bo is behind Cloudflare Access: an app build pointed at staging needs an Access
  bypass for `/api/v1/driver/*` (or a service token), otherwise every call is redirected to the login.
- Never commit keystores (`*.jks`, `*.keystore`); release signing is set up in M4.

## iPhone (iOS) — Codemagic → TestFlight

No Mac needed: `ios/` is committed and [codemagic.yaml](../../codemagic.yaml) builds it on Codemagic and uploads it to TestFlight
(workflow `ios-driver`; the customer app is `ios-customer`). Start each build manually from the Codemagic dashboard.

- Location: Info.plist has the when-in-use/always texts and `UIBackgroundModes=location` (background GPS).
- The web view origin on iOS is `capacitor://localhost` (Android: `https://localhost`); the API CORS already allows it.
  The Google Maps key used on iOS must accept that origin (`FLASH_MAPS_KEY` in the Codemagic group `fastpay_ios`).
- Push on iOS goes straight to Apple: the app registers its APNs device token (AppDelegate forwards it to the
  push plugin, `App.entitlements` has `aps-environment=production`) and the API sends with the team's .p8 key:
  `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` (and `FLASH_PUSH_PROVIDER=fcm`). `APNS_HOST` defaults to
  production (TestFlight/App Store); use `api.sandbox.push.apple.com` for builds installed from Xcode.
  The App ID `bo.com.fastpay.repartidor` needs the Push Notifications and Time Sensitive capabilities.
- Icons/splash: `node resources/branding/generate-icons.cjs resources/branding/fastpay-logo.png apps/mobile-driver apps/mobile-customer`.
