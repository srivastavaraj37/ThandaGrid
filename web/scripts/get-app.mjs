// Puts the newest released Android app into public/, so visitors download it from this website.
// The file is too big for git; it is kept as a release of the repository. Runs on Vercel before "next build".
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FROM = "https://github.com/srivastavaraj37/ThandaGrid/releases/latest/download/ThandaGrid.apk";
const TO = fileURLToPath(new URL("../public/ThandaGrid.apk", import.meta.url));

for (let left = 3; ; left--) {
  try {
    const res = await fetch(FROM, { signal: AbortSignal.timeout(90_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const app = Buffer.from(await res.arrayBuffer());
    if (app.length < 10_000_000 || app.toString("latin1", 0, 2) !== "PK") throw new Error(`not an app (${app.length} bytes)`);
    writeFileSync(TO, app);
    console.log(`app: ${(app.length / 1048576).toFixed(0)} MB`);
    break;
  } catch (e) {
    // no app, no new site: the page before stays online, with a download that works
    if (left <= 1) throw e;
    await new Promise((r) => setTimeout(r, 3000));
  }
}
