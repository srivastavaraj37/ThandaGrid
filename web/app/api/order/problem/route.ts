// A customer's problem: saved first, then sent to the team's Telegram.
import { alertTeam } from "@/lib/server/alert";
import { after } from "next/server";
import { problemNumber, readTrouble } from "@/lib/problem";
import { db, reply, sameSite } from "@/lib/server/discom";
import { rateLimited, readJson } from "@/lib/server/http";
import { ORDER_ID } from "@/lib/server/order-notify";
import { tellTeam } from "@/lib/server/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** All visitors together in one hour. Stops a script from filling the database and the team's Telegram. */
const MAX_AN_HOUR = 40;

export async function POST(req: Request) {
  if (!sameSite(req)) return reply({ error: "refused" }, 403);
  if (rateLimited(req, "problem", 5, 10 * 60_000)) return reply({ error: "slow down" }, 429);
  const body = await readJson(req).catch(() => null);
  const t = readTrouble(body);
  const id = body?.id;
  if (!t || typeof id !== "string" || !ORDER_ID.test(id)) return reply({ error: "not complete" }, 400);
  const number = problemNumber(id);
  try {
    const since = encodeURIComponent(new Date(Date.now() - 3_600_000).toISOString());
    if ((await db(`order_problems?select=id&created_at=gt.${since}&limit=${MAX_AN_HOUR}`)).length >= MAX_AN_HOUR) return reply({ error: "slow down" }, 429);
    await db("order_problems", "POST", { id, phone: t.phone, order_number: t.order, text: t.text });
  } catch (err) {
    if ((err as Error).message === "discom/db-409") return reply({ ok: true, number }); // a second tap
    console.error("problem not saved:", (err as Error).message);
    after(() => alertTeam("customer problem not saved"));
    return reply({ error: "not saved" }, 503);
  }
  after(() =>
    tellTeam([`A customer has a problem ${number}`, "", t.text, "", `Order: ${t.order || "Not given"}`, `Phone: +91${t.phone}`].join("\n")).catch(() => console.error("problem not sent to Telegram")),
  );
  return reply({ ok: true, number });
}
