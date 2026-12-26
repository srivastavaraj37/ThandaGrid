// The Live area of the DISCOM dashboard: feeders with real homes, the grid help request running on them, the ones before
// it, who sent and ended them, and how many homes answered. Staff get counts only, never a home's room readings.
import "server-only";
import { config } from "../config";
import type { AllLive, FeederLive, HelpRequest } from "../discom-live";
import { currentDr, DR_TYPE, drDeviceId } from "../dr-request";
import { db } from "./discom";

/** The pucks on each feeder. One real puck today. */
const PUCKS: Record<string, string[]> = { [config.deviceFeeder]: [config.deviceId] };
/** The puck saves a reading a minute, and an upload can be late. Older than this is offline. */
const ONLINE_MS = 4 * 60_000;
const PAST = 10;
const ROWS = 60;

export const hasHomes = (feeder: string) => !!PUCKS[feeder]?.length;

/** The pucks that can still answer a request running now. */
export const waitingPucks = (live: AllLive) =>
  Object.entries(live).flatMap(([feeder, f]) =>
    f.request && f.request.yes + f.request.no < f.homes ? (PUCKS[feeder] ?? []).map((puck) => ({ puck, start: f.request!.start })) : [],
  );

interface Saved {
  ts: string;
  detail: string | null;
}
interface Logged {
  ts: string;
  name: string;
  action: string;
}
const sec = (ts: string) => Date.parse(ts) / 1000;

/** Puts the saved messages, the activity log and the families' answers together. All lists newest first; `now` in unix seconds. */
export function requestsOf(messages: Saved[], log: Logged[], answers: Saved[][], now: number): HelpRequest[] {
  // the log is written just before the message; the two clocks may differ by a moment
  const who = (action: string, t: number) => log.find((l) => l.action === action && sec(l.ts) < t + 5 && sec(l.ts) > t - 60)?.name ?? null;
  return messages.flatMap((m, i) => {
    const dr = currentDr(m.detail, 0);
    if (!dr?.active) return [];
    const sent = sec(m.ts);
    const next = messages[i - 1];
    const cut = !!next && sec(next.ts) < dr.end;
    const stopped = cut ? sec(next.ts) : dr.end;
    const ended = cut && !currentDr(next.detail, 0)?.active;
    const said = answers.map((home) => home.find((a) => sec(a.ts) > sent - 5 && sec(a.ts) < stopped)?.detail ?? "");
    return [
      {
        start: dr.start,
        end: Math.floor(stopped),
        running: !cut && now < dr.end,
        by: who("ask", sent),
        endedBy: ended ? who("end", sec(next.ts)) : null,
        yes: said.filter((s) => /accepted/.test(s)).length,
        no: said.filter((s) => /not today/.test(s)).length,
      },
    ];
  });
}

async function one(feeder: string, now: number): Promise<FeederLive> {
  const pucks = PUCKS[feeder];
  const [messages, log, seen, answers] = await Promise.all([
    db<Saved>(`events?select=ts,detail&device_id=eq.${drDeviceId(feeder)}&type=eq.${DR_TYPE}&order=ts.desc&limit=${ROWS}`),
    db<Logged>(`discom_log?select=ts,name,action&feeder=eq.${feeder}&action=in.(ask,end)&order=ts.desc&limit=${ROWS}`),
    Promise.all(pucks.map((id) => db<{ ts: string }>(`telemetry?select=ts&device_id=eq.${id}&order=ts.desc&limit=1`))),
    Promise.all(pucks.map((id) => db<Saved>(`events?select=ts,detail&device_id=eq.${id}&type=eq.EVENT_REPLY&order=ts.desc&limit=${ROWS}`))),
  ]);
  const all = requestsOf(messages, log, answers, now / 1000);
  return {
    homes: pucks.length,
    online: seen.filter((r) => r[0] && now - Date.parse(r[0].ts) < ONLINE_MS).length,
    request: all.find((r) => r.running) ?? null,
    past: all.filter((r) => !r.running).slice(0, PAST),
  };
}

export async function feedersLive(): Promise<AllLive> {
  const now = Date.now();
  return Object.fromEntries(await Promise.all(Object.keys(PUCKS).map(async (f) => [f, await one(f, now)] as const)));
}
