// Sends the two push notifications the apps use. The text is fixed here, so callers cannot send arbitrary messages.
//  dr-request:   family phones on the feeder: "DISCOM is asking for help this evening..."
//                (Expo tokens: the family app shows its grid request sheet; FCM tokens: opens /home)
//  feeder-alert: DISCOM phones: "Feeder 2 above 90% loading"

import { isExpoToken, sendExpoPush } from "@/lib/server/expoPush";
import { fcmConfigured, sendPush } from "@/lib/server/fcm";
import { json, preflight, rateLimited } from "@/lib/server/http";
import { serverSelect } from "@/lib/server/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DR_TEXT = "DISCOM is asking for help this evening: your AC stays at 28 °C until about midnight and the fan goes up. Accept?";

async function sendAll(tokens: string[], title: string, body: string, route: string, expoData: Record<string, string | number>, channelId: string) {
  const expo = tokens.filter(isExpoToken);
  const fcm = tokens.filter((t) => !isExpoToken(t));
  const [a, b] = await Promise.all([
    expo.length ? sendExpoPush(expo, { title, body, data: { ...expoData, route }, channelId }) : 0,
    fcm.length && fcmConfigured() ? sendPush(fcm, { title, body, route }) : 0,
  ]);
  return { sent: a + b, expo: expo.length, fcm: fcm.length };
}

export async function POST(req: Request) {
  if (rateLimited(req, "notify", 6, 60_000)) return json(req, { error: "slow down" }, 429);
  let body: { type?: string; feeder?: string; loading?: number; start?: number };
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const feeder = /^f\d{1,3}$/.test(body.feeder || "") ? body.feeder! : "f1";
  const feederName = `Feeder ${feeder.slice(1)}`;

  try {
    if (body.type === "dr-request") {
      const start = Number.isFinite(body.start) ? Math.floor(body.start!) : Math.floor(Date.now() / 1000);
      const rows = await serverSelect<{ token: string }>(`push_tokens?select=token&role=eq.family&feeder=eq.${feeder}`);
      const r = await sendAll(
        rows.map((x) => x.token),
        "ThandaGrid",
        DR_TEXT,
        "/home?help=1",
        // the family app turns this into the same request as the DISCOM topic (id dr-<start>), so it is shown once
        { kind: "grid-request", id: `dr-${start}`, message: DR_TEXT, credits: 0 },
        "grid-requests",
      );
      return json(req, { ok: true, ...r });
    }
    if (body.type === "feeder-alert") {
      const pct = Math.round(Number(body.loading) || 90);
      const text = `${feederName} above 90% loading (${pct}%, simulated)`;
      const rows = await serverSelect<{ token: string }>(`push_tokens?select=token&role=eq.discom`);
      const r = await sendAll(rows.map((x) => x.token), "ThandaGrid DISCOM", text, `/discom?feeder=${feeder}`, { kind: "feeder-alert", feeder }, "alerts");
      return json(req, { ok: true, ...r });
    }
    return json(req, { error: "unknown type" }, 400);
  } catch (err) {
    return json(req, { error: (err as Error).message.slice(0, 200) }, 502);
  }
}

export const OPTIONS = preflight;
