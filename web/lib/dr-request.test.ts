import { describe, expect, it } from "vitest";
import { currentDr, requestWindow } from "./dr-request";

const NOW = 1_800_000_000;

describe("DISCOM grid help request over HTTPS", () => {
  const ist = (hhmm: string) => Date.parse(`2026-05-27T${hhmm}:00+05:30`) / 1000;
  it("runs from now to 12:45 AM and holds from 6:30 PM to midnight", () => {
    const end = Date.parse("2026-05-28T00:45:00+05:30") / 1000;
    const midnight = end - 45 * 60;
    expect(requestWindow(ist("16:00"))).toEqual({ start: ist("16:00"), end, hold: { from: ist("18:30"), to: midnight, midnight: true } });
    expect(requestWindow(ist("20:10")).hold).toEqual({ from: ist("20:10"), to: midnight, midnight: true });
  });
  it("is never longer than the 12 hours the puck accepts", () => {
    expect(requestWindow(ist("09:00"))).toEqual({ start: ist("09:00"), end: ist("21:00"), hold: { from: ist("18:30"), to: ist("21:00"), midnight: false } });
  });
  it("says so when no AC would change", () => {
    expect(requestWindow(ist("01:00")).hold).toBeNull();
    expect(requestWindow(ist("06:00")).hold).toBeNull();
  });
  it("reports a request that has ended as not active", () => {
    const stored = JSON.stringify({ active: true, start: NOW, end: NOW + 60, reason: "r" });
    expect(currentDr(stored, NOW + 30)?.active).toBe(true);
    expect(currentDr(stored, NOW + 61)?.active).toBe(false);
    expect(currentDr("not json", NOW)).toBeNull();
  });
});
