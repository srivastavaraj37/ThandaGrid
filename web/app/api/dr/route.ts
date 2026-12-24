// DISCOM grid help request over HTTPS. The DISCOM page POSTs it here as well as over MQTT; the puck and the family
// app GET it when their network blocks the MQTT ports (they then ask about once a minute). MQTT is unchanged.
// Same trust as the MQTT send from the DISCOM page: anyone who can open that page can ask. Values are checked.

import { DR_TYPE, currentDr, drDeviceId, isFeederId, parseDrPost } from "@/lib/dr-request";
import { json, preflight, rateLimited } from "@/lib/server/http";
import { serverInsert, serverSelect } from "@/lib/server/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (rateLimited(req, "dr-post", 10, 60_000)) return json(req, { error: "slow down" }, 429);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const p = parseDrPost(body, Math.floor(Date.now() / 1000));
  if (!p) return json(req, { error: "not a valid grid help request" }, 400);
  try {
    await serverInsert("events", {
      device_id: drDeviceId(p.feeder),
      ts: new Date().toISOString(),
      type: DR_TYPE,
      detail: JSON.stringify(p.dr),
    });
    return json(req, { ok: true });
  } catch {
    return json(req, { error: "dr/unavailable" }, 503);
  }
}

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
