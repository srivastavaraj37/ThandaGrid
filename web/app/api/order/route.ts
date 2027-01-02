// An order from the website: checked, saved in the database, then sent to the team's Telegram by the server.
import { alertTeam } from "@/lib/server/alert";
import { after } from "next/server";
import { readOrder, orderNumber } from "@/lib/order";
import { reply, sameSite } from "@/lib/server/discom";
import { rateLimited, readText } from "@/lib/server/http";
import { ordersSince, saveOrder, sendWaitingOrders } from "@/lib/server/order-notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOUR = 60 * 60_000;
/** All visitors together. Stops a script from filling the database and the team's Telegram. */
const MAX_AN_HOUR = 40;

export async function POST(req: Request) {
  if (!sameSite(req)) return reply({ error: "refused" }, 403);
  if (rateLimited(req, "order", 6, 10 * 60_000)) return reply({ error: "slow down" }, 429);
  const raw = await readText(req, 16_000);
  if (raw === null || raw.length > 4000) return reply({ error: "too long" }, 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply({ error: "invalid JSON" }, 400);
  }
  const order = readOrder(body);
  const id = body?.id;
  if (!order || typeof id !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return reply({ error: "not a complete order" }, 400);
  try {
    if ((await ordersSince(HOUR, MAX_AN_HOUR)) >= MAX_AN_HOUR) return reply({ error: "slow down" }, 429);
    await saveOrder({ ...order, id });
  } catch (err) {
    console.error("order not saved:", (err as Error).message);
    after(() => alertTeam("order not saved"));
    return reply({ error: "not saved" }, 503);
  }
  const site = req.headers.get("origin")!;
  after(() => sendWaitingOrders(site).catch((err) => console.error("order not sent:", (err as Error).message)));
  return reply({ ok: true, number: orderNumber(id) });
}
