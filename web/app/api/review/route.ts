// Reviews on the order page. GET: the ones on the website. POST: a new one; a clean one appears at once, the team can hide it later.
import { after } from "next/server";
import { readReview } from "@/lib/review";
import { reply, sameSite } from "@/lib/server/discom";
import { rateLimited, readText } from "@/lib/server/http";
import { isClean, REVIEW_ID, reviewsSince, saveReview, shownReviews, tellAboutReview } from "@/lib/server/reviews";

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
  const raw = await readText(req, 24_000);
  if (raw === null || raw.length > 6000) return reply({ error: "too long" }, 413);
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
  let shown: boolean;
  try {
    if ((await reviewsSince(HOUR, MAX_AN_HOUR)) >= MAX_AN_HOUR) return reply({ error: "slow down" }, 429);
    shown = await isClean(review);
    isNew = await saveReview({ ...saved, status: shown ? "shown" : "new" });
  } catch (err) {
    console.error("review not saved:", (err as Error).message);
    return reply({ error: "not saved" }, 503);
  }
  const site = req.headers.get("origin")!;
  if (isNew) after(() => tellAboutReview(saved, shown, site).catch((err) => console.error("review not sent:", (err as Error).message)));
  return reply({ ok: true, shown });
}
