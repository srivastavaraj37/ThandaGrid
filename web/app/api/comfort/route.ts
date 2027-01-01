// Family app: the cloud comfort profile for one of the family's pucks, learned from their whole history of
// choices (lib/comfort-model.ts). The app hands it to the puck as a PROFILE command. Signed-in families only,
// and only for a puck saved in their own account.

import { fitProfile, choicesSinceReset } from "@/lib/comfort-model";
import { accountConfigured, accountFromRequest, loadAccount } from "@/lib/server/account";
import { newestStart } from "@/lib/server/homes";
import { json, preflight, rateLimited } from "@/lib/server/http";
import { serverSelect } from "@/lib/server/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!accountConfigured()) return json(req, { error: "comfort/not-configured" }, 503);
  if (rateLimited(req, "comfort", 30, 10 * 60_000)) return json(req, { error: "comfort/too-many-requests" }, 429);
  const uid = await accountFromRequest(req);
  if (!uid) return json(req, { error: "comfort/not-signed-in" }, 401);
  const deviceId = new URL(req.url).searchParams.get("deviceId") ?? "";
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(deviceId)) return json(req, { error: "deviceId missing" }, 400);
  // one puck, many rooms: each room has its own profile (0 = the puck's first room, also for older apps)
  const roomParam = new URL(req.url).searchParams.get("room") ?? "0";
  if (!/^[0-7]$/.test(roomParam)) return json(req, { error: "room must be 0 to 7" }, 400);
  const room = Number(roomParam);
  try {
    const account = (await loadAccount(uid)) as { devices?: { id?: string; puckId?: string }[] } | null;
    if (!account?.devices?.some((d) => [d.id, d.puckId].some((x) => x?.toLowerCase() === deviceId.toLowerCase()))) return json(req, { error: "comfort/not-your-puck" }, 403);
    const since = new Date(Date.now() - 180 * 86400_000).toISOString();
    // the app may keep the id in capitals (from the QR code); the puck writes its history as it is set in the puck
    const ids = [...new Set([deviceId, deviceId.toLowerCase(), deviceId.toUpperCase()])].join(",");
    const events = await serverSelect<{ ts: string; type: string; detail: string | null }>(
      `events?select=ts,type,detail&device_id=in.(${ids})&type=in.(LEARNED,LEARN_RESET)&ts=gte.${since}&order=ts.asc&limit=5000`,
    );
    const choices = choicesSinceReset(events, room);
    // made "at" the family's latest choice: the same history gives the same profile, so the puck stores it once
    const profile = choices.length ? fitProfile(choices, choices[choices.length - 1].ts) : null;
    // what all homes together taught the shared model (lib/shared-model.ts); null while there are too few
    const start = await newestStart().catch(() => null);
    return json(req, { profile, choices: choices.length, start });
  } catch {
    return json(req, { error: "comfort/unavailable" }, 502);
  }
}

export const OPTIONS = preflight;
