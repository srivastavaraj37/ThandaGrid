// Generates PWA and Android icons from public/icons/logo.svg.  node scripts/make-icons.mjs
import sharp from "sharp";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
const src = "public/icons/logo.svg";
const out = (p) => { mkdirSync(p.split("/").slice(0, -1).join("/"), { recursive: true }); return p; };
const png = (size, file, pad = 0, bg = null) =>
  sharp(src, { density: 384 })
    .resize(size - pad * 2, size - pad * 2)
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: bg ?? { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(out(file));
await png(192, "public/icons/icon-192.png");
await png(512, "public/icons/icon-512.png");
await png(512, "public/icons/maskable-512.png", 56, "#0E5E45");
await png(180, "public/icons/apple-touch-icon.png");
await png(48, "public/icons/favicon-48.png");
// Android launcher icons (only if the Capacitor project exists)
const res = "android/app/src/main/res";
if (existsSync(res)) {
  const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [d, s] of Object.entries(sizes)) {
    await png(s, `${res}/mipmap-${d}/ic_launcher.png`);
    await png(s, `${res}/mipmap-${d}/ic_launcher_round.png`);
    const fg = Math.round(s * 2.25); // adaptive foreground is 108dp of which 72dp is the safe zone
    await png(fg, `${res}/mipmap-${d}/ic_launcher_foreground.png`, Math.round(fg * 0.17), "#0E5E45");
  }
  // splash: logo on brand green, every density the Android project has, at its existing size
  for (const dir of readdirSync(res).filter((d) => d.startsWith("drawable"))) {
    const file = `${res}/${dir}/splash.png`;
    if (!existsSync(file)) continue;
    const { width: w, height: h } = await sharp(readFileSync(file)).metadata();
    const logo = await sharp(src, { density: 384 }).resize(Math.round(Math.min(w, h) * 0.32)).png().toBuffer();
    await sharp({ create: { width: w, height: h, channels: 4, background: "#0E5E45" } })
      .composite([{ input: logo, gravity: "center" }])
      .png()
      .toFile(file);
  }
  const bg = `${res}/values/ic_launcher_background.xml`;
  if (existsSync(bg)) writeFileSync(bg, readFileSync(bg, "utf8").replace(/#[0-9A-Fa-f]{6}/, "#0E5E45"));
  console.log("android icons written");
}
console.log("icons written");
