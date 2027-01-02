// Phones register their push token here, with their role (family or DISCOM) and feeder.
// Two kinds: Expo tokens from the family app (family-app) and FCM tokens from the DISCOM app (Capacitor).

import { isExpoToken } from "@/lib/server/expoPush";
import { gate } from "@/lib/server/discom";
import { json, preflight, rateLimited, readJson } from "@/lib/server/http";
import { serverInsert } from "@/lib/server/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (rateLimited(req, "register", 10, 60_000)) return json(req, { error: "slow down" }, 429);
  let body: { token?: string; role?: string; feeder?: string };
  try {
    body = await readJson(req);
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const token = (body.token || "").trim();
  const expo = isExpoToken(token);
  if (!expo && !/^[\w:.-]{20,400}$/.test(token)) return json(req, { error: "bad token" }, 400);
  const role = body.role === "discom" ? "discom" : "family";
  if (role === "discom") {
    const user = await gate(req);
    if (user instanceof Response) return user;
  }
  const feeder = /^f\d{1,3}$/.test(body.feeder || "") ? body.feeder : "f1";
  try {
    await serverInsert(
      "push_tokens",
      { token, role, feeder, kind: expo ? "expo" : "fcm", updated_at: new Date().toISOString() },
      "token",
    );
    return json(req, { ok: true });
  } catch (err) {
    return json(req, { error: (err as Error).message.slice(0, 200) }, 503);
  }
}

export const OPTIONS = preflight;
