// Supabase with the service role key. SERVER ONLY: importing this from browser code fails the build.
// The key (SUPABASE_SERVICE_ROLE_KEY) bypasses row level security, so it must never reach a browser or the app.
import "server-only";
import { supabaseHeaders } from "../supabase";

/** Server only: insert rows with the service role key. */
export async function serverInsert(table: "telemetry" | "events" | "push_tokens", rows: object | object[], upsertOn?: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase is not configured on the server");
  const res = await fetch(`${url}/rest/v1/${table}${upsertOn ? `?on_conflict=${upsertOn}` : ""}`, {
    method: "POST",
    headers: {
      ...supabaseHeaders(key),
      "Content-Type": "application/json",
      Prefer: upsertOn ? "resolution=merge-duplicates,return=minimal" : "return=minimal",
    },
    body: JSON.stringify(rows),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Supabase insert ${res.status}: ${await res.text()}`);
}

/** Server only: read with the service role key. */
export async function serverSelect<T>(path: string): Promise<T[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return [];
  const res = await fetch(`${url}/rest/v1/${path}`, { headers: supabaseHeaders(key), cache: "no-store", signal: AbortSignal.timeout(8000) });
  return res.ok ? res.json() : [];
}
