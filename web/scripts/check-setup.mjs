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
const app = loadEnv(resolve("..", "family-app", ".env.local"));
let failures = 0;
// New-style Supabase keys (sb_...) go only in the apikey header.
const sbHeaders = (key) => (key.startsWith("sb_") ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });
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
    headers: sbHeaders(web.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  }).catch(() => null);
  const anonBody = anon && !anon.ok ? await anon.text() : "";
  if (anon?.ok) ok("browser can read telemetry (anon key, read only)");
  else if (anonBody.includes("42501")) bad("keys accepted, but the tables have no grants (permission denied)", "run the updated web/supabase/schema.sql again (it now includes GRANT statements)");
  else if (anon?.status === 404 || anon?.status === 400) bad("table telemetry missing", "run web/supabase/schema.sql in the Supabase SQL editor");
  else bad(`anon read failed (${anon?.status ?? "network"})`, "check the URL and anon key");
  if (!web.SUPABASE_SERVICE_ROLE_KEY) bad("SUPABASE_SERVICE_ROLE_KEY is empty", "Supabase -> Project settings -> API -> service_role (server only)");
  else {
    for (const t of ["events", "push_tokens", "discom_users", "discom_sessions", "discom_log"]) {
      const r = await fetch(`${sb}/rest/v1/${t}?select=*&limit=1`, {
        headers: sbHeaders(web.SUPABASE_SERVICE_ROLE_KEY),
      }).catch(() => null);
      const body = r && !r.ok ? await r.text() : "";
      if (r?.ok) ok(`table ${t} reachable (service key)`);
      else if (body.includes("42501")) bad(`table ${t}: permission denied`, "run the updated web/supabase/schema.sql again (GRANT statements)");
      else bad(`table ${t} not reachable (${r?.status ?? "network"})`, t.startsWith("discom") ? "run web/supabase/discom.sql" : "run web/supabase/schema.sql");
    }
  }
}

// 3. Device telemetry intake
console.log("Device telemetry (/api/telemetry)");
if ((web.TELEMETRY_SECRET || "").length >= 16) ok("TELEMETRY_SECRET is set (put the same value in firmware secrets.h as API_SECRET)");
else bad("TELEMETRY_SECRET missing or shorter than 16 characters", "use a long random string, e.g. `openssl rand -hex 24`");

// 4. EMQX Cloud Serverless: reachability, login and the ACL each account really has
console.log("EMQX Cloud (MQTT: WebSocket TLS 8084 /mqtt for apps, TLS 8883 for the puck)");
const mqtt = (await import("mqtt")).default;
const net = await import("node:net");

function readFirmwareSecrets() {
  const p = resolve("..", "firmware", "ThandaPuck", "secrets.h");
  if (!existsSync(p)) return null;
  const s = readFileSync(p, "utf8");
  const d = (n) => (s.match(new RegExp(`#define\\s+${n}\\s+"?([^"\\n]*)"?`)) || [])[1]?.trim() || "";
  const host = d("MQTT_HOST");
  return { host: /xxxx|example|your-/i.test(host) ? "" : host, port: Number(d("MQTT_PORT")) || 8883, user: d("MQTT_USER"), pass: /^(device-password)?$/.test(d("MQTT_PASSWORD")) ? "" : d("MQTT_PASSWORD") };
}

const reachable = (host, port) =>
  new Promise((done) => {
    const s = net.connect({ host, port, timeout: 7000 }, () => {
      s.destroy();
      done(true);
    });
    s.on("timeout", () => {
      s.destroy();
      done(false);
    });
    s.on("error", () => done(false));
  });

// Topics under a harmless test device id; nothing is retained.
const PROBES = {
  cmd: "thandagrid/v1/acltest/cmd",
  dr: "thandagrid/v1/feeder/acltest/dr",
  telemetry: "thandagrid/v1/acltest/telemetry",
};
const EXPECTED = {
  "thandagrid-family": { subscribeAll: true, cmd: true, dr: false, telemetry: false },
  "thandagrid-web": { subscribeAll: true, cmd: true, dr: false, telemetry: false }, // grid help goes through the server
  "thandapuck-device": { subscribeAll: true, cmd: true, dr: true, telemetry: true }, // documented plan: thandagrid/v1/#
};

