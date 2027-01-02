// Where is my order? Needs the order number AND the mobile number of the order. Never gives a name or an address.
import { after } from "next/server";
import { alertTeam } from "@/lib/server/alert";
import { mobile } from "@/lib/order";
import { orderCode } from "@/lib/order-status";
import { reply, sameSite } from "@/lib/server/discom";
import { rateLimited, readJson } from "@/lib/server/http";
import { trackOrder } from "@/lib/server/order-notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameSite(req)) return reply({ error: "refused" }, 403);
  if (rateLimited(req, "track", 12, 10 * 60_000)) return reply({ error: "slow down" }, 429);
  const body = await readJson(req).catch(() => null);
  const code = typeof body?.number === "string" ? orderCode(body.number) : null;
  const phone = typeof body?.phone === "string" ? mobile(body.phone) : null;
  if (!code || !phone) return reply({ error: "not complete" }, 400);
  try {
    const order = await trackOrder(code, phone);
    return order ? reply({ order }) : reply({ error: "not found" }, 404);
  } catch (err) {
    console.error("order not tracked:", (err as Error).message);
    after(() => alertTeam("order not found for a customer"));
    return reply({ error: "unavailable" }, 503);
  }
}
