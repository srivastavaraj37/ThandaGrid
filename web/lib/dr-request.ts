// DISCOM grid help request ("Ask for help"), kept on the website as well as sent over MQTT, so a puck or an app
// whose network blocks the MQTT ports still gets it over HTTPS (port 443): GET /api/dr?feeder=f1.
import type { DrMessage } from "./contract";

export const DR_TYPE = "DR_REQUEST";
export const drDeviceId = (feeder: string) => `feeder-${feeder}`;
export const isFeederId = (f: unknown): f is string => typeof f === "string" && /^f[0-9]{1,2}$/.test(f);

const IST = 19_800;
const DAY = 86_400;

/**
 * The times of a request sent now, in unix seconds. It runs until 12:45 AM, so every home can finish its turn, or for 12
 * hours, the longest the puck accepts. `hold` is when the puck really holds 28 °C (it does so from 6:30 PM to midnight
 * only), or null when the request is over before that.
 */
export function requestWindow(now: number): { start: number; end: number; hold: { from: number; to: number; midnight: boolean } | null } {
  const today = Math.floor((now + IST) / DAY) * DAY - IST;
  const midnight = today + DAY;
  const end = Math.min(midnight + 45 * 60, now + 12 * 3600);
  const from = Math.max(now, today + 18.5 * 3600);
  const to = Math.min(end, midnight);
  return { start: now, end, hold: from < to ? { from, to, midnight: to === midnight } : null };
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
