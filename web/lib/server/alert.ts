// Tells the team on Telegram that something on the live site broke. Only the place and the kind of error are sent, never what a
// visitor typed, an address, a number or a key. The full error stays in the host's own log.
import "server-only";
import { tellTeam } from "./telegram";

const QUIET_MS = 30 * 60_000;
const told = new Map<string, number>();

/** One message per place in half an hour (for each running copy of the site). Never throws. */
export async function alertTeam(place: string, kind = "error"): Promise<boolean> {
  if (process.env.VERCEL_ENV !== "production") return false;
  const safe = (s: string) => s.replace(/[^\w /()[\].:-]/g, "").slice(0, 80);
  const key = `${safe(place)}|${safe(kind)}`;
  const now = Date.now();
  if (now - (told.get(key) ?? -QUIET_MS) < QUIET_MS) return false;
  if (told.size > 200) told.clear();
  told.set(key, now);
  return tellTeam(`ThandaGrid website: something broke\nWhere: ${safe(place)}\nWhat: ${safe(kind)}\nDetails are in the Vercel log.`).catch(() => false);
}
