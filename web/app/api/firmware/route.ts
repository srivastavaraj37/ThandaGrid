// Software update of the puck. The family app asks what is new (version, size, notes). The puck itself, with its secret, also gets
// the signature and the file; from=N goes on where a broken download stopped. The puck checks the signature before it starts anything.

import { createHash, timingSafeEqual } from "node:crypto";
import { releaseFile, releaseFor } from "@/lib/server/firmware";
import { json, preflight, rateLimited } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export async function GET(req: Request) {
  if (rateLimited(req, "firmware", 60, 10 * 60_000)) return json(req, { error: "slow down" }, 429);
  const q = new URL(req.url).searchParams;
  const device = q.get("device") ?? "";
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(device)) return json(req, { error: "device missing" }, 400);
  const secret = process.env.TELEMETRY_SECRET;
  const puck = !!secret && same(req.headers.get("x-tg-secret") ?? "", secret);
  const r = await releaseFor(device);
  const file = q.get("file");
  if (file !== null) {
    if (!puck) return json(req, { error: "unauthorized" }, 401);
    const from = Number(q.get("from") ?? 0);
    if (!r || r.v !== file || !Number.isInteger(from) || from < 0 || from >= r.size) return json(req, { error: "no such file" }, 404);
    const all = await releaseFile(r);
    if (!all || all.byteLength !== r.size) return json(req, { error: "file unavailable" }, 502);
    const body = all.slice(from);
    return new Response(body, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(body.byteLength), "Content-Encoding": "identity", "Cache-Control": "no-store, no-transform" } });
  }
  if (!r) return json(req, { v: null });
  return json(req, puck ? { v: r.v, size: r.size, sha: r.sha, sig: r.sig } : { v: r.v, size: r.size, notes: r.notes ?? {} });
}

export const OPTIONS = preflight;
