// What the pucks report beyond the live reading: each hour of the AC (the family's own saving), what the family told about the
// AC, and each home's summary for the shared model. Tables: supabase/own-savings.sql. Until that file was run nothing is
// stored here, and the rest of the app works as before.
import "server-only";
import { sharedStart, voteOk, VOTE, type HomeVote } from "../shared-model";
import { supabaseHeaders } from "../supabase";
import { serverSelect } from "./supabaseAdmin";

async function write(path: string, body: unknown, prefer = "return=minimal"): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return false;
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method: "POST",
    headers: { ...supabaseHeaders(key), "Content-Type": "application/json", Prefer: prefer },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  return !!res?.ok;
}

const INVERTER = 0.92; // energy left per degree warmer, lab tests of Indian ACs
const FIXED = 0.967;

/** One minute of the AC as the puck reported it, or null when nothing ran. */
export function acMinute(b: Record<string, unknown>) {
  const set = b.setC;
  if (b.acOn !== true || b.test === true || b.demo === true || typeof set !== "number" || set < 16 || set > 30) return null;
  const usual = typeof b.usual === "number" && b.usual >= 16 && b.usual <= 30 ? b.usual : null;
  // their own choice (and "cool me fast"): they would have done that without the puck, so nothing is counted as saved
  const own = usual === null || b.mode === "USER_HOLD" || b.mode === "COOL_FAST";
  const on = (f: number) => Math.pow(f, set - 24);
  const save = (f: number) => (own ? 0 : Math.pow(f, usual - 24) - on(f));
  return { onI: on(INVERTER), onF: on(FIXED), saveI: save(INVERTER), saveF: save(FIXED) };
}

const roomOf = (b: Record<string, unknown>) => (Number.isInteger(b.room) && (b.room as number) >= 0 && (b.room as number) <= 7 ? (b.room as number) : 0);

/** Called with every reading the puck hands in for storing. Never holds the reading up, never fails it. */
export async function noteReading(id: string, b: Record<string, unknown>, ts: string): Promise<void> {
  const device = id.toLowerCase();
  const m = acMinute(b);
  const jobs: Promise<unknown>[] = [];
  if (m) {
    const hour = new Date(Math.floor(Date.parse(ts) / 3600_000) * 3600_000).toISOString();
    jobs.push(write("rpc/ac_minute", { p_device: device, p_room: roomOf(b), p_hour: hour, p_on_i: m.onI, p_on_f: m.onF, p_save_i: m.saveI, p_save_f: m.saveF }));
  }
  // firmware 1.8.0+, once an hour, only while the family lets the puck share
  const raw = Array.isArray(b.vote) ? (b.vote as unknown[]) : null;
  if (raw && raw.length === VOTE + 2) {
    const [usual, nights, ...v] = raw as number[];
    if (voteOk({ usual, nights, v }))
      jobs.push(write("home_votes?on_conflict=device_id,room", { device_id: device, room: roomOf(b), usual: Math.round(usual), nights: Math.round(nights), v: v.map(Math.round), cool_min: typeof b.coolMin === "number" ? b.coolMin : null, updated_at: new Date().toISOString() }, "resolution=merge-duplicates,return=minimal"));
  }
  await Promise.allSettled(jobs);
}

/** All rows of a query: the database hands out at most 1000 at a time. */
async function all<T>(path: string, most = 20_000): Promise<T[]> {
  const out: T[] = [];
  while (out.length < most) {
    const rows = await serverSelect<T>(`${path}&limit=1000&offset=${out.length}`);
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

export interface HourRow { hour: string; minutes: number; on_i: number; on_f: number; save_i: number; save_f: number }
export const roomHours = (id: string, room: number, since: Date) =>
  all<HourRow>(`ac_hours?select=hour,minutes,on_i,on_f,save_i,save_f&device_id=eq.${id.toLowerCase()}&room=eq.${room}&hour=gte.${since.toISOString()}&order=hour.asc`);

export interface AcRow { device_id: string; room: number; brand: string | null; kind: string | null; age: number | null }
/** The ACs in a family's saved app data. Anything odd is left out. */
export function acRows(data: unknown): AcRow[] {
  const devices = (data as { devices?: unknown })?.devices;
  if (!Array.isArray(devices)) return [];
  return devices.slice(0, 20).flatMap((x) => {
    const d = x as { id?: unknown; puckId?: unknown; puckRoom?: unknown; ac?: { brand?: unknown; kind?: unknown; age?: unknown } };
    const id = typeof d?.puckId === "string" ? d.puckId : d?.id;
    if (!d?.ac || typeof d.ac !== "object" || typeof id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) return [];
    const brand = typeof d.ac.brand === "string" && /^[A-Za-z ]{2,20}$/.test(d.ac.brand) ? d.ac.brand : null;
    const kind = d.ac.kind === "inverter" || d.ac.kind === "fixed" ? d.ac.kind : null;
    const age = typeof d.ac.age === "number" && d.ac.age >= 0 && d.ac.age <= 40 ? Math.round(d.ac.age) : null;
    return [{ device_id: id.toLowerCase(), room: Number.isInteger(d.puckRoom) ? Math.min(7, Math.max(0, d.puckRoom as number)) : 0, brand, kind, age }];
  });
}
export const saveAcInfo = (rows: AcRow[]) =>
  rows.length ? write("ac_info?on_conflict=device_id,room", rows.map((r) => ({ ...r, updated_at: new Date().toISOString() })), "resolution=merge-duplicates,return=minimal") : Promise.resolve(true);

export interface StartNumbers { v: number; n: number; w: number[] }
/** The newest start numbers of the shared model, worked out again when the last ones are a day old. */
export async function newestStart(now = Date.now()): Promise<StartNumbers | null> {
  const read = async () => (await serverSelect<{ version: number; made_at: string; homes: number; w: number[] }>("shared_start?select=version,made_at,homes,w&order=version.desc&limit=1"))[0];
  let last = await read();
  if (!last || now - Date.parse(last.made_at) > 86400_000) {
    const since = new Date(now - 120 * 86400_000).toISOString(); // homes heard from in the last 4 months
    const homes = await all<HomeVote>(`home_votes?select=usual,nights,v&updated_at=gte.${since}&order=device_id.asc,room.asc`, 50_000);
    const s = sharedStart(homes);
    if (await write("shared_start", { homes: homes.length, w: s?.w ?? [], gain: s?.gain ?? 0 })) last = await read();
  }
  return last && last.w.length ? { v: last.version, n: last.homes, w: last.w } : null;
}
