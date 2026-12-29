// Builds the family app (family-app/, Expo) for the web and copies it to web/public/family, where the website
// serves it at /family (and /home shows it in a phone frame on a laptop).
//
//   node scripts/build-family.mjs          SAFE build, the one committed to git: Demo puck, no MQTT password.
//   node scripts/build-family.mjs --live   LIVE build from EXPO_PUBLIC_* environment variables (Vercel runs this at
//                                          deploy time, so the family MQTT password is never committed).
//
// Leave EXPO_PUBLIC_API_BASE empty for the website build: the app then calls this site's /api routes on the same origin.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const live = process.argv.includes("--live");
const app = resolve("..", "family-app");
const dist = join(app, "dist");
const target = resolve("public", "family");

if (!existsSync(join(app, "node_modules"))) {
  console.log("Installing the family app's packages…");
  if (spawnSync("npm", ["ci"], { cwd: app, stdio: "inherit", shell: true }).status !== 0) process.exit(1);
}

const env = { ...process.env, NODE_OPTIONS: "--max-old-space-size=2048", EXPO_PUBLIC_API_BASE: "" };
if (!live) {
  // Expo does not override variables that are already set, so these win over family-app/.env.local.
  Object.assign(env, { EXPO_PUBLIC_USE_MOCK: "true", EXPO_PUBLIC_MQTT_URL: "", EXPO_PUBLIC_MQTT_USERNAME: "", EXPO_PUBLIC_MQTT_PASSWORD: "" });
  // nothing of the live line or the sign-in either: no key of any kind belongs in the copy kept in git
  for (const k of ["SUPABASE_URL", "SUPABASE_ANON_KEY", "FIREBASE_API_KEY", "FIREBASE_AUTH_DOMAIN", "FIREBASE_PROJECT_ID", "FIREBASE_APP_ID", "FIREBASE_MESSAGING_SENDER_ID", "FIREBASE_STORAGE_BUCKET"]) env[`EXPO_PUBLIC_${k}`] = "";
}
if (live) {
  // the live line over port 443 uses the website's own Supabase address and public key
  env.EXPO_PUBLIC_SUPABASE_URL ||= process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||= process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  // an empty value would hide the one in family-app/.env.local
  for (const k of ["EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY"]) if (!env[k]) delete env[k];
}
console.log(live ? "Live build (EXPO_PUBLIC_* from the environment)" : "Safe build: Demo puck, no MQTT credentials");

rmSync(dist, { recursive: true, force: true });
const r = spawnSync("npx", ["expo", "export", "--platform", "web", "--output-dir", "dist"], { cwd: app, stdio: "inherit", shell: true, env });
if (r.status !== 0 || !existsSync(join(dist, "index.html"))) {
  console.error("Family app web export failed");
  process.exit(1);
}
// The app is made for a phone. Opened by itself on a wide screen it goes to /home, which shows it in a phone; the same
// width as in components/family-frame.tsx, so the two never send a visitor in circles.
// It stands at the end of the head: before the viewport tag a phone reports a width of 980 pixels.
const page = join(dist, "index.html");
const toFrame = `<script>if(self===top&&screen.width>=768&&matchMedia("(min-width: 768px)").matches&&!matchMedia("(display-mode: standalone)").matches)location.replace("/home")</script>`;
writeFileSync(page, readFileSync(page, "utf8").replace("</head>", `${toFrame}</head>`));
rmSync(target, { recursive: true, force: true });
cpSync(dist, target, { recursive: true });
console.log(`Family app copied to ${target}`);
