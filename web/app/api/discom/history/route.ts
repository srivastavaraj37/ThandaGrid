// The saved readings and events of our own test puck, for the Our prototype page. Only the master account (reviewers) may
// see them: a DISCOM's own staff never see a home's readings.
import { config } from "@/lib/config";
import { canSeePrototype } from "@/lib/discom-roles";
import { db, gate, reply } from "@/lib/server/discom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOURS: Record<string, number> = { "6h": 6, "24h": 24, "7d": 7 * 24 };

export async function GET(req: Request) {
  const user = await gate(req, canSeePrototype);
  if (user instanceof Response) return user;
  const hours = HOURS[new URL(req.url).searchParams.get("range") ?? ""];
  if (!hours) return reply({ error: "range" }, 400);
  const since = encodeURIComponent(new Date(Date.now() - hours * 3600_000).toISOString());
  try {
    const [rows, events] = await Promise.all([
      db(`telemetry?select=*&device_id=eq.${config.deviceId}&ts=gt.${since}&order=ts.desc&limit=1500`),
      db(`events?select=device_id,ts,type,detail&device_id=eq.${config.deviceId}&order=ts.desc&limit=50`),
    ]);
    return reply({ rows, events });
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
