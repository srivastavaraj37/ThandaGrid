import { describe, expect, it } from "vitest";
import pyRoom from "../__fixtures__/python_room.json";
import pyFeeder from "../__fixtures__/python_feeder.json";
import { CITIES, type CityName, NIGHTS, nightsFor, runCity } from "./room";
import { feederStats, type Homes, makeHomes, roll, runFeeder } from "./feeder";
import { EVENT_FROM, EVENT_TO, eventDelta, FEEDERS, PEAK_FROM, PEAK_TO, simulateFeeder } from "./fleet";

// Published numbers (website, deck), from simulation/feeder.py: 9 minute mean, 7 to 11 PM.
const PUBLISHED = { basePeak: 665, tgPeak: 599, helpPeak: 514, cutPct: 9.9, helpCutPct: 22.6 };
const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);
const cities = Object.keys(CITIES) as CityName[];

describe("room model matches simulation/roomsim.py", () => {
  for (const city of cities)
    for (const fam of ["24", "18"] as const)
      it(`${city}, a family that sets ${fam} C`, () => {
        for (const mode of ["base", "tg"] as const) {
          const ts = runCity(city, mode, { baseSet: Number(fam) });
          const py = pyRoom[city][fam][mode];
          expect(rel(ts.kwh, py.kwh)).toBeLessThan(1e-6);
          expect(rel(ts.peakKwMay, py.peak_kw_may)).toBeLessThan(1e-6);
          expect(Math.abs(ts.warmHours - py.warm_hours)).toBeLessThan(1e-6);
          expect(Math.abs(ts.coldHours - py.cold_hours)).toBeLessThan(1e-6);
        }
      });
  it("published: 13 to 15% less in a season at 24 C, and about half for a home left at 18 C all night", () => {
    for (const city of cities) {
      const cut = (baseSet: number) => 1 - runCity(city, "tg", { baseSet }).kwh / runCity(city, "base", { baseSet }).kwh;
      expect(cut(24)).toBeGreaterThan(0.13);
      expect(cut(24)).toBeLessThan(0.15);
      expect(cut(18)).toBeGreaterThan(0.5);
      expect(cut(18)).toBeLessThan(0.56);
    }
  });
  it("the price is said: about half the night a little above their usual number, and almost never too cold", () => {
    const tg = runCity("Delhi", "tg", { baseSet: 18 });
    expect(tg.warmHours / NIGHTS).toBeCloseTo(6.5, 0);
    expect(tg.coldHours / NIGHTS).toBeLessThan(0.5);
  });
  it("no learned night goes above 27 C, except for families that already like it that warm", () => {
    for (let own = 16; own <= 30; own++) for (const n of nightsFor(own)) for (const c of n) expect(c).toBeLessThanOrEqual(own <= 25 ? 27 : Math.max(28, own + 1));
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
    night: h.night,
  };
  const series = {
    base: runFeeder("base", homes),
    tg: runFeeder("tg", homes),
    tg_nostagger: runFeeder("tg", homes, { stagger: false }),
    help: runFeeder("help", homes),
  };
  for (const key of ["base", "tg", "tg_nostagger", "help"] as const) {
    it(`${key}: every 9 minute mean within 0.5% of Python`, () => {
      const a = roll(series[key]);
      const b = roll(pyFeeder[key]);
      for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i]), `minute ${i}`).toBeLessThan(0.005 * Math.max(b[i], 100));
    });
  }
  it("reproduces the published 665, 599 and 514 kW: 9.9% lower, 22.6% with help", () => {
    const s = feederStats(series.base, series.tg, series.tg_nostagger);
    const help = feederStats(series.base, series.help, series.help);
    expect([s.basePeak, s.tgPeak, help.tgPeak].map(Math.round)).toEqual([PUBLISHED.basePeak, PUBLISHED.tgPeak, PUBLISHED.helpPeak]);
    expect(s.cutPct.toFixed(1)).toBe(PUBLISHED.cutPct.toFixed(1));
    expect(help.cutPct.toFixed(1)).toBe(PUBLISHED.helpCutPct.toFixed(1));
  });
});

describe("in-browser fleet (seeded TS random homes) stays close to the published numbers", () => {
  const homes = makeHomes();
  const s = feederStats(runFeeder("base", homes), runFeeder("tg", homes), runFeeder("tg", homes, { stagger: false }));
  it("baseline peak within 2% of 665 kW", () => expect(rel(s.basePeak, PUBLISHED.basePeak)).toBeLessThan(0.02));
  it("ThandaGrid peak within 2% of 599 kW", () => expect(rel(s.tgPeak, PUBLISHED.tgPeak)).toBeLessThan(0.02));
  it("peak cut within 1 point of 9.9%", () => expect(Math.abs(s.cutPct - PUBLISHED.cutPct)).toBeLessThan(1));
  it("no second peak after 11 PM", () => expect(s.reboundStagger).toBeLessThan(0.9 * s.tgPeak));
  it("same seed gives the same result (repeatable)", () => {
    const again = makeHomes();
    expect(Array.from(again.scale.slice(0, 5))).toEqual(Array.from(homes.scale.slice(0, 5)));
  });
});

describe("DISCOM grid help in the fleet simulation (3 C above their own, 27 C at most, 6:30 PM to midnight)", () => {
  // Feeder 1, request sent at 6:30 PM and on until 12:45 AM (crosses midnight, as the dashboard sends it).
  // Values are kW per minute (9 minute mean) compared with the same evening without a request.
  const delta = eventDelta(FEEDERS[0], EVENT_FROM, EVENT_TO);
  const range = (from: number, to: number) => Array.from(delta.subarray(from, to));
  it("lowers the load in the peak on average, with only a short small rise at 7 PM", () => {
    const peak = range(PEAK_FROM, PEAK_TO);
    expect(peak.reduce((a, b) => a + b, 0) / peak.length).toBeLessThan(-30);
    // at 7 PM the other homes' ACs pause for their 2 C step; homes that help did that at 6:30
    expect(Math.max(...peak)).toBeLessThan(15);
  });
  it("lower load from 11 PM to 12:30 AM too", () => expect(Math.min(...range(PEAK_TO, PEAK_TO + 90))).toBeLessThan(-40));
  it("the catch-up after 12:45 AM stays far below the evening peak", () => {
    const { tg, stats } = simulateFeeder(FEEDERS[0]);
    const after = tg.map((v, i) => (i >= EVENT_TO ? v + delta[i] : 0));
    expect(Math.max(...after)).toBeLessThan(0.9 * stats.tgPeak);
    expect(Math.max(...range(EVENT_TO, EVENT_TO + 240))).toBeLessThan(45);
  }, 30_000);
});
