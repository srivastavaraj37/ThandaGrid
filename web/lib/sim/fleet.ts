// The simulated DISCOM fleet: three feeders of different sizes, all SIMULATED.
// Feeder 1 is the validated 1,000 home Delhi feeder (seed 21) and is where the real ThandaPuck is assigned.
// Loading follows simulation/power_flow.py: AC load + normal house load, power factor 0.95, over transformer kVA.

import { feederStats, type FeederStats, makeHomes, roll, runFeeder } from "./feeder";

export interface FeederDef {
  id: string;
  name: string;
  homes: number;
  seed: number;
  kva: number; // total distribution transformer rating
  transformers: string;
}

export const FEEDERS: FeederDef[] = [
  { id: "f1", name: "Feeder 1", homes: 1000, seed: 21, kva: 1600, transformers: "4 × 400 kVA" },
  { id: "f2", name: "Feeder 2", homes: 640, seed: 22, kva: 800, transformers: "2 × 400 kVA" },
  { id: "f3", name: "Feeder 3", homes: 320, seed: 23, kva: 630, transformers: "1 × 630 kVA" },
];

export const POWER_FACTOR = 0.95;
export const SERIES_LEN = 840; // 5 PM to 7 AM, one value per minute
export const PEAK_FROM = 120; // 7 PM
export const PEAK_TO = 360; // 11 PM
/** DISCOM grid help: homes go 3 C above their own temperature (27 C at most) from 6:30 PM to midnight, each ending within its 45 min spread slot. */
export const EVENT_FROM = 90; // 6:30 PM
export const ASK_UNTIL = 420; // midnight: no new requests after this
export const EVENT_TO = 465; // 12:45 AM, so every home can finish its slot

/** Non-AC load per home (kW) at series index i, as house_load() in power_flow.py. */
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
  /** per home AC energy 7 to 11 PM, kWh */
  basePeakKwh: Float64Array;
  tgPeakKwh: Float64Array;
  /** the mean setting from 7 to 11 PM, without ThandaGrid and with it */
  eveningSet: { own: number; tg: number };
}

export function simulateFeeder(def: FeederDef): FeederResult {
  const homes = makeHomes(def.homes, def.seed);
  const basePeakKwh = new Float64Array(def.homes);
  const tgPeakKwh = new Float64Array(def.homes);
  const baseRaw = runFeeder("base", homes, { collect: { peakKwh: basePeakKwh } });
  const tgRaw = runFeeder("tg", homes, { collect: { peakKwh: tgPeakKwh } });
  const noStagRaw = runFeeder("tg", homes, { stagger: false });
  return {
    def,
    base: roll(baseRaw),
    tg: roll(tgRaw),
    tgNoStagger: roll(noStagRaw),
    stats: feederStats(baseRaw, tgRaw, noStagRaw),
    basePeakKwh,
    tgPeakKwh,
    eveningSet: {
      own: homes.baseSp.reduce((s, x) => s + x, 0) / def.homes,
      tg: homes.night.reduce((s, n) => s + (3 * n[0] + n[1]) / 4, 0) / def.homes,
    },
  };
}

/**
 * Effect of a DISCOM event on a feeder, in kW per minute (9 minute mean).
 * Runs every home with and without the event, and returns the difference.
 * Homes that help go 3 C above their own temperature (27 C at most), never below what the puck would set anyway, and end in turns
 * within 45 minutes. Every home is taken to say yes. Negative values are a lower load.
 */
export function eventDelta(def: FeederDef, startIdx: number, endIdx: number): Float64Array {
  const homes = makeHomes(def.homes, def.seed);
  const without = runFeeder("tg", homes);
  const withEv = runFeeder("help", homes, { event: { from: 17 + startIdx / 60, to: 17 + Math.min(endIdx, ASK_UNTIL) / 60 } });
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
