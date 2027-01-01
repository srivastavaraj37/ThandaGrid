import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandRetry } from "../../family-app/src/lib/commandRetry";
import { connectionNow, puckView, PUCK_GONE_MS, PUCK_HOLD_MS, withFamilyRequest } from "../../family-app/src/lib/liveState";

const saved = vi.hoisted(() => ({ rows: [] as { ts: string }[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/supabaseAdmin", () => ({
  serverInsert: async (_t: string, row: { ts: string }) => void saved.rows.push(row),
  serverSelect: async (q: string) => saved.rows.filter((r) => q.includes(encodeURIComponent(r.ts))),
}));
vi.mock("@/lib/server/answers", () => ({ saveEventOnce: async () => undefined }));
import { POST } from "@/app/api/telemetry/route";

const T = 1_000_000_000;
describe("the connection the family sees", () => {
  it("stays online while a line opens again, and through a short leave", () => {
    for (const quiet of [0, 5_000, PUCK_HOLD_MS - 1]) expect(connectionNow(T, T - 600_000, T + quiet)).toBe("online");
  });
  it("is online at once after a long time away, with the last reading marked as old, not as live", () => {
    expect(connectionNow(T, T + 600_000, T + 601_000)).toBe("online");
    expect(puckView(false, { live: true, receivedAt: T }, "online", T + 601_000, T + 600_000)).toBe("connecting");
  });
  it("still says so when the puck is really gone", () => {
    expect(PUCK_HOLD_MS).toBeLessThanOrEqual(20_000); // switched off: not "Live" for long
    // a puck that is only starting again, or changing its Wi-Fi, is never called offline at once
    expect(connectionNow(T, T - 1, T + PUCK_HOLD_MS)).toBe("connecting");
    expect(connectionNow(T, T - 1, T + PUCK_GONE_MS)).toBe("offline");
    expect(connectionNow(T, T + 600_000, T + 600_000 + PUCK_GONE_MS)).toBe("offline");
    expect(connectionNow(0, T, T + 5_000)).toBe("connecting");
    expect(connectionNow(0, T, T + PUCK_GONE_MS)).toBe("offline");
  });
  it("never says Running and AC off together while a switch is on its way", () => {
    const off = { acOn: false, puckMode: "OFF", setTemp: 25 } as never;
    expect(withFamilyRequest(off, { acOn: true, at: T, confirmed: false }, T + 500).next).toMatchObject({ acOn: true, puckMode: "USER_HOLD" });
    const on = { acOn: true, puckMode: "PEAK", setTemp: 25 } as never;
    expect(withFamilyRequest(on, { acOn: false, at: T, confirmed: false }, T + 500).next).toMatchObject({ acOn: false, puckMode: "OFF" });
  });
  it("sends a waiting tap the moment a way opens", () => {
    const again = vi.fn();
    const r = new CommandRetry();
    void r.wait("a", { type: "AC", on: false }, again);
    r.now();
    expect(again).toHaveBeenCalledTimes(1);
    r.stop();
  });
});

describe("a row the open app saves for the puck", () => {
  const body = JSON.stringify({ ts: 1798545600, roomC: 24, roomRH: 75, acOn: true, setC: 26, fan: 1, mode: "PLAN", irSent: false, slot: 1, deviceId: "t-1" });
  const post = (b: string, headers: Record<string, string>) => POST(new Request("http://localhost/api/telemetry", { method: "POST", body: b, headers }));
  const sign = (b: string, key = "secret") => createHmac("sha256", key).update(b).digest("hex");
  afterEach(() => vi.unstubAllEnvs());
  it("is taken once with the puck's signature, and never without it or changed", async () => {
    vi.stubEnv("TELEMETRY_SECRET", "secret");
    const first = await post(body, { "x-tg-sign": sign(body) });
    expect([first.status, await first.text()]).toEqual([200, '{"ok":true}']);
    await post(body, { "x-tg-sign": sign(body) });
    expect(saved.rows).toHaveLength(1);
    expect((await post(body.replace("24", "19"), { "x-tg-sign": sign(body) })).status).toBe(401);
    expect((await post(body, { "x-tg-sign": sign(body, "other") })).status).toBe(401);
    expect((await post(body, {})).status).toBe(401);
    expect((await post(body, { "x-tg-secret": "secret" })).status).toBe(200);
  });
});
