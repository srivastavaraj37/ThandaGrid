// What is really running on each feeder: the grid help request, who sent it, and how many homes answered.
// DISCOM staff get counts only, never a home's room readings.
import "server-only";
import { config } from "../config";
import { currentDr, DR_TYPE, drDeviceId } from "../dr-request";
import type { FeederLive } from "../discom-live";
import { db } from "./discom";

/** The pucks on each feeder. One real puck today. */
const PUCKS: Record<string, string[]> = { [config.deviceFeeder]: [config.deviceId] };
/** The puck saves a reading a minute, and an upload can be late. Older than this is offline. */
const ONLINE_MS = 4 * 60_000;

async function one(feeder: string, now: number): Promise<FeederLive> {
  const pucks = PUCKS[feeder] ?? [];
  const [last, ...seen] = await Promise.all([
    db<{ detail: string }>(`events?select=detail&device_id=eq.${drDeviceId(feeder)}&type=eq.${DR_TYPE}&order=ts.desc&limit=1`),
    ...pucks.map((id) => db<{ ts: string }>(`telemetry?select=ts&device_id=eq.${id}&order=ts.desc&limit=1`)),
  ]);
  const live: FeederLive = { request: null, homes: pucks.length, online: seen.filter((r) => r[0] && now - Date.parse((r[0] as { ts: string }).ts) < ONLINE_MS).length, yes: 0, no: 0 };
  const dr = currentDr(last[0]?.detail, Math.floor(now / 1000));
  if (!dr?.active) return live;

  const since = encodeURIComponent(new Date(dr.start * 1000 - 60_000).toISOString());
  const [asked, ...replies] = await Promise.all([
    db<{ name: string }>(`discom_log?select=name&action=eq.ask&feeder=eq.${feeder}&ts=gt.${since}&order=ts.desc&limit=1`),
    ...pucks.map((id) => db<{ detail: string | null }>(`events?select=detail&device_id=eq.${id}&type=eq.EVENT_REPLY&ts=gt.${since}&order=ts.desc&limit=1`)),
  ]);
  live.request = { start: dr.start, end: dr.end, by: asked[0]?.name ?? null };
  for (const r of replies) {
    const said = (r[0] as { detail: string | null } | undefined)?.detail ?? "";
    if (/accepted/.test(said)) live.yes++;
    else if (/not today/.test(said)) live.no++;
  }
  return live;
}

export async function feedersLive(feeders: string[]): Promise<Record<string, FeederLive>> {
  const now = Date.now();
  return Object.fromEntries(await Promise.all(feeders.map(async (f) => [f, await one(f, now)] as const)));
}
