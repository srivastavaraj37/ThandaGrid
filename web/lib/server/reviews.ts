// Reviews: saved first, sent to the team's Telegram, and shown on the website only after the team allows it.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { type Review, SEEN, type ShownReview } from "../review";
import { db } from "./discom";
import { tellTeam } from "./telegram";

export type ReviewRow = ShownReview & { status: "new" | "shown" | "hidden" };
export const REVIEW_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const shownReviews = () => db<ShownReview>("reviews?select=id,created_at,stars,name,text,seen&status=eq.shown&order=created_at.desc&limit=500");

export const reviewsSince = async (ms: number, max: number) =>
  (await db<{ id: string }>(`reviews?select=id&created_at=gt.${encodeURIComponent(new Date(Date.now() - ms).toISOString())}&limit=${max}`)).length;

/** false when this review was saved before (a second tap, or the first answer got lost). */
export async function saveReview(review: Review & { id: string }): Promise<boolean> {
  try {
    await db("reviews", "POST", review);
    return true;
  } catch (err) {
    if ((err as Error).message === "discom/db-409") return false;
    throw err;
  }
}

/** The secret part of the link in the team's message. */
export function reviewKey(id: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("reviews/not-configured");
  return createHmac("sha256", secret).update(`review:${id}`).digest("hex").slice(0, 40);
}
export function keyFits(id: string, key: string): boolean {
  const right = Buffer.from(reviewKey(id));
  const given = Buffer.from(key);
  return right.length === given.length && timingSafeEqual(right, given);
}

export const tellAboutReview = (r: Review & { id: string }, site: string) =>
  tellTeam([`New review: ${r.stars} of 5 stars`, "", r.text, "", `${r.name} (${SEEN[r.seen].tag})`, "", "Show it on the website or keep it hidden:", `${site}/api/review/check?id=${r.id}&key=${reviewKey(r.id)}`].join("\n"));

export const reviewById = async (id: string) => (await db<ReviewRow>(`reviews?select=*&id=eq.${id}`))[0];
export const setReview = (id: string, status: "shown" | "hidden") => db(`reviews?id=eq.${id}`, "PATCH", { status });
