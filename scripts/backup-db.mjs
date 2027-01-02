// A copy of the website's database on this laptop, outside the repository:  node scripts/backup-db.mjs
// Reads only. The copy holds customers' orders and a family's readings: never share it, never put it in the repository.
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.loadEnvFile(fileURLToPath(new URL("../web/.env.local", import.meta.url)));
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("The Supabase address or service key is missing in web/.env.local");

// The column each table is read in order of, so no row is missed between pages.
// Sign-in sessions are left out: they are keys, and everyone can sign in again.
const TABLES = {
  orders: "id", order_problems: "id", reviews: "id", telemetry: "id", events: "id", ac_hours: "device_id,room,hour", ac_info: "device_id,room",
  home_votes: "device_id,room", shared_start: "version", push_tokens: "token", discom_users: "id", discom_log: "id",
};
const PAGE = 1000;
const day = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const dir = join(homedir(), ".thandagrid", "db-copies", day);
mkdirSync(dir, { recursive: true });

async function copy(table, order) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const res = await fetch(`${url}/rest/v1/${table}?select=*&order=${order}&limit=${PAGE}&offset=${from}`, {
      headers: { apikey: key, ...(key.startsWith("ey") ? { Authorization: `Bearer ${key}` } : {}) },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const part = await res.json();
    rows.push(...part);
    if (part.length < PAGE) break;
  }
  writeFileSync(join(dir, `${table}.json`), JSON.stringify(rows));
  return rows.length;
}

const names = Object.keys(TABLES);
const done = await Promise.allSettled(names.map((t) => copy(t, TABLES[t])));
done.forEach((r, i) => console.log(`${names[i]}: ${r.status === "fulfilled" ? `${r.value} rows` : `NOT copied (${r.reason.message})`}`));
console.log(`Copy in ${dir}`);
process.exitCode = done.some((r) => r.status === "rejected") ? 1 : 0;
