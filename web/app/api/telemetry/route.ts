// The real ThandaPuck POSTs one telemetry row per minute here (and events as they happen).
// Auth: shared secret in the "x-tg-secret" header. While a family app is open the app hands the puck's row in for it
// (the puck then keeps its live line open): "x-tg-sign" is the puck's own signature of the row, made with the same secret,
// which the app never has. Values are stored exactly as sent, never edited.

import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";
import { isTelemetry, type DeviceEvent } from "@/lib/contract";
import { saveEventOnce } from "@/lib/server/answers";
import { accountFromRequest, loadAccount, ownsPuck } from "@/lib/server/account";
import { canSeePrototype } from "@/lib/discom-roles";
import { gate } from "@/lib/server/discom";
import { json, preflight, rateLimited, readText } from "@/lib/server/http";
import { noteReading } from "@/lib/server/homes";
import { serverInsert, serverSelect } from "@/lib/server/supabaseAdmin";
import { rowToTelemetry, savedRoom, telemetryToRow, type TelemetryRow } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EVENT_TYPES = new Set(["IR_SENT", "USER_OVERRIDE", "COMFORT_GUARD", "EVENT_START", "EVENT_END", "BOOT", "FEEL_HOT", "EVENT_REPLY", "SENSOR_ERROR", "SENSOR_OK",
  // firmware 0.8+: comfort learning, timers and the cloud profile (the cloud comfort model learns from LEARNED)
  "FEEDBACK", "LEARNED", "LEARN_RESET", "BACK_TO_PLAN", "TIMER", "PROFILE", "RULE_HELD", "PAIRED", "ROOM", "COOL_FAST", "COOL_DONE", "ROOM_PACE", "UPDATE"]);

function signedByPuck(text: string, sign: string | null, secret: string): boolean {
  if (!sign || !/^[0-9a-f]{64}$/.test(sign)) return false;
  return timingSafeEqual(createHmac("sha256", secret).update(text).digest(), Buffer.from(sign, "hex"));
}

export async function POST(req: Request) {
  const secret = process.env.TELEMETRY_SECRET;
  const text = await readText(req, 20_000);
  if (text === null) return json(req, { error: "too long" }, 413);
  const signed = !!secret && signedByPuck(text, req.headers.get("x-tg-sign"), secret);
  if (!secret || (!signed && req.headers.get("x-tg-secret") !== secret)) return json(req, { error: "unauthorized" }, 401);

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text);
    if (!body || typeof body !== "object") throw new Error();
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const deviceId = typeof body.deviceId === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(body.deviceId) ? body.deviceId : null;
  if (!deviceId) return json(req, { error: "deviceId missing" }, 400);

  try {
    if (body.kind === "event") {
      const e = body as unknown as DeviceEvent;
      if (!EVENT_TYPES.has(e.type)) return json(req, { error: "unknown event type" }, 400);
      await saveEventOnce({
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
    const row = telemetryToRow(deviceId, body);
    // two apps may hand in the same reading
    const same = signed ? await serverSelect(`telemetry?select=ts&device_id=eq.${deviceId}&ts=eq.${encodeURIComponent(row.ts)}&limit=1`) : [];
    if (!same.length) await Promise.all([serverInsert("telemetry", row), noteReading(deviceId, body as unknown as Record<string, unknown>, row.ts)]);
    return json(req, { ok: true });
  } catch (err) {
    return json(req, { error: (err as Error).message }, 503);
  }
}

/**
 * The newest saved reading of one puck, in the puck's own format, for the family app on the website when the network
 * blocks MQTT, and for the reviewers' page about our own prototype. A reading shows if someone is home, so it is private:
 * only the family that has this puck in its account may see it, and reviewers for our own test puck. `room` comes from the puck's last ROOM event.
 */
export async function GET(req: Request) {
  if (rateLimited(req, "telemetry-get", 60, 60_000)) return json(req, { error: "slow down" }, 429);
  const id = new URL(req.url).searchParams.get("device") ?? "";
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return json(req, { error: "device missing" }, 400);
  const uid = await accountFromRequest(req);
  if (uid) {
    if (!ownsPuck(await loadAccount(uid).catch(() => null), id)) return json(req, { error: "private" }, 403);
  } else {
    const user = await gate(req, canSeePrototype);
    if (user instanceof Response) return user;
    if (id.toLowerCase() !== config.deviceId.toLowerCase()) return json(req, { error: "private" }, 403);
  }
  const ids = [...new Set([id, id.toLowerCase(), id.toUpperCase()])].join(","); // the app may keep the id in capitals
  const [rows, moves] = await Promise.all([
    serverSelect<TelemetryRow>(`telemetry?device_id=in.(${ids})&order=ts.desc&limit=1`),
    serverSelect<{ detail: string | null }>(`events?select=detail&device_id=in.(${ids})&type=eq.ROOM&order=ts.desc&limit=5`),
  ]);
  const room = savedRoom(moves.map((m) => m.detail));
  const res = json(req, { reading: rows.length ? { ...rowToTelemetry(rows[0]), ...(room === null ? {} : { room }) } : null });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export const OPTIONS = preflight;
