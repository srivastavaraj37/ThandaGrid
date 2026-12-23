// The simulated DISCOM fleet: three feeders of different sizes, all SIMULATED.
// Feeder 1 is the validated 1,000 home Delhi feeder (seed 21) and is where the real ThandaPuck is assigned.
// Loading follows simulation/dss_feeder.py: AC load + normal house load, power factor 0.95, over transformer kVA.

import { feederStats, type FeederStats, makeHomes, roll, runFeeder } from "./feeder";

export interface FeederDef {
  id: string;
  name: string;
  homes: number;
  seed: number;
  kva: number; // total distribution transformer rating
  transformers: string;
  idOffset: number; // device ID range for the comfort-rule controllers
  hasLiveDevice: boolean;
}

export const FEEDERS: FeederDef[] = [
  { id: "f1", name: "Feeder 1", homes: 1000, seed: 21, kva: 1600, transformers: "4 × 400 kVA", idOffset: 0, hasLiveDevice: true },
  { id: "f2", name: "Feeder 2", homes: 640, seed: 22, kva: 800, transformers: "2 × 400 kVA", idOffset: 10000, hasLiveDevice: false },
  { id: "f3", name: "Feeder 3", homes: 320, seed: 23, kva: 630, transformers: "1 × 630 kVA", idOffset: 20000, hasLiveDevice: false },
];

export const POWER_FACTOR = 0.95;
export const SERIES_LEN = 840; // 5 PM to 7 AM, one value per minute
export const PEAK_FROM = 120; // 7 PM
export const PEAK_TO = 360; // 11 PM
/** DISCOM grid help: homes hold 28 C from 6:30 PM to midnight, each ending within its 45 min spread slot. */
export const EVENT_FROM = 90; // 6:30 PM
export const ASK_UNTIL = 420; // midnight: no new requests after this
export const EVENT_TO = 465; // 12:45 AM, so every home can finish its slot

/** Non-AC load per home (kW) at series index i, as house_load() in dss_feeder.py. */
export function houseLoadKw(i: number): number {
  const t = 17 + i / 60;
  return 0.2 + 0.25 * Math.exp(-(((t - 21) / 1.8) ** 2)) + (t < 18.5 ? 0.05 : 0);
}

/** Feeder loading in % of transformer kVA for a given AC load (kW) at series index i. */
export function loadingPct(def: FeederDef, acKw: number, i: number): number {
  return ((acKw + def.homes * houseLoadKw(i)) / POWER_FACTOR / def.kva) * 100;
}

export interface FeederResult {
  def: FeederDef;
  /** 9 minute mean AC load, kW, 5 PM to 7 AM */
  base: Float64Array;
  tg: Float64Array;
  tgNoStagger: Float64Array;
  stats: FeederStats;
  /** per home AC + fan energy 7 to 11 PM, kWh */
  basePeakKwh: Float64Array;
  tgPeakKwh: Float64Array;
  /** homes where the comfort guard ran in the peak (comfort-rule controller run) */
  comfortGuardHomes: number;
}

export function simulateFeeder(def: FeederDef): FeederResult {
  const homes = makeHomes(def.homes, def.seed);
  const basePeakKwh = new Float64Array(def.homes);
  const tgPeakKwh = new Float64Array(def.homes);
  const guard = new Uint8Array(def.homes);
  const baseRaw = runFeeder("base", homes, { collect: { peakKwh: basePeakKwh } });
  const tgRaw = runFeeder("tg", homes, { collect: { peakKwh: tgPeakKwh } });
  const noStagRaw = runFeeder("tg", homes, { stagger: false });
  runFeeder("tgLogic", homes, { idOffset: def.idOffset, collect: { guardHomes: guard } });
  return {
    def,
    base: roll(baseRaw),
    tg: roll(tgRaw),
    tgNoStagger: roll(noStagRaw),
    stats: feederStats(baseRaw, tgRaw, noStagRaw),
    basePeakKwh,
    tgPeakKwh,
    comfortGuardHomes: guard.reduce((s, x) => s + x, 0),
  };
}

/**
 * Effect of a DISCOM event on a feeder, in kW per minute (9 minute mean).
 * Runs every home with the real comfort rules, with and without the event, and returns the difference.
 * Under the rules homes hold the 28 C peak setting from 6:30 PM to midnight (instead of pre cooling at 25 C
 * before 7 PM and returning to 27 C after 11 PM); only the fan goes up (to medium). Negative values are a lower load.
 * Inside 7 to 11 PM the setting is the same as without a request, so the difference there is about zero.
 */
export function eventDelta(def: FeederDef, startIdx: number, endIdx: number): Float64Array {
  const homes = makeHomes(def.homes, def.seed);
  const toMinute = (i: number) => (17 * 60 + i) % 1440;
  const without = runFeeder("tgLogic", homes, { idOffset: def.idOffset });
  const withEv = runFeeder("tgLogic", homes, {
    idOffset: def.idOffset,
    event: { start: toMinute(startIdx), end: toMinute(endIdx) },
  });
  const d = new Float64Array(SERIES_LEN);
  for (let i = 0; i < SERIES_LEN; i++) d[i] = withEv[i] - without[i];
  return roll(d);
}

export interface FeederForecast {
  feederId: string;
  basePeak: number; // kW, 9 minute mean, 7 to 11 PM
  tgPeak: number;
  maxLoadBase: number; // % of transformer kVA, 7 PM to midnight
  maxLoadTg: number;
}

/** Tomorrow's evening on a feeder, from a weather forecast (outdoor max and min, C). Labelled as forecast. */
export function forecastFeeder(def: FeederDef, tmax: number, tmin: number): FeederForecast {
  const homes = makeHomes(def.homes, def.seed);
  const base = roll(runFeeder("base", homes, { weather: { tmax, tmin } }));
  const tg = roll(runFeeder("tg", homes, { weather: { tmax, tmin } }));
  let bp = 0, tp = 0, lb = 0, lt = 0;
  for (let i = PEAK_FROM; i < PEAK_TO; i++) {
    bp = Math.max(bp, base[i]);
    tp = Math.max(tp, tg[i]);
  }
  for (let i = PEAK_FROM; i < PEAK_TO + 60; i++) {
    lb = Math.max(lb, loadingPct(def, base[i], i));
    lt = Math.max(lt, loadingPct(def, tg[i], i));
  }
  return { feederId: def.id, basePeak: bp, tgPeak: tp, maxLoadBase: lb, maxLoadTg: lt };
}
