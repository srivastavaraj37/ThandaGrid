// Supabase over its REST API (PostgREST). Browser reads with the anon key (read-only by RLS);
// the server writes with the service role key in lib/server/supabaseAdmin.ts (server only). Schema: /web/supabase/schema.sql.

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

/** A stored row back to the reading the device sent. */
export const rowToTelemetry = (r: TelemetryRow): Telemetry => ({
  ts: Math.floor(new Date(r.ts).getTime() / 1000),
  roomC: r.room_c,
  roomRH: r.room_rh,
  acOn: r.ac_on,
  setC: r.set_c,
  fan: r.fan,
  mode: r.mode,
  irSent: r.ir_sent,
  slot: r.slot ?? 0,
  fw: r.fw ?? "",
  sensor: r.sensor ?? "",
  demo: r.demo ?? undefined,
  minute: r.minute ?? undefined,
});

/** The room the puck uses, from the details of its newest ROOM events (newest first); null when it never said. */
export function savedRoom(details: (string | null)[]): number | null {
  for (const d of details) {
    const m = /^(?:new )?room (\d)\b/.exec(d ?? "");
    if (m) return Number(m[1]);
  }
  return null;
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
