import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { GET } from "@/app/api/firmware/route";

const bin = Buffer.alloc(150_000, 7);
const release = { device: "tgpuck-01", v: "1.8.1", size: bin.length, sha: createHash("sha256").update(bin).digest("hex"), sig: "A".repeat(96), notes: { en: "Faster" } };
const ask = (q: string, secret?: string) => GET(new Request(`https://x/api/firmware?${q}`, { headers: secret ? { "x-tg-secret": secret } : {} }));

describe("software update of the puck", () => {
  beforeEach(() => {
    process.env.TELEMETRY_SECRET = "right";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (u.endsWith("latest.json") ? Response.json([release]) : u.endsWith("tgpuck-01-1.8.1.bin") ? new Response(bin) : new Response("", { status: 404 }))));
  });
  it("the app sees what is new, never the signature", async () => expect(await (await ask("device=TGPUCK-01")).json()).toEqual({ v: "1.8.1", size: 150_000, notes: { en: "Faster" } }));
  it("another puck is offered nothing", async () => expect(await (await ask("device=tgpuck-02", "right")).json()).toEqual({ v: null }));
  it("the file goes to a puck with its secret only", async () => {
    expect((await ask("device=tgpuck-01&file=1.8.1")).status).toBe(401);
    expect((await ask("device=tgpuck-01&file=1.8.1", "wrong")).status).toBe(401);
    const r = await ask("device=tgpuck-01&file=1.8.1", "right");
    expect(Buffer.from(await r.arrayBuffer()).equals(bin)).toBe(true);
  });
  it("goes on where it stopped", async () => {
    const r = await ask("device=tgpuck-01&file=1.8.1&from=149000", "right");
    expect((await r.arrayBuffer()).byteLength).toBe(1000);
    expect((await ask("device=tgpuck-01&file=1.8.1&from=150000", "right")).status).toBe(404);
    expect((await ask("device=tgpuck-01&file=1.8.0", "right")).status).toBe(404);
  });
});
