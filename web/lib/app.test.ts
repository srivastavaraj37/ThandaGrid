import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { topics as appTopics } from "../../ThandaGrid_main/mobile/src/lib/thandaContract";
import { topics } from "./contract";
import { unknownNumbers } from "./server/gemini";
import { isFresh } from "./use-device";
import { FEEDERS, forecastFeeder } from "./sim/fleet";
import { runCity } from "./sim/room";

describe("family app (ThandaGrid_main/mobile) shares the tested logic", () => {
  const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8").replace(/\r/g, "");
  // the copies start with one or two comment lines saying where they come from
  const body = (src: string) =>
    src
      .split("\n")
      .filter((l) => !l.startsWith("// Copied from") && !l.startsWith("// Keep it identical"))
      .join("\n");
  it("comfort rules are an exact copy of lib/tg-logic.ts", () => {
    expect(body(read("../../ThandaGrid_main/mobile/src/lib/tg-logic.ts"))).toBe(read("tg-logic.ts"));
  });
  it("room model is an exact copy of lib/sim/room.ts", () => {
    expect(body(read("../../ThandaGrid_main/mobile/src/lib/sim/room.ts"))).toBe(read("sim/room.ts"));
  });
  it("uses the same MQTT topics as the website and firmware", () => {
    for (const k of ["telemetry", "event", "status", "cmd"] as const) {
      expect(appTopics[k]("tgpuck-01")).toBe(topics[k]("tgpuck-01"));
    }
    expect(appTopics.dr("f1")).toBe(topics.dr("f1"));
  });
});

describe("honesty guards", () => {
  it("flags numbers in AI text that are not in the facts", () => {
    expect(unknownNumbers("The peak fell from 746 kW to 509 kW.", '{"a":746,"b":509}')).toEqual([]);
    expect(unknownNumbers("About 1,200 homes saved 40%.", '{"homes":1000}')).toEqual(["1200", "40"]);
  });
  it("telemetry goes stale after 3 intervals, so the app shows offline", () => {
    const t = { ts: 0, roomC: 28, roomRH: 60, acOn: true, setC: 28, fan: 1, mode: "PEAK" as const, irSent: false, slot: 3, fw: "0.3.0", sensor: "DHT11" };
    expect(isFresh(t, 1_000_000, 1_000_000 + 60_000)).toBe(true);
    expect(isFresh(t, 1_000_000, 1_000_000 + 4 * 60_000)).toBe(false);
    expect(isFresh({ ...t, demo: true }, 1_000_000, 1_000_000 + 25_000)).toBe(false);
  });
});

describe("lab and forecast", () => {
  it("validation run: 28 °C with fan uses less than 24 °C without", () => {
    const a = runCity("Delhi", "base", { fixed: { set: 24, fan: false } });
    const b = runCity("Delhi", "base", { fixed: { set: 28, fan: true } });
    const saving = 1 - b.kwh / a.kwh;
    expect(saving).toBeGreaterThan(0.15);
    expect(saving).toBeLessThan(0.44);
  });
  it("a hotter forecast day gives a higher evening peak", () => {
    const cool = forecastFeeder(FEEDERS[2], 33, 24);
    const hot = forecastFeeder(FEEDERS[2], 44, 30);
    expect(hot.basePeak).toBeGreaterThan(cool.basePeak);
    expect(hot.tgPeak).toBeLessThan(hot.basePeak);
  });
});
