import { afterEach, describe, expect, it, vi } from "vitest";
import { orderCode, timesFor } from "./order-status";
import { problemNumber, readTrouble } from "./problem";

vi.mock("server-only", () => ({}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const env = () => {
  vi.stubEnv("GEMINI_API_KEY", "test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");
};
const model = (text: string) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text }] } }] })));

describe("order tracking", () => {
  it("reads an order number the way people type it, and nothing else", () => {
    for (const t of ["TG-0C88A9", "tg 0c88a9", " 0C88A9 ", "TG0c88a9"]) expect(orderCode(t)).toBe("0c88a9");
    for (const t of ["", "TG-0C88A", "TG-0C88A99", "0c88a9&phone=eq.1", "zzzzzz", "HP-0C88A9"]) expect(orderCode(t)).toBeNull();
  });
  it("keeps the time of each step, and forgets the later ones when a step is taken back", () => {
    const a = timesFor({}, "confirmed", "1");
    const b = timesFor(a, "sent", "2");
    expect(b).toEqual({ confirmed: "1", sent: "2" });
    expect(timesFor(b, "sent", "9")).toEqual(b);
    expect(timesFor(b, "confirmed", "9")).toEqual({ confirmed: "1" });
    expect(timesFor(b, "cancelled", "3")).toEqual({ ...b, cancelled: "3" });
  });
  it("needs the mobile number and gives no name and no city", async () => {
    env();
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      seen.push(url);
      return Response.json([{ id: "0c88a976-7457-4a41-9e91-908cd90c4849", name: "Asha Rao", city: "Pune", pucks: 1, created_at: "t", status: "packed", status_times: { packed: "u" } }]);
    });
    const { trackOrder } = await import("./server/order-notify");
    const got = await trackOrder("0c88a9", "9021473861");
    expect(seen[0]).toContain("phone=eq.9021473861");
    expect(got).toEqual({ number: "TG-0C88A9", pucks: 1, status: "packed", times: { received: "t", packed: "u" } });
  });
});

describe("problems", () => {
  it("cleans a message and refuses an incomplete one", () => {
    expect(readTrouble({ phone: "+91 90214 73861", order: "tg0c88a9", text: "It does not\nswitch on." })).toEqual({ phone: "9021473861", order: "TG-0C88A9", text: "It does not switch on." });
    for (const bad of [null, {}, { phone: "1", order: "", text: "long enough text" }, { phone: "9021473861", order: "x", text: "long enough text" }, { phone: "9021473861", order: "", text: "no" }]) expect(readTrouble(bad)).toBeNull();
    expect(problemNumber("0c88a976-7457-4a41-9e91-908cd90c4849")).toBe("HP-0C88A9");
  });
});

describe("Saathi on the order page", () => {
  it("never sends a mobile number to the model", async () => {
    env();
    model(JSON.stringify({ answer: "Type it below.", form: "track" }));
    const { shopAnswer } = await import("./server/shop-help");
    await shopAnswer([{ from: "you", text: "my number is +91 90214 73861" }, { from: "saathi", text: "ok" }, { from: "you", text: "9021473861 where is it" }]);
    const sent = JSON.stringify(vi.mocked(fetch).mock.calls);
    expect(sent).not.toContain("73861");
  });
  it("does not show a number that is not in our facts", async () => {
    env();
    const { shopAnswer } = await import("./server/shop-help");
    const you = [{ from: "you" as const, text: "price?" }];
    model(JSON.stringify({ answer: "It costs Rs 1,299.", form: "none" }));
    expect((await shopAnswer(you)).answer).toContain("1,299");
    model(JSON.stringify({ answer: "It costs Rs 999.", form: "none" }));
    expect(await shopAnswer(you)).toMatchObject({ form: "contact", answer: expect.not.stringContaining("999") });
    model("not json");
    expect((await shopAnswer(you)).form).toBe("contact");
  });
});

describe("reviews that appear at once", () => {
  const r = { stars: 1, name: "Asha", text: "Did not work for me.", seen: "app" as const };
  it("waits for the team when it has private details, when the check says so, or when nobody can check", async () => {
    env();
    const { isClean } = await import("./server/reviews");
    model("OK");
    expect(await isClean(r)).toBe(true);
    for (const text of ["see https://a.b", "mail me a@b.com", "call 90214 73861 now", "buy at cheap.shop"]) expect(await isClean({ ...r, text })).toBe(false);
    model("HOLD");
    expect(await isClean(r)).toBe(false);
    vi.stubGlobal("fetch", async () => new Response("", { status: 403 }));
    expect(await isClean(r)).toBe(false);
  });
});
