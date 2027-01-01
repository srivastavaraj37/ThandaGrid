// Family app: what this family's own AC did, hour by hour, for the Savings page. Signed-in families only, and only for a puck
// saved in their own account. The app works the saving out itself (family-app/src/lib/ownSavings.ts).

import { accountConfigured, accountFromRequest, loadAccount } from "@/lib/server/account";
import { roomHours } from "@/lib/server/homes";
import { json, preflight, rateLimited } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!accountConfigured()) return json(req, { error: "savings/not-configured" }, 503);
  if (rateLimited(req, "savings", 60, 10 * 60_000)) return json(req, { error: "savings/too-many-requests" }, 429);
  const uid = await accountFromRequest(req);
  if (!uid) return json(req, { error: "savings/not-signed-in" }, 401);
  const q = new URL(req.url).searchParams;
  const deviceId = q.get("deviceId") ?? "";
  const room = q.get("room") ?? "0";
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(deviceId)) return json(req, { error: "deviceId missing" }, 400);
  if (!/^[0-7]$/.test(room)) return json(req, { error: "room must be 0 to 7" }, 400);
  try {
    const account = (await loadAccount(uid)) as { devices?: { id?: string; puckId?: string }[] } | null;
    const mine = account?.devices?.some((d) => [d.id, d.puckId].some((x) => x?.toLowerCase() === deviceId.toLowerCase()));
    if (!mine) return json(req, { error: "savings/not-your-puck" }, 403);
    const rows = await roomHours(deviceId, Number(room), new Date(Date.now() - 280 * 86400_000));
    return json(req, { hours: rows.map((r) => [Date.parse(r.hour), r.minutes, r.on_i, r.on_f, r.save_i, r.save_f]) });
  } catch {
    return json(req, { error: "savings/unavailable" }, 502);
  }
}

export const OPTIONS = preflight;
