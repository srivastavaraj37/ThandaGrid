// Reviews on the order page. GET: the ones the team allowed. POST: a new one, saved and sent to the team first.
import { after } from "next/server";
import { readReview } from "@/lib/review";
import { reply, sameSite } from "@/lib/server/discom";
import { rateLimited } from "@/lib/server/http";
import { REVIEW_ID, reviewsSince, saveReview, shownReviews, tellAboutReview } from "@/lib/server/reviews";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOUR = 60 * 60_000;
/** All visitors together. Stops a script from filling the database and the team's Telegram. */
const MAX_AN_HOUR = 40;

export async function GET() {
  try {
    return reply({ reviews: await shownReviews() });
  } catch (err) {
    console.error("reviews not read:", (err as Error).message);
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(req: Request) {
  if (!sameSite(req)) return reply({ error: "refused" }, 403);
  if (rateLimited(req, "review", 5, 10 * 60_000)) return reply({ error: "slow down" }, 429);
  const raw = await req.text();
  if (raw.length > 6000) return reply({ error: "too long" }, 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply({ error: "invalid JSON" }, 400);
  }
  const review = readReview(body);
  const id = body?.id;
  if (!review || typeof id !== "string" || !REVIEW_ID.test(id)) return reply({ error: "not a complete review" }, 400);
  const saved = { ...review, id };
  let isNew: boolean;
  try {
    if ((await reviewsSince(HOUR, MAX_AN_HOUR)) >= MAX_AN_HOUR) return reply({ error: "slow down" }, 429);
    isNew = await saveReview(saved);
  } catch (err) {
    console.error("review not saved:", (err as Error).message);
    return reply({ error: "not saved" }, 503);
  }
  const site = req.headers.get("origin")!;
  if (isNew) after(() => tellAboutReview(saved, site).catch((err) => console.error("review not sent:", (err as Error).message)));
  return reply({ ok: true });
}
