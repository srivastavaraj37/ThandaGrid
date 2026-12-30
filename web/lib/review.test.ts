import { describe, expect, it, vi } from "vitest";
import { checkReview, readReview, summary } from "./review";

vi.mock("server-only", () => ({}));

const good = { stars: 4, name: " Asha  Rao ", text: "Very easy to use,\nmy mother liked it.", seen: "app" };

describe("reviews", () => {
  it("the server cleans a good review and refuses a bad one", () => {
    expect(readReview({ ...good, status: "shown" })).toEqual({ stars: 4, name: "Asha Rao", text: "Very easy to use, my mother liked it.", seen: "app" });
    for (const bad of [null, "x", {}, { ...good, stars: 0 }, { ...good, stars: 4.5 }, { ...good, stars: 6 }, { ...good, stars: "5" }, { ...good, name: "" }, { ...good, text: "ok" }, { ...good, text: "a".repeat(601) }, { ...good, seen: "toString" }])
      expect(readReview(bad)).toBeNull();
  });
  it("names every field that is missing", () => {
    expect(Object.keys(checkReview({ stars: 0, name: "", text: "", seen: "" })).sort()).toEqual(["name", "seen", "stars", "text"]);
  });
  it("never shows an average without reviews", () => {
    expect(summary([])).toBeNull();
    expect(summary([{ stars: 5 }, { stars: 2 }])).toMatchObject({ count: 2, average: 3.5 });
    expect(summary([{ stars: 5 }, { stars: 2 }])!.bars.map((b) => b.count)).toEqual([1, 0, 0, 1, 0]);
  });
  it("only the key from the team's message opens a review, and it opens nothing else", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");
    const { linkKey, linkFits } = await import("./server/team-page");
    const id = "a1b2c3d4-0000-4000-8000-000000000000";
    expect(linkFits("review", id, linkKey("review", id))).toBe(true);
    for (const wrong of ["", "x", linkKey("order", id), linkKey("review", "b1b2c3d4-0000-4000-8000-000000000000")]) expect(linkFits("review", id, wrong)).toBe(false);
    vi.unstubAllEnvs();
  });
});
