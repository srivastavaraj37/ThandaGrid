// Builds the Android app: static export of the web app into ./out, then copies it into ./android.
//   node scripts/build-app.mjs            (set NEXT_PUBLIC_API_BASE in .env.local to your deployed URL first)
// API routes cannot be statically exported, so app/api is moved aside during the export and always restored.
import { spawnSync } from "node:child_process";
import { existsSync, renameSync } from "node:fs";

const run = (cmd, args, env = {}) => spawnSync(cmd, args, { stdio: "inherit", shell: true, env: { ...process.env, ...env } }).status ?? 1;

if (!process.env.NEXT_PUBLIC_API_BASE) console.warn("NEXT_PUBLIC_API_BASE is not set: Saathi, the AI brief and push will not reach a server.");
const API = "app/api";
const ASIDE = ".api-aside";
if (existsSync(ASIDE) || existsSync(".home-aside")) {
  console.error(`${ASIDE} exists from an earlier interrupted build: move it back to ${API} first.`);
  process.exit(1);
}
// The Android build of the site is the DISCOM app; the family app has its own native build, so leave it out.
const FAMILY = "public/family";
const FAMILY_ASIDE = ".family-aside";
const HOME = "app/home";
const HOME_ASIDE = ".home-aside";
// DISCOM sign-in pages need the server, so they exist on the website only.
const STAFF = "app/discom/(staff)";
const STAFF_ASIDE = ".staff-aside";
let status;
renameSync(API, ASIDE);
const hadFamily = existsSync(FAMILY);
if (hadFamily) renameSync(FAMILY, FAMILY_ASIDE);
renameSync(HOME, HOME_ASIDE);
renameSync(STAFF, STAFF_ASIDE);
try {
  status = run("npx", ["next", "build"], { BUILD_TARGET: "capacitor" });
} finally {
  renameSync(ASIDE, API);
  if (hadFamily) renameSync(FAMILY_ASIDE, FAMILY);
  renameSync(HOME_ASIDE, HOME);
  renameSync(STAFF_ASIDE, STAFF);
}
if (status !== 0 || !existsSync("out/index.html")) {
  console.error("static export failed");
  process.exit(1);
}
if (run("npx", ["cap", "sync", "android"]) !== 0) process.exit(1);
console.log("\nAndroid project updated. Build the APK:  cd android && gradlew assembleDebug");
