// The current DISCOM grid help request, for pucks and family apps whose network blocks the MQTT ports (they ask about
// once a minute). Read only: requests are made in /api/discom/request, by signed-in DISCOM staff.

import { DR_TYPE, currentDr, drDeviceId, isFeederId } from "@/lib/dr-request";
import { json, preflight, rateLimited } from "@/lib/server/http";
import { serverSelect } from "@/lib/server/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (rateLimited(req, "dr-get", 30, 60_000)) return json(req, { error: "slow down" }, 429);
  const feeder = new URL(req.url).searchParams.get("feeder");
  if (!isFeederId(feeder)) return json(req, { error: "feeder missing" }, 400);
  const rows = await serverSelect<{ detail: string | null }>(
    `events?select=detail&device_id=eq.${drDeviceId(feeder)}&type=eq.${DR_TYPE}&order=ts.desc&limit=1`,
  );
  const res = json(req, { dr: rows.length ? currentDr(rows[0].detail, Math.floor(Date.now() / 1000)) : null });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export const OPTIONS = preflight;
