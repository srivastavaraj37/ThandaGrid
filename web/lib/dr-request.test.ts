import { describe, expect, it } from "vitest";
import { currentDr, parseDrPost } from "./dr-request";

const NOW = 1_800_000_000;

describe("DISCOM grid help request over HTTPS", () => {
  it("accepts the request the DISCOM page sends", () => {
    expect(parseDrPost({ feeder: "f1", active: true, start: NOW, end: NOW + 6 * 3600, reason: "Feeder 1: help" }, NOW)).toEqual({
      feeder: "f1",
      dr: { active: true, start: NOW, end: NOW + 6 * 3600, reason: "Feeder 1: help" },
    });
  });
  it("accepts the end of a request", () => {
    expect(parseDrPost({ feeder: "f1", active: false, start: NOW, end: NOW, reason: "ended by DISCOM" }, NOW)?.dr.active).toBe(false);
  });
  it("refuses a bad feeder, an old or far future start, a backwards or too long request", () => {
    const ok = { feeder: "f1", active: true, start: NOW, end: NOW + 3600, reason: "" };
    expect(parseDrPost({ ...ok, feeder: "../x" }, NOW)).toBeNull();
    expect(parseDrPost({ ...ok, active: "yes" }, NOW)).toBeNull();
    expect(parseDrPost({ ...ok, start: NOW - 3600, end: NOW }, NOW)).toBeNull();
    expect(parseDrPost({ ...ok, end: NOW - 1 }, NOW)).toBeNull();
    expect(parseDrPost({ ...ok, end: NOW + 13 * 3600 }, NOW)).toBeNull();
    expect(parseDrPost(null, NOW)).toBeNull();
  });
  it("reports a request that has ended as not active", () => {
    const stored = JSON.stringify({ active: true, start: NOW, end: NOW + 60, reason: "r" });
    expect(currentDr(stored, NOW + 30)?.active).toBe(true);
    expect(currentDr(stored, NOW + 61)?.active).toBe(false);
    expect(currentDr("not json", NOW)).toBeNull();
  });
});
