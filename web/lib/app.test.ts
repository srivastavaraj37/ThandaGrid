import { describe, expect, it } from "vitest";
import { STRINGS, timeOfMinute, translate } from "./i18n";
import { homeSavings, peakEndMinute, tonightPlan } from "./family-model";
import { unknownNumbers } from "./server/gemini";
import { isFresh } from "./use-device";
import { FEEDERS, forecastFeeder } from "./sim/fleet";
import { runCity } from "./sim/room";

describe("languages", () => {
  const keys = Object.keys(STRINGS.en).sort();
  for (const lang of ["hi", "ta"] as const) {
    it(`${lang} has every English string, none empty, same placeholders`, () => {
      expect(Object.keys(STRINGS[lang]).sort()).toEqual(keys);
      for (const k of keys) {
        const en = STRINGS.en[k as keyof typeof STRINGS.en];
        const tr = STRINGS[lang][k as keyof typeof STRINGS.en];
        expect(tr.trim().length, k).toBeGreaterThan(0);
        expect((tr.match(/\{\w+\}/g) || []).sort(), k).toEqual((en.match(/\{\w+\}/g) || []).sort());
      }
    });
  }
  it("fills placeholders", () => {
    expect(translate("en", "humidity", { v: 62 })).toBe("Humidity 62%");
    expect(timeOfMinute(23 * 60 + 17, "en")).toBe("11:17 PM");
  });
});

describe("family app numbers", () => {
  it("season savings match the room model (Delhi, 22 °C habit)", () => {
    const s = homeSavings(new Date("2026-05-15"));
    expect(Math.round(s.seasonKwhSaved)).toBe(Math.round(runCity("Delhi", "base").kwh - runCity("Delhi", "tg").kwh));
    expect(s.hotHours).toBe(0);
  });
  it("evening plan follows the comfort rules, with the device's spread slot", () => {
    const p = tonightPlan(17);
    expect(p.segments.map((x) => x.setC)).toEqual([25, 28, 27]);
    expect(p.segments[1].to).toBe(peakEndMinute(17));
    expect(peakEndMinute(17)).toBe(23 * 60 + 17);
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
