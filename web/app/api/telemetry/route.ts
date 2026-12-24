// The real ThandaPuck POSTs one telemetry row per minute here (and events as they happen).
// Auth: shared secret in the "x-tg-secret" header. Values are stored exactly as sent, never edited.

import { isTelemetry, type DeviceEvent } from "@/lib/contract";
import { json, preflight } from "@/lib/server/http";
import { serverInsert } from "@/lib/server/supabaseAdmin";
import { telemetryToRow } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EVENT_TYPES = new Set(["IR_SENT", "USER_OVERRIDE", "COMFORT_GUARD", "EVENT_START", "EVENT_END", "BOOT", "FEEL_HOT", "EVENT_REPLY", "SENSOR_ERROR", "SENSOR_OK",
  // firmware 0.8+: comfort learning, timers and the cloud profile (the cloud comfort model learns from LEARNED)
  "FEEDBACK", "LEARNED", "LEARN_RESET", "BACK_TO_PLAN", "TIMER", "PROFILE", "RULE_HELD", "PAIRED", "ROOM"]);

export async function POST(req: Request) {
  const secret = process.env.TELEMETRY_SECRET;
  if (!secret || req.headers.get("x-tg-secret") !== secret) return json(req, { error: "unauthorized" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const deviceId = typeof body.deviceId === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(body.deviceId) ? body.deviceId : null;
  if (!deviceId) return json(req, { error: "deviceId missing" }, 400);

  try {
    if (body.kind === "event") {
      const e = body as unknown as DeviceEvent;
      if (!EVENT_TYPES.has(e.type)) return json(req, { error: "unknown event type" }, 400);
      await serverInsert("events", {
        device_id: deviceId,
        ts: new Date((e.ts > 1e12 ? e.ts : e.ts * 1000) || Date.now()).toISOString(),
        type: e.type,
        detail: typeof e.detail === "string" ? e.detail.slice(0, 200) : null,
      });
      return json(req, { ok: true });
    }
    if (!isTelemetry(body)) return json(req, { error: "not a telemetry payload" }, 400);
    if (body.roomC < -10 || body.roomC > 60 || body.roomRH < 0 || body.roomRH > 100) {
      return json(req, { error: "sensor value out of range" }, 422);
    }
    await serverInsert("telemetry", telemetryToRow(deviceId, body));
    return json(req, { ok: true });
  } catch (err) {
    return json(req, { error: (err as Error).message }, 503);
  }
}

export const OPTIONS = preflight;
