// Checks every ThandaGrid service with the keys in web/.env.local (and the family app's mobile/.env.local).
//   npm run check
// It never prints a key. Each failed check says what to fix.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnv(file) {
  if (!existsSync(file)) return null;
  const env = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    // template placeholders ("your-cluster", "your-site") count as empty
    if (m) env[m[1]] = /your-/i.test(m[2]) ? "" : m[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

const web = loadEnv(resolve(".env.local"));
const app = loadEnv(resolve("..", "ThandaGrid_main", "mobile", ".env.local"));
let failures = 0;
const ok = (msg) => console.log(`  ✓ ${msg}`);
const bad = (msg, fix) => {
  failures++;
  console.log(`  ✗ ${msg}${fix ? `\n      fix: ${fix}` : ""}`);
};
const skip = (msg) => console.log(`  - ${msg}`);

console.log("\nThandaGrid setup check\n");
if (!web) {
  console.log("web/.env.local not found. Copy web/.env.example to web/.env.local and fill it in (see SETUP.md).\n");
  process.exit(1);
}

// 1. Gemini (Saathi and the AI feeder brief)
console.log("Gemini (Saathi, AI feeder brief)");
if (!web.GEMINI_API_KEY) bad("GEMINI_API_KEY is empty", "create a key at aistudio.google.com/apikey");
else {
  const model = web.GEMINI_MODEL || "gemini-3.8-flash";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": web.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Reply with the single word OK." }] }], generationConfig: { maxOutputTokens: 20 } }),
  }).catch((e) => ({ ok: false, status: 0, text: async () => e.message }));
  if (res.ok) ok(`model ${model} answers`);
  else if (res.status === 404) bad(`model ${model} not found`, "set GEMINI_MODEL to a current model, e.g. gemini-3.8-flash");
  else if (res.status === 400 || res.status === 403) bad(`key rejected (${res.status})`, "check GEMINI_API_KEY in web/.env.local");
  else bad(`Gemini error ${res.status}`, (await res.text()).slice(0, 160));
}

// 2. Supabase (device history, events, push tokens)
console.log("Supabase (history, events, push tokens)");
const sb = web.NEXT_PUBLIC_SUPABASE_URL;
if (!sb || !web.NEXT_PUBLIC_SUPABASE_ANON_KEY) bad("Supabase URL or anon key is empty", "Supabase -> Project settings -> API");
else {
  const anon = await fetch(`${sb}/rest/v1/telemetry?select=ts&limit=1`, {
    headers: { apikey: web.NEXT_PUBLIC_SUPABASE_ANON_KEY, Authorization: `Bearer ${web.NEXT_PUBLIC_SUPABASE_ANON_KEY}` },
  }).catch(() => null);
  if (anon?.ok) ok("browser can read telemetry (anon key, read only)");
  else if (anon?.status === 404 || anon?.status === 400) bad("table telemetry missing", "run web/supabase/schema.sql in the Supabase SQL editor");
  else bad(`anon read failed (${anon?.status ?? "network"})`, "check the URL and anon key");
  if (!web.SUPABASE_SERVICE_ROLE_KEY) bad("SUPABASE_SERVICE_ROLE_KEY is empty", "Supabase -> Project settings -> API -> service_role (server only)");
  else {
    for (const t of ["events", "push_tokens"]) {
      const r = await fetch(`${sb}/rest/v1/${t}?select=*&limit=1`, {
        headers: { apikey: web.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${web.SUPABASE_SERVICE_ROLE_KEY}` },
      }).catch(() => null);
      if (r?.ok) ok(`table ${t} reachable (service key)`);
      else bad(`table ${t} not reachable (${r?.status ?? "network"})`, "run web/supabase/schema.sql");
    }
  }
}

// 3. Device telemetry intake
console.log("Device telemetry (/api/telemetry)");
if ((web.TELEMETRY_SECRET || "").length >= 16) ok("TELEMETRY_SECRET is set (put the same value in firmware secrets.h as API_SECRET)");
else bad("TELEMETRY_SECRET missing or shorter than 16 characters", "use a long random string, e.g. `openssl rand -hex 24`");

// 4. HiveMQ (website login, family app login)
console.log("HiveMQ Cloud (MQTT over WebSockets)");
const mqtt = (await import("mqtt")).default;
async function tryMqtt(label, url, username, password) {
  if (!url || !username) return skip(`${label}: not set`);
  if (!url.startsWith("wss://")) return bad(`${label}: URL must start with wss:// (port 8884, path /mqtt)`);
  await new Promise((done) => {
    const c = mqtt.connect(url, { username, password, connectTimeout: 10_000, reconnectPeriod: 0, clientId: `tg-check-${Math.random().toString(16).slice(2, 8)}` });
    const finish = (fn) => {
      fn();
      c.end(true);
      done();
    };
    c.on("connect", () => finish(() => ok(`${label}: connected as ${username}`)));
    c.on("error", (e) => finish(() => bad(`${label}: ${e.message}`, "check the cluster URL and this credential in HiveMQ -> Access Management")));
    setTimeout(() => finish(() => bad(`${label}: no answer in 12 s`, "check the URL (wss://<cluster>:8884/mqtt)")), 12_000);
  });
}
await tryMqtt("website", web.NEXT_PUBLIC_MQTT_URL, web.NEXT_PUBLIC_MQTT_USERNAME, web.NEXT_PUBLIC_MQTT_PASSWORD);
if (app) await tryMqtt("family app", app.EXPO_PUBLIC_MQTT_URL, app.EXPO_PUBLIC_MQTT_USERNAME, app.EXPO_PUBLIC_MQTT_PASSWORD);
else skip("family app: ThandaGrid_main/mobile/.env.local not found (Demo puck until you add it)");

// 5. Push
console.log("Push notifications");
ok("family app: Expo push (no server key needed; needs an EAS project id, see SETUP.md)");
if (web.FIREBASE_SERVICE_ACCOUNT) {
  try {
    const raw = web.FIREBASE_SERVICE_ACCOUNT.trim().startsWith("{") ? web.FIREBASE_SERVICE_ACCOUNT : Buffer.from(web.FIREBASE_SERVICE_ACCOUNT, "base64").toString();
    const sa = JSON.parse(raw);
    if (sa.project_id && sa.private_key) ok(`DISCOM app: Firebase service account for ${sa.project_id}`);
    else bad("FIREBASE_SERVICE_ACCOUNT has no project_id/private_key");
  } catch {
    bad("FIREBASE_SERVICE_ACCOUNT is not valid JSON or base64 JSON");
  }
} else skip("DISCOM app (FCM): FIREBASE_SERVICE_ACCOUNT not set (optional)");

// 6. Family app on phones
console.log("Family app (ThandaGrid_main/mobile/.env.local)");
if (!app) skip("not configured: the app runs the Demo puck");
else {
  if (app.EXPO_PUBLIC_USE_MOCK === "false") ok("live mode");
  else skip("EXPO_PUBLIC_USE_MOCK is not false: Demo puck");
  if (app.EXPO_PUBLIC_API_BASE) ok(`API base ${app.EXPO_PUBLIC_API_BASE}`);
  else skip("EXPO_PUBLIC_API_BASE empty: fine for the website build; phones need the Vercel URL for Saathi");
}

console.log(failures ? `\n${failures} thing(s) to fix.\n` : "\nAll configured services work.\n");
process.exit(failures ? 1 : 0);
