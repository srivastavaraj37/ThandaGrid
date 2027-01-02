// "Ask for help" and "End grid help" from the DISCOM dashboard. Only a signed-in admin, operator or master gets through.
// The request goes to the pucks and phones two ways: MQTT (instant) and the saved copy that GET /api/dr serves to
// networks that block MQTT. It is written to the activity log first, so no request leaves without a name on it.
import { after } from "next/server";
import { canAsk } from "@/lib/discom-roles";
import { DR_TYPE, drDeviceId, isFeederId, requestWindow } from "@/lib/dr-request";
import { gate, log, reply } from "@/lib/server/discom";
import { feedersLive, hasHomes } from "@/lib/server/discom-live";
import { publishDr } from "@/lib/server/dr-publish";
import { rateLimited, readJson } from "@/lib/server/http";
import { notifyFamilies } from "@/lib/server/notify";
import { serverInsert } from "@/lib/server/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The feeders with real homes: the request running now, the ones before it, and how many homes answered. Any signed-in account may see it. */
export async function GET(req: Request) {
  const user = await gate(req);
  if (user instanceof Response) return user;
  try {
    return reply({ feeders: await feedersLive() });
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(req: Request) {
  if (rateLimited(req, "discom-request", 10, 60_000)) return reply({ error: "slow-down" }, 429);
  const user = await gate(req, canAsk);
  if (user instanceof Response) return user;
  const body = (await readJson(req).catch(() => null)) as { feeder?: unknown; active?: unknown } | null;
  const feeder = body?.feeder;
  if (!isFeederId(feeder) || typeof body?.active !== "boolean") return reply({ error: "not-valid" }, 400);
  if (body.active && !hasHomes(feeder)) return reply({ error: "no-homes" }, 400); // simulated feeders are for Planning only
  // the server's clock sets the times, never the browser's
  const now = Math.floor(Date.now() / 1000);
  const { start, end } = body.active ? requestWindow(now) : { start: now, end: now };
  const name = `Feeder ${feeder.slice(1)}`;
  const dr = { active: body.active, start, end, reason: body.active ? `${name}: DISCOM asks for help in the evening peak` : "ended by DISCOM" };

  try {
    await log(user, dr.active ? "ask" : "end", { feeder });
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
  const [live, saved] = await Promise.all([
    publishDr(feeder, dr).catch(() => false),
    serverInsert("events", { device_id: drDeviceId(feeder), ts: new Date().toISOString(), type: DR_TYPE, detail: JSON.stringify(dr) }).then(
      () => true,
      () => false,
    ),
  ]);
  if (!live && !saved) {
    await log(user, "not_delivered", { feeder }).catch(() => {});
    return reply({ error: "not-delivered" }, 502);
  }
  if (dr.active) after(() => notifyFamilies(feeder, dr.start).catch(() => {}));
  return reply({ ok: true, live, saved });
}
