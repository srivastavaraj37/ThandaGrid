// Sends the two push notifications the apps use. The text is fixed here, so callers cannot send arbitrary messages.
//  dr-request:   family phones on the feeder: "DISCOM is asking for help this evening..."
//  feeder-alert: DISCOM phones: "Feeder 2 above 90% loading"

import { fcmConfigured, sendPush } from "@/lib/server/fcm";
import { json, preflight, rateLimited } from "@/lib/server/http";
import { serverSelect } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!fcmConfigured()) return json(req, { error: "not-configured", sent: 0 }, 503);
  if (rateLimited(req, "notify", 6, 60_000)) return json(req, { error: "slow down" }, 429);
  let body: { type?: string; feeder?: string; loading?: number };
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const feeder = /^f\d{1,3}$/.test(body.feeder || "") ? body.feeder! : "f1";
  const feederName = `Feeder ${feeder.slice(1)}`;

  try {
    if (body.type === "dr-request") {
      const rows = await serverSelect<{ token: string }>(`push_tokens?select=token&role=eq.family&feeder=eq.${feeder}`);
      const sent = await sendPush(
        rows.map((r) => r.token),
        { title: "ThandaGrid", body: "DISCOM is asking for help this evening, only your fan will go faster. Accept?", route: "/home?help=1" },
      );
      return json(req, { ok: true, sent });
    }
    if (body.type === "feeder-alert") {
      const pct = Math.round(Number(body.loading) || 90);
      const rows = await serverSelect<{ token: string }>(`push_tokens?select=token&role=eq.discom`);
      const sent = await sendPush(
        rows.map((r) => r.token),
        { title: "ThandaGrid DISCOM", body: `${feederName} above 90% loading (${pct}%, simulated)`, route: `/discom?feeder=${feeder}` },
      );
      return json(req, { ok: true, sent });
    }
    return json(req, { error: "unknown type" }, 400);
  } catch (err) {
    return json(req, { error: (err as Error).message.slice(0, 200) }, 502);
  }
}

export const OPTIONS = preflight;
