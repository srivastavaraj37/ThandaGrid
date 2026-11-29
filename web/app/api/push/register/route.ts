// The Android app registers its FCM token here, with its role (family or DISCOM) and feeder.

import { json, preflight, rateLimited } from "@/lib/server/http";
import { serverInsert } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (rateLimited(req, "register", 10, 60_000)) return json(req, { error: "slow down" }, 429);
  let body: { token?: string; role?: string; feeder?: string };
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const token = (body.token || "").trim();
  if (!/^[\w:.-]{20,400}$/.test(token)) return json(req, { error: "bad token" }, 400);
  const role = body.role === "discom" ? "discom" : "family";
  const feeder = /^f\d{1,3}$/.test(body.feeder || "") ? body.feeder : "f1";
  try {
    await serverInsert("push_tokens", { token, role, feeder, updated_at: new Date().toISOString() }, "token");
    return json(req, { ok: true });
  } catch (err) {
    return json(req, { error: (err as Error).message.slice(0, 200) }, 503);
  }
}

export const OPTIONS = preflight;
