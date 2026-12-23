import { describe, expect, it } from "vitest";
import pyRoom from "../__fixtures__/python_room.json";
import pyFeeder from "../__fixtures__/python_feeder.json";
import { CITIES, type CityName, FAN_W, runCity } from "./room";
import { FAN_MED_W, feederStats, type Homes, makeHomes, roll, runFeeder } from "./feeder";
import { EVENT_FROM, EVENT_TO, eventDelta, FEEDERS, PEAK_FROM, PEAK_TO } from "./fleet";

// Published numbers (deck slide 10, description.txt), from plots.py: 9 minute mean, 7 to 11 PM.
const PUBLISHED = { basePeak: 746, tgPeak: 509, cutPct: 31.7 };
const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

describe("room model matches simulation/roomsim.py", () => {
  for (const city of Object.keys(CITIES) as CityName[]) {
    it(`${city}: season kWh, May peak kW and comfort`, () => {
      for (const mode of ["base", "tg"] as const) {
        const ts = runCity(city, mode);
        const py = pyRoom[city][mode];
        expect(rel(ts.kwh, py.kwh)).toBeLessThan(1e-6);
        expect(rel(ts.peakKwMay, py.peak_kw_may)).toBeLessThan(1e-6);
        expect(Math.abs(ts.comfortPct - py.comfort_pct)).toBeLessThan(1e-6);
      }
    });
  }
  it("ThandaGrid saves 30 to 34% season energy in every city", () => {
    for (const city of Object.keys(CITIES) as CityName[]) {
      const cut = 1 - runCity(city, "tg").kwh / runCity(city, "base").kwh;
      expect(cut).toBeGreaterThan(0.29);
      expect(cut).toBeLessThan(0.34);
    }
  });
});

describe("feeder model with the exact Python homes matches feeder.py", () => {
  const h = pyFeeder.homes;
  const homes: Homes = {
    n: h.scale.length,
    scale: Float64Array.from(h.scale),
    baseSp: Float64Array.from(h.baseSp),
    start: Float64Array.from(h.start),
    stop: Float64Array.from(h.stop),
    slot: Float64Array.from(h.slot),
  };
  const series = {
    base: runFeeder("base", homes),
    tg: runFeeder("tg", homes),
    tg_nostagger: runFeeder("tg", homes, { stagger: false }),
  };
  for (const key of ["base", "tg", "tg_nostagger"] as const) {
    it(`${key}: every 9 minute mean within 0.5% of Python`, () => {
      const a = roll(series[key]);
      const b = roll(pyFeeder[key]);
      for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i]), `minute ${i}`).toBeLessThan(0.005 * Math.max(b[i], 50));
    });
  }
  it("reproduces the published 746 kW to 509 kW, 31.7% cut", () => {
    const s = feederStats(series.base, series.tg, series.tg_nostagger);
    expect(Math.round(s.basePeak)).toBe(PUBLISHED.basePeak);
    expect(Math.round(s.tgPeak)).toBe(PUBLISHED.tgPeak);
    expect(s.cutPct.toFixed(1)).toBe(PUBLISHED.cutPct.toFixed(1));
  });
});

describe("in-browser fleet (seeded TS random homes) stays within 2% of the published numbers", () => {
  const homes = makeHomes();
  const s = feederStats(runFeeder("base", homes), runFeeder("tg", homes), runFeeder("tg", homes, { stagger: false }));
  it("baseline peak within 2% of 746 kW", () => expect(rel(s.basePeak, PUBLISHED.basePeak)).toBeLessThan(0.02));
  it("ThandaGrid peak within 2% of 509 kW", () => expect(rel(s.tgPeak, PUBLISHED.tgPeak)).toBeLessThan(0.02));
  it("peak cut within 2% of 31.7%", () => expect(rel(s.cutPct, PUBLISHED.cutPct)).toBeLessThan(0.02));
  it("staggered return: no 11 PM rebound above the no-stagger case", () => {
    expect(s.reboundStagger).toBeLessThan(s.reboundNoStagger);
  });
  it("same seed gives the same result (repeatable)", () => {
    const again = makeHomes();
    expect(Array.from(again.scale.slice(0, 5))).toEqual(Array.from(homes.scale.slice(0, 5)));
  });
});

describe("DISCOM grid help in the fleet simulation (rule: 28 C held 6:30 PM to midnight, fan up)", () => {
  // Feeder 1, request sent at 6:30 PM and on until 12:45 AM (crosses midnight, as the dashboard sends it).
  // Values are kW per minute (9 minute mean) compared with the same evening without a request.
  const delta = eventDelta(FEEDERS[0], EVENT_FROM, EVENT_TO);
  const range = (from: number, to: number) => Array.from(delta.subarray(from, to));
  it("lower load from 6:30 to 7 PM (no 25 C pre cool)", () => expect(Math.min(...range(EVENT_FROM, PEAK_FROM))).toBeLessThan(-20));
  // 7:20 to 11 PM the AC setting is the same as without a request: only the fan goes up (low to medium),
  // so the extra load is at most the fan's own extra power per home, plus 5 kW for the minute-to-minute noise.
  it("fan up: 7:20 to 11 PM changes only by the faster fan", () =>
    expect(Math.max(...range(PEAK_FROM + 20, PEAK_TO).map(Math.abs))).toBeLessThan((FEEDERS[0].homes * (FAN_MED_W - FAN_W)) / 1000 + 5));
  it("lower load from 11 PM to 12:30 AM (28 C held to midnight)", () =>
    expect(Math.min(...range(PEAK_TO, PEAK_TO + 90))).toBeLessThan(-40));
  it("small catch-up after 12:45 AM stays under 15 kW (spread return, no spike)", () =>
    expect(Math.max(...range(EVENT_TO, EVENT_TO + 240))).toBeLessThan(15));
});
