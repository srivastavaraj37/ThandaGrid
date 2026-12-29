import { describe, expect, it } from "vitest";
import { directAnswer, directPollMs, firstDelivered, puckHeard, puckView } from "../../family-app/src/lib/liveState";

const after = (ms: number, ok: boolean) => new Promise<boolean>((r) => setTimeout(() => r(ok), ms));

describe("a command sent over Wi-Fi and through the cloud", () => {
  it("counts as sent when the first way answers, without waiting for the other", async () => {
    const start = Date.now();
    expect(await firstDelivered([after(10, true), after(1500, true)])).toBe(true);
    expect(Date.now() - start).toBeLessThan(500);
  });
  it("waits for the other way when the quick one fails", async () => {
    expect(await firstDelivered([after(5, false), after(30, true)])).toBe(true);
    expect(await firstDelivered([Promise.reject(new Error("x")), after(5, true)])).toBe(true);
  });
  it("is not sent only when every way failed", async () => {
    expect(await firstDelivered([after(5, false), after(10, false)])).toBe(false);
    expect(await firstDelivered([])).toBe(false);
  });
});

describe("finding the puck again after it was switched off and on", () => {
  it("a puck without a sensor reading is there, not offline", () => {
    expect(directAnswer(503, { error: "no fresh reading" })).toBe("noReading");
    expect(directAnswer(200, { roomC: 24 })).toBe("reading");
  });
  it("another device at that address is not the puck", () => {
    expect(directAnswer(503, null)).toBe("notThere");
    expect(directAnswer(404, { error: "x" })).toBe("notThere");
  });
  it("asks often while the puck is not reached, and seldom when the cloud already reaches it", () => {
    expect(directPollMs(0, false)).toBe(1000);
    expect(directPollMs(50, false)).toBeLessThanOrEqual(3000);
    expect(directPollMs(50, true)).toBe(10_000);
  });
  it("says connected without a temperature, and never shows an old one as live", () => {
    const now = 1_000_000_000;
    expect(puckView(false, { live: false, receivedAt: null } as never, "online", now, now - 60_000)).toBe("waiting");
  });
});

describe("a puck that is no longer reached", () => {
  const heard = 1_000_000_000;
  it("is not called live once it has gone quiet, whatever the cloud still says", () => {
    expect(puckHeard(heard, 0, heard + 4_000)).toBe("heard");
    expect(puckHeard(heard, 0, heard + 12_000)).toBe("waiting");
    expect(puckHeard(heard, 0, heard + 30_000)).toBe("gone");
    expect(puckHeard(heard, 0, heard + 600_000)).toBe("gone");
  });
  it("gets time to answer when the app has just been opened, but a saved \"online\" alone is never enough", () => {
    expect(puckHeard(0, heard, heard + 5_000)).toBe("waiting");
    expect(puckHeard(0, heard, heard + 30_000)).toBe("gone");
    expect(puckHeard(heard - 540_000, heard, heard + 2_000)).toBe("waiting");
  });
  it("never shows a 9 minute old reading as live right after opening the app", () => {
    const old = { live: true, receivedAt: heard - 540_000 } as never;
    expect(puckView(false, old, "online", heard, heard - 2_000)).toBe("connecting");
  });
});
