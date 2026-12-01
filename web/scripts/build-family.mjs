// Builds the family app (ThandaGrid_main/mobile, Expo) for the web and copies it to web/public/family,
// where the website serves it at /family (and /home shows it in a phone frame on a laptop).
//   node scripts/build-family.mjs
// The app's EXPO_PUBLIC_* settings come from ThandaGrid_main/mobile/.env(.local). Leave EXPO_PUBLIC_API_BASE empty
// for the website: the app then calls this site's /api routes on the same origin.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const mobile = resolve("..", "ThandaGrid_main", "mobile");
const dist = join(mobile, "dist");
const target = resolve("public", "family");

if (!existsSync(join(mobile, "node_modules"))) {
  console.log("Installing the family app's packages…");
  if (spawnSync("npm", ["ci"], { cwd: mobile, stdio: "inherit", shell: true }).status !== 0) process.exit(1);
}
rmSync(dist, { recursive: true, force: true });
const r = spawnSync("npx", ["expo", "export", "--platform", "web", "--output-dir", "dist"], {
  cwd: mobile,
  stdio: "inherit",
  shell: true,
  env: { ...process.env, NODE_OPTIONS: "--max-old-space-size=2048" },
});
if (r.status !== 0 || !existsSync(join(dist, "index.html"))) {
  console.error("Family app web export failed");
  process.exit(1);
}
rmSync(target, { recursive: true, force: true });
cpSync(dist, target, { recursive: true });
console.log(`Family app copied to ${target}`);