async function aclTest(label, url, username, password) {
  if (!url || !username || !password) return skip(`${label}: not filled in yet`);
  const u = new URL(url);
  if (u.protocol === "wss:" && (u.port !== "8084" || u.pathname !== "/mqtt")) return bad(`${label}: use wss://<deployment>.emqxsl.com:8084/mqtt`);
  if (u.protocol === "mqtts:" && u.port !== "8883") return bad(`${label}: MQTT over TLS must use port 8883`);
  if (!(await reachable(u.hostname, Number(u.port)))) {
    return bad(`${label}: port ${u.port} is not reachable from this network`, "this network blocks MQTT ports; run the check on another network (e.g. phone hotspot)");
  }
  const c = mqtt.connect(url, { username, password, protocolVersion: 5, connectTimeout: 12_000, reconnectPeriod: 0, clientId: `tg-acl-${Math.random().toString(16).slice(2, 8)}` });
  const connected = await new Promise((done) => {
    c.once("connect", () => done(true));
    c.once("error", (e) => {
      bad(`${label}: login failed (${e.message})`, `check the ${username} password, and that this user exists in EMQX -> Access Control -> Authentication`);
      done(false);
    });
    setTimeout(() => done(false), 13_000);
  });
  if (!connected) return c.end(true);
  ok(`${label}: logged in as ${username}`);

  const got = new Set();
  c.on("message", (topic) => got.add(topic));
  const granted = await new Promise((done) =>
    c.subscribe(["thandagrid/v1/#"], { qos: 1 }, (err, g) => done(!err && g?.[0] && g[0].qos < 128)),
  );
  const results = { subscribeAll: granted };
  for (const [name, topic] of Object.entries(PROBES)) {
    await new Promise((done) => c.publish(topic, JSON.stringify({ type: "ACL_TEST" }), { qos: 1 }, () => done()));
    await new Promise((r) => setTimeout(r, 1500));
    results[name] = got.has(topic); // only delivered if EMQX allowed the publish (and the subscription)
  }
  c.end(true);
  const want = EXPECTED[username];
  const describe = (r) => `subscribe thandagrid/v1/#: ${r.subscribeAll ? "allowed" : "denied"}; publish cmd: ${r.cmd ? "allowed" : "denied"}, DISCOM dr: ${r.dr ? "allowed" : "denied"}, telemetry: ${r.telemetry ? "allowed" : "denied"}`;
  console.log(`      measured ACL  ${describe(results)}`);
  if (!want) return;
  const wrong = Object.keys(want).filter((k) => want[k] !== results[k]);
  if (!granted) bad(`${label}: cannot subscribe to thandagrid/v1/#, so publish results could not be seen`, "allow subscribe thandagrid/v1/# for this user in EMQX -> Access Control -> Authorization");
  else if (wrong.length === 0) ok(`${label}: ACL matches the plan`);
  else bad(`${label}: ACL differs from the plan for ${wrong.join(", ")}`, `expected ${describe(want)}`);
}

/** The server account may not subscribe, so EMQX's own answer to each message is read (MQTT 5: 135 = not authorized). */
async function serverAclTest(url, username, password) {
  const label = "website server (grid help requests)";
  if (!url || !username || !password) return bad(`${label}: MQTT_SERVER_USERNAME or MQTT_SERVER_PASSWORD is empty`, "see SETUP.md step 1");
  const u = new URL(url);
  if (!(await reachable(u.hostname, Number(u.port)))) return bad(`${label}: port ${u.port} is not reachable from this network`, "run the check on another network (e.g. phone hotspot)");
  const c = mqtt.connect(url, { username, password, protocolVersion: 5, connectTimeout: 12_000, reconnectPeriod: 0, clientId: `tg-acl-${Math.random().toString(16).slice(2, 8)}` });
  const failed = await new Promise((done) => {
    c.once("connect", () => done(null));
    c.once("error", (e) => done(e.message));
    setTimeout(() => done("no answer"), 13_000);
  });
  if (failed) {
    c.end(true);
    return bad(`${label}: login failed (${failed})`, `check the ${username} user in EMQX -> Access Control -> Authentication`);
  }
  const may = {};
  for (const [name, topic] of Object.entries(PROBES))
    may[name] = await new Promise((done) => {
      c.publish(topic, JSON.stringify({ type: "ACL_TEST" }), { qos: 1 }, (err) => done(!err));
      setTimeout(() => done(false), 6000);
    });
  c.end(true);
  if (may.dr && !may.cmd && !may.telemetry) ok(`${label}: may send grid help requests and nothing else`);
  else bad(`${label}: grid help ${may.dr ? "allowed" : "denied"}, cmd ${may.cmd ? "allowed" : "denied"}, telemetry ${may.telemetry ? "allowed" : "denied"}`, "allow publish only on thandagrid/v1/feeder/+/dr");
}

const fw = readFirmwareSecrets();
await serverAclTest(web.NEXT_PUBLIC_MQTT_URL, web.MQTT_SERVER_USERNAME, web.MQTT_SERVER_PASSWORD);
await aclTest("website (thandagrid-web)", web.NEXT_PUBLIC_MQTT_URL, web.NEXT_PUBLIC_MQTT_USERNAME, web.NEXT_PUBLIC_MQTT_PASSWORD);
if (app) await aclTest("family app (thandagrid-family)", app.EXPO_PUBLIC_MQTT_URL, app.EXPO_PUBLIC_MQTT_USERNAME, app.EXPO_PUBLIC_MQTT_PASSWORD);
else skip("family app: family-app/.env.local not found (Demo puck until you add it)");
if (fw?.host) await aclTest("puck (thandapuck-device)", `mqtts://${fw.host}:${fw.port}`, fw.user, fw.pass);
else skip("puck: MQTT_HOST in firmware/ThandaPuck/secrets.h not filled in yet");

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
console.log("Family app (family-app/.env.local)");
if (!app) skip("not configured: the app runs the Demo puck");
else {
  if (app.EXPO_PUBLIC_USE_MOCK === "false") ok("live mode");
  else skip("EXPO_PUBLIC_USE_MOCK is not false: Demo puck");
  if (app.EXPO_PUBLIC_API_BASE) ok(`API base ${app.EXPO_PUBLIC_API_BASE}`);
  else skip("EXPO_PUBLIC_API_BASE empty: fine for the website build; phones need the Vercel URL for Saathi");
}

console.log(failures ? `\n${failures} thing(s) to fix.\n` : "\nAll configured services work.\n");
process.exit(failures ? 1 : 0);
