import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const sent: string[] = [];
vi.mock("./telegram", () => ({ tellTeam: async (t: string) => (sent.push(t), true) }));

const { alertTeam } = await import("./alert");
const { readJson, readText } = await import("./http");

describe("alert when the site breaks", () => {
  beforeEach(() => void (sent.length = 0));
  afterEach(() => vi.unstubAllEnvs());

  it("says nothing outside the live site", async () => {
    expect(await alertTeam("/api/one")).toBe(false);
    expect(sent).toHaveLength(0);
  });
  it("tells once, not for every visitor", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await alertTeam("/api/two", "TypeError")).toBe(true);
    expect(await alertTeam("/api/two", "TypeError")).toBe(false);
    expect(await alertTeam("/api/three", "TypeError")).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toContain("/api/two");
  });
});

describe("messages to the site have a size limit", () => {
  const post = (body: BodyInit, headers = {}) => new Request("https://x.test/api", { method: "POST", body, headers, duplex: "half" } as RequestInit);
  it("reads a normal message, in any language", async () => {
    expect(await readJson(post(JSON.stringify({ a: "कमरा ठंडा" })))).toEqual({ a: "कमरा ठंडा" });
    expect(await readText(post(""), 10)).toBe("");
  });
  it("refuses a long one, also when it hides its length", async () => {
    await expect(readJson(post("x".repeat(10_001)))).rejects.toThrow("too long");
    const stream = new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(1000)) }); // never ends
    expect(await readText(post(stream), 5000)).toBeNull();
  });
});
