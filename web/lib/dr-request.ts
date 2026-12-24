// DISCOM grid help request ("Ask for help"), kept on the website as well as sent over MQTT, so a puck or an app
// whose network blocks the MQTT ports still gets it over HTTPS (port 443): GET /api/dr?feeder=f1.
import type { DrMessage } from "./contract";

export const DR_TYPE = "DR_REQUEST";
export const drDeviceId = (feeder: string) => `feeder-${feeder}`;
export const isFeederId = (f: unknown): f is string => typeof f === "string" && /^f[0-9]{1,2}$/.test(f);

const MAX_LENGTH_S = 12 * 3600; // a request covers one evening at most

/** The request the DISCOM page sends, checked. null when anything is missing or out of range. `now` in unix seconds. */
export function parseDrPost(body: unknown, now: number): { feeder: string; dr: DrMessage } | null {
  const b = body as Partial<DrMessage> & { feeder?: unknown };
  if (!b || !isFeederId(b.feeder) || typeof b.active !== "boolean") return null;
  const start = Number(b.start), end = Number(b.end);
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  if (Math.abs(start - now) > 600 || end < start || end - start > MAX_LENGTH_S) return null;
  const reason = typeof b.reason === "string" ? b.reason.slice(0, 120) : "";
  return { feeder: b.feeder, dr: { active: b.active, start, end, reason } };
}

/** The latest stored request as the puck and the app read it: one that has ended is reported as not active. */
export function currentDr(detail: string | null | undefined, now: number): DrMessage | null {
  try {
    const d = JSON.parse(detail ?? "") as DrMessage;
    if (typeof d.active !== "boolean" || !Number.isInteger(d.start) || !Number.isInteger(d.end)) return null;
    return { active: d.active && now < d.end, start: d.start, end: d.end, reason: String(d.reason ?? "").slice(0, 120) };
  } catch {
    return null;
  }
}
