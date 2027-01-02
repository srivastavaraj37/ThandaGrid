// Linking a browser to a home. The paired phone leaves its pairing keys here, locked with the secret in the QR code that the
// browser shows; the browser of the same account collects them once. This server never sees the secret or the keys.

import { accountConfigured, accountFromRequest, linkBoxOk, saveLink, takeLink } from "@/lib/server/account";
import { json, preflight, rateLimited, readText } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!accountConfigured()) return json(req, { error: "link/not-configured" }, 503);
  if (rateLimited(req, "link-wait", 600, 10 * 60_000)) return json(req, { error: "link/too-many-requests" }, 429);
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f]{16}$/.test(id)) return json(req, { error: "link/bad-code" }, 400);
  const uid = await accountFromRequest(req);
  if (!uid) return json(req, { error: "link/not-signed-in" }, 401);
  try {
    return json(req, { box: await takeLink(uid, id) });
  } catch {
    return json(req, { error: "link/unavailable" }, 502);
  }
}

export async function POST(req: Request) {
  if (!accountConfigured()) return json(req, { error: "link/not-configured" }, 503);
  if (rateLimited(req, "link-give", 20, 10 * 60_000)) return json(req, { error: "link/too-many-requests" }, 429);
  const uid = await accountFromRequest(req);
  if (!uid) return json(req, { error: "link/not-signed-in" }, 401);
  const text = await readText(req, 24_000);
  let data: unknown = null;
  try {
    if (text !== null && text.length <= 6000) data = JSON.parse(text);
  } catch {
    // answered below
  }
  if (!linkBoxOk(data)) return json(req, { error: "link/bad-box" }, 400);
  try {
    await saveLink(uid, data);
    return json(req, { ok: true });
  } catch {
    return json(req, { error: "link/unavailable" }, 502);
  }
}

export const OPTIONS = preflight;
