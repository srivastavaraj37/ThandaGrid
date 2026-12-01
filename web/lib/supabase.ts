// Supabase over its REST API (PostgREST). Browser reads with the anon key (read-only by RLS);
// the server writes with the service role key in app/api routes. Schema: /web/supabase/schema.sql.

import { config, supabaseConfigured } from "./config";
import type { DeviceEvent, DeviceMode, Telemetry } from "./contract";

/**
 * Request headers for a Supabase key. New-style keys (sb_publishable_..., sb_secret_...) are not JWTs and go only in
 * the apikey header; legacy JWT keys (eyJ...) also go in Authorization.
 */
export function supabaseHeaders(key: string): Record<string, string> {
  return key.startsWith("sb_") ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}

export interface TelemetryRow {
  device_id: string;
  ts: string; // ISO
  room_c: number;
  room_rh: number;
  ac_on: boolean;
  set_c: number;
  fan: number;
  mode: DeviceMode;
  ir_sent: boolean;
  slot: number | null;
  fw: string | null;
  sensor: string | null;
  demo: boolean | null;
  minute: number | null;
}

export interface EventRow {
  device_id: string;
  ts: string;
  type: DeviceEvent["type"];
  detail: string | null;
}

export function telemetryToRow(deviceId: string, t: Telemetry): TelemetryRow {
  return {
    device_id: deviceId,
    ts: new Date((t.ts > 1e12 ? t.ts : t.ts * 1000) || Date.now()).toISOString(),
    room_c: t.roomC,
    room_rh: t.roomRH,
    ac_on: t.acOn,
    set_c: t.setC,
    fan: t.fan,
    mode: t.mode,
    ir_sent: t.irSent,
    slot: t.slot ?? null,
    fw: t.fw ?? null,
    sensor: t.sensor ?? null,
    demo: t.demo ?? null,
    minute: t.minute ?? null,
  };
}

async function read<T>(path: string): Promise<T[]> {
  if (!supabaseConfigured()) return [];
  const res = await fetch(`${config.supabase.url}/rest/v1/${path}`, {
    headers: supabaseHeaders(config.supabase.anonKey),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}`);
  return res.json();
}

/** Real device history, newest first. */
export const fetchTelemetry = (deviceId: string, sinceIso: string, limit = 1500) =>
  read<TelemetryRow>(
    `telemetry?device_id=eq.${encodeURIComponent(deviceId)}&ts=gte.${encodeURIComponent(sinceIso)}&order=ts.desc&limit=${limit}`,
  );

export const fetchLatestTelemetry = async (deviceId: string) =>
  (await read<TelemetryRow>(`telemetry?device_id=eq.${encodeURIComponent(deviceId)}&order=ts.desc&limit=1`))[0] ?? null;

export const fetchEvents = (deviceId: string, limit = 50) =>
  read<EventRow>(`events?device_id=eq.${encodeURIComponent(deviceId)}&order=ts.desc&limit=${limit}`);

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
  });
  if (!res.ok) throw new Error(`Supabase insert ${res.status}: ${await res.text()}`);
}

/** Server only: read with the service role key. */
export async function serverSelect<T>(path: string): Promise<T[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return [];
  const res = await fetch(`${url}/rest/v1/${path}`, { headers: supabaseHeaders(key), cache: "no-store" });
  return res.ok ? res.json() : [];
}
