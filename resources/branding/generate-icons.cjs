// Regenerates the Android launcher icons, splash screens and notification icon of the Capacitor apps
// from the FastPay logo. Usage (repo root): node resources/branding/generate-icons.cjs resources/branding/fastpay-logo.png apps/mobile-driver apps/mobile-customer
const pnpm = require("path").join(__dirname, "../../node_modules/.pnpm");
const sharpDir = require("fs").readdirSync(pnpm).find((d) => d.startsWith("sharp@"));
const sharp = require(require("path").join(pnpm, sharpDir, "node_modules/sharp"));
const fs = require("fs"), path = require("path");
const [src, ...apps] = process.argv.slice(2);
(async () => {
  const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3, r = data[i], g = data[i + 1], b = data[i + 2];
    if (!(r > 225 && g > 225 && b > 225) && b > 150 && r < 120) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rad = Math.min(x1 - x0, y1 - y0) / 2;
  console.log("circle", { cx, cy, rad });
  // Square crop around the circle, then a circular alpha mask: transparent outside the logo.
  const side = Math.round(rad * 2), left = Math.round(cx - rad), top = Math.round(cy - rad);
  const crop = await sharp(src).extract({ left, top, width: side, height: side }).png().toBuffer();
  const mask = Buffer.from(`<svg width="${side}" height="${side}"><circle cx="${side / 2}" cy="${side / 2}" r="${side / 2 - 1}" fill="#fff"/></svg>`);
  const circle = await sharp(crop).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
  // Inner blue for the adaptive background (sample near the bottom of the disc).
  const si = (Math.round(cy + rad * 0.8) * W + Math.round(cx)) * 3;
  const blue = "#" + [data[si], data[si + 1], data[si + 2]].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
  console.log("blue", blue);
  // Notification icon: the red bolt + "Pay", white on transparent (Android tints it).
  const { data: d2 } = await sharp(crop).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const mono = Buffer.alloc(side * side * 4);
  for (let p = 0; p < side * side; p++) {
    const r = d2[p * 3], g = d2[p * 3 + 1], b = d2[p * 3 + 2];
    const dx = (p % side) - side / 2, dy = Math.floor(p / side) - side / 2;
    const inside = dx * dx + dy * dy < (side / 2 - 2) ** 2;
    const fg = inside && ((r > 170 && g < 90 && b < 90) || (r > 200 && g > 200 && b > 200)); // bolt/Pay (red) and Fast (white)
    mono[p * 4] = mono[p * 4 + 1] = mono[p * 4 + 2] = 255; mono[p * 4 + 3] = fg ? 255 : 0;
  }
  const monoPng = await sharp(mono, { raw: { width: side, height: side, channels: 4 } }).png().toBuffer();
  const mip = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  const fit = (buf, size) => sharp(buf).resize(size, size).png().toBuffer();
  for (const app of apps) {
    const res = path.join(app, "android/app/src/main/res");
    for (const [d, k] of Object.entries(mip)) {
      const dir = path.join(res, "mipmap-" + d);
      const legacy = Math.round(48 * k);
      fs.writeFileSync(path.join(dir, "ic_launcher.png"), await fit(circle, legacy));
      fs.writeFileSync(path.join(dir, "ic_launcher_round.png"), await fit(circle, legacy));
      // Adaptive: 108dp canvas, logo disc at 76dp so the wordmark stays inside the 72dp safe zone.
      const fsz = Math.round(108 * k), disc = Math.round(76 * k), off = Math.round((fsz - disc) / 2);
      fs.writeFileSync(path.join(dir, "ic_launcher_foreground.png"), await sharp({ create: { width: fsz, height: fsz, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite([{ input: await fit(circle, disc), left: off, top: off }]).png().toBuffer());
      const nd = path.join(res, "drawable-" + d); fs.mkdirSync(nd, { recursive: true });
      fs.writeFileSync(path.join(nd, "ic_stat_fastpay.png"), await fit(monoPng, Math.round(24 * k)));
    }
    fs.writeFileSync(path.join(res, "values/ic_launcher_background.xml"),
      `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${blue}</color>\n    <color name="fastpay_notification">${blue}</color>\n</resources>\n`);
    // Splash: white screen, logo centered at 40% of the short side.
    for (const dir of fs.readdirSync(res).filter((d) => d.startsWith("drawable"))) {
      const f = path.join(res, dir, "splash.png"); if (!fs.existsSync(f)) continue;
      const m = await sharp(f).metadata(); const size = Math.round(Math.min(m.width, m.height) * 0.4);
      const out = await sharp({ create: { width: m.width, height: m.height, channels: 3, background: "#FFFFFF" } })
        .composite([{ input: await fit(circle, size), left: Math.round((m.width - size) / 2), top: Math.round((m.height - size) / 2) }]).png().toBuffer();
      fs.writeFileSync(f, out);
    }
    // iOS: one 1024 icon without transparency (iOS rounds the corners) and the 2732 splash set.
    const xc = path.join(app, "ios/App/App/Assets.xcassets");
    if (fs.existsSync(xc)) {
      const rgb = { r: parseInt(blue.slice(1, 3), 16), g: parseInt(blue.slice(3, 5), 16), b: parseInt(blue.slice(5, 7), 16) };
      const disc = 900, off = (1024 - disc) / 2;
      fs.writeFileSync(path.join(xc, "AppIcon.appiconset/AppIcon-512@2x.png"),
        await sharp({ create: { width: 1024, height: 1024, channels: 3, background: rgb } })
          .composite([{ input: await fit(circle, disc), left: off, top: off }]).flatten({ background: rgb }).png().toBuffer());
      const splash = await sharp({ create: { width: 2732, height: 2732, channels: 3, background: "#FFFFFF" } })
        .composite([{ input: await fit(circle, 640), left: 1046, top: 1046 }]).png().toBuffer();
      for (const n of ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"])
        fs.writeFileSync(path.join(xc, "Splash.imageset", n), splash);
    }
    console.log("done", app);
  }
})().catch((e) => { console.error(e); process.exit(1); });
