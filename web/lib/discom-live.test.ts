import { expect, it } from "vitest";
import { type AllLive, nextLook } from "./discom-live";

const at = (request: { start: number; yes: number; no: number } | null, homes = 1): AllLive => ({
  f1: { homes, online: homes, past: [], request: request && { end: request.start + 3600, running: true, by: null, endedBy: null, ...request } },
});

it("looks often only while homes can still answer", () => {
  expect(nextLook(null, 1000)).toBe(10_000);
  expect(nextLook(at(null), 1000)).toBe(10_000);
  expect(nextLook(at({ start: 1000, yes: 0, no: 0 }), 1010)).toBe(1500);
  expect(nextLook(at({ start: 1000, yes: 1, no: 0 }, 2), 1010)).toBe(1500);
  expect(nextLook(at({ start: 1000, yes: 0, no: 1 }), 1010)).toBe(10_000);
  expect(nextLook(at({ start: 1000, yes: 0, no: 0 }), 1000 + 3600)).toBe(4000);
});
