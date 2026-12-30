# FastPay (Android) — M3, customer app

A single FastPay app for every store, built as a Capacitor **container**: it opens
`https://app.fastpay.com.bo` in a native window, so the store keeps working as it does on the web
(server-rendered pages, cookies) and every deploy shows up right away, without publishing to the stores.

- `capacitor.config.json` → `server.url` is the store that opens. `allowNavigation` keeps
  `*.fastpay.com.bo` inside the app; any other link (TikTok, WhatsApp, maps, a business's own domain)
  opens in the phone's browser.
- `www/offline.html` is shown when the store cannot load (no internet), with a "Reintentar" button.
- The manifest asks for location (foreground only) so the store can fill the delivery address.
- No CORS change is needed: the pages are loaded from the store's own domain.

## Build a test APK
```powershell
cd C:\Projects\FlashCommerce\apps\mobile-customer
pnpm install
pnpm apk
```
Output: `android/app/build/outputs/apk/debug/fastpay-cliente-debug.apk`. Install it like the driver app
(see `apps/mobile-driver/README.md`).

## Links that open the app
`/tiendas`, `/menu/…`, `/tienda/…`, `/live/…`, `/videos/…` and `/track/…` open the app at `app.fastpay.com.bo` and at
every store's subdomain. The app shows them in its own address, where its cart, orders and notices are.

- iOS and Android ask `app.fastpay.com.bo` and, for the subdomains, the root `fastpay.com.bo` for
  `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` (in `apps/customer/public`). They must
  answer 200 without a redirect. Up to Android 11, one host that fails turns off the links of all of them.
- **Before publishing a version, run `pnpm check-links`.** It must end with "Ready".
- A store's bare address (`https://store.fastpay.com.bo/`) opens the browser: the pattern would also take `ops` and
  `admin`. A business's own domain opens the browser too.
- The debug APK is signed with the key listed in `assetlinks.json`; one signed with another key does not get the links.

## Pending (M3)
- QR reader, and push for orders and "tu vivo empezó" (after M2).
- Own icon and splash (logo pending).
- Stores on a business's own domain open in the browser for now.
