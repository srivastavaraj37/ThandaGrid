// "Feeder 2 above 90% loading" to DISCOM phones, asked for by a signed-in dashboard. Requests to families are sent by
// /api/discom/request itself.
import { canAsk } from "@/lib/discom-roles";
import { isFeederId } from "@/lib/dr-request";
import { gate, reply } from "@/lib/server/discom";
import { rateLimited } from "@/lib/server/http";
import { notifyDiscom } from "@/lib/server/notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (rateLimited(req, "notify", 6, 60_000)) return reply({ error: "slow down" }, 429);
  const user = await gate(req, canAsk);
  if (user instanceof Response) return user;
  const body = (await req.json().catch(() => null)) as { type?: string; feeder?: string; loading?: number } | null;
  if (body?.type !== "feeder-alert" || !isFeederId(body.feeder)) return reply({ error: "unknown type" }, 400);
  try {
    return reply({ ok: true, ...(await notifyDiscom(body.feeder, Math.min(200, Math.round(Number(body.loading) || 90)))) });
  } catch {
    return reply({ error: "push failed" }, 502);
  }
}
