// A review of the ThandaPuck. The form checks it while the person types; the server checks it again before saving.
export const SEEN = {
  prototype: { ask: "I saw the prototype", tag: "Saw the prototype" },
  app: { ask: "I tried the app", tag: "Tried the app" },
  website: { ask: "Only this website", tag: "Saw the website" },
} as const;
export type Seen = keyof typeof SEEN;

export type Review = { stars: number; name: string; text: string; seen: Seen };
export type ShownReview = Review & { id: string; created_at: string };
export type ReviewProblems = Partial<Record<keyof Review, string>>;

export const REVIEW_LIMITS = { name: 60, text: 600 } as const;

export function checkReview(r: Omit<Review, "seen"> & { seen: string }): ReviewProblems {
  const p: ReviewProblems = {};
  if (!Number.isInteger(r.stars) || r.stars < 1 || r.stars > 5) p.stars = "Choose 1 to 5 stars.";
  if (r.text.trim().length < 10) p.text = "Write a few words, at least 10 letters.";
  if (r.name.trim().length < 2) p.name = "Enter your name.";
  if (!Object.hasOwn(SEEN, r.seen)) p.seen = "Choose one.";
  return p;
}

/** A clean review from anything a browser sends, or null when it is not complete and valid. */
export function readReview(body: unknown): Review | null {
  if (!body || typeof body !== "object") return null;
  const { stars, name, text, seen } = body as Record<string, unknown>;
  if (typeof stars !== "number" || typeof name !== "string" || typeof text !== "string" || typeof seen !== "string") return null;
  if (name.length > REVIEW_LIMITS.name || text.length > REVIEW_LIMITS.text) return null;
  const r = { stars, name: name.replace(/\s+/g, " ").trim(), text: text.replace(/\s+/g, " ").trim(), seen };
  return Object.keys(checkReview(r)).length ? null : (r as Review);
}

/** The average and how many people gave each number of stars, 5 first. Null while there is no review. */
export function summary(reviews: { stars: number }[]) {
  if (!reviews.length) return null;
  const average = reviews.reduce((sum, r) => sum + r.stars, 0) / reviews.length;
  return { count: reviews.length, average, bars: [5, 4, 3, 2, 1].map((s) => ({ stars: s, count: reviews.filter((r) => r.stars === s).length })) };
}
