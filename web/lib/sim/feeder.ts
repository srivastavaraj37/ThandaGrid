// TypeScript port of simulation/feeder.py: 1,000 AC homes on one Delhi feeder, a hot May evening.
// Same physics as room.ts, run for all homes together. Everything here is SIMULATED data.
//
// Modes:
//  "base"     each family at its own setting all night (survey of 975 Indian AC homes) -> feeder.py "base"
//  "tg"       ThandaGrid around that same temperature, exactly as feeder.py "tg"       -> validated against Python
//  "help"     as "tg", and every family says yes to grid help 6:30 PM to midnight      -> feeder.py "help"
//  "tgLogic"  every home runs the real comfort rules (tg-logic.ts, the firmware port) with its own temperature
//             already learned; the model's room temperature goes in as the sensor reading. Extra, not in feeder.py.
// Ceiling fans are not counted: families use them as before, in every mode.

import { Controller, DEFAULT_CONFIG, helpSetFor, Mode, peakSetFor, raised } from "../tg-logic";
import * as R from "./room";
import { choice, mulberry32, uniform } from "./rng";

export interface Homes {
  n: number;
  scale: Float64Array; // room heat gain spread
  baseSp: Float64Array; // what families actually set
  start: Float64Array; // AC switch on time (h)
  stop: Float64Array; // morning switch off (h)
  slot: Float64Array; // spread for the 11 PM step (h), used by "tg"
}

export const DEFAULT_SEED = 21;
export const DEFAULT_HOMES = 1000;

/** Homes per hundred at each setting, 16 to 30 C, read from the chart in the AEEE survey (2018). */
export const SURVEY = [1, 1, 6, 1, 7, 4, 16, 10, 20, 12, 10, 8, 2, 1, 1];
const SURVEY_100 = SURVEY.flatMap((share, i) => new Array<number>(share).fill(16 + i));

/** Random homes with the same distributions as feeder.py (seeded, so repeatable). */
export function makeHomes(n = DEFAULT_HOMES, seed = DEFAULT_SEED): Homes {
  const rng = mulberry32(seed);
  return {
    n,
    scale: uniform(rng, 0.75, 1.35, n),
    baseSp: choice(rng, SURVEY_100, n),
    start: uniform(rng, 18.0, 22.0, n),
    stop: uniform(rng, 5.5, 7.5, n),
    slot: uniform(rng, 0, 45, n).map((x) => x / 60),
  };
}

export type FeederMode = "base" | "tg" | "help" | "tgLogic";

export interface FeederOptions {
  stagger?: boolean; // spread the 11 PM step (default true)
  city?: R.CityName; // default Delhi
  month?: number; // 0 = April ... default 1 = May
  weather?: { tmax: number; tmin: number }; // use this day's outdoor max and min (C) instead of the city month
  /** DISCOM request signal (minute of day, end exclusive; may cross midnight), only used by "tgLogic" */
  event?: { start: number; end: number };
  roomRH?: number; // sensor humidity for "tgLogic" (default 45, a dry Delhi May evening)
  idOffset?: number; // device IDs are idOffset + 1 ... idOffset + n (tgLogic spread slots)
  /** Optional outputs, filled in place */
  collect?: {
    peakKwh?: Float64Array; // per home, AC energy 7 to 11 PM (kWh)
    guardHomes?: Uint8Array; // per home, 1 if comfort guard ran at any time 7 to 11 PM (tgLogic only)
  };
}

/** The learned temperature stays between the rules' limits. */
const ownTemp = (baseSp: number) => Math.min(DEFAULT_CONFIG.wishMax, Math.max(DEFAULT_CONFIG.wishMin, baseSp));

/** feeder.py setting(): the set temperature of a home at hour hk while its AC is on. */
function planned(mode: "tg" | "help", own: number, hk: number, slot: number): number {
  const te = hk < 6 ? hk + 24 : hk;
  if (mode === "help" && te >= 18.5 && te < 24 + slot) return helpSetFor(own);
  if (hk >= 19 && hk < 23 + slot) return peakSetFor(own);
  if (hk >= 2 + slot && hk < 7 + slot) return raised(own, DEFAULT_CONFIG.lateRaise, DEFAULT_CONFIG.wishMax);
  return own;
}

/** Feeder AC load in kW per minute, 5 PM to 7 AM (840 values), as feeder.py returns. */
export function runFeeder(mode: FeederMode, homes: Homes, opts: FeederOptions = {}): Float64Array {
  const stagger = opts.stagger ?? true;
  const c = R.CITIES[opts.city ?? "Delhi"];
  const m = opts.month ?? 1;
  const to = opts.weather ? R.outdoor(opts.weather.tmax, opts.weather.tmin) : R.outdoor(c.max[m], c.min[m]);
  const N = homes.n;
  const { scale, baseSp, start, stop, slot } = homes;
  const ta = new Float64Array(N).fill(30);
  const tm = new Float64Array(N).fill(31);
  const idOffset = opts.idOffset ?? 0;
  const ctrls = mode === "tgLogic" ? Array.from({ length: N }, (_, i) => new Controller(idOffset + i + 1)) : [];
  const peakKwh = opts.collect?.peakKwh;
  const guardHomes = opts.collect?.guardHomes;
  const rh = opts.roomRH ?? 45;
  const keep: Float64Array[] = [];

  for (let day = 0; day < 3; day++) {
    const load = new Float64Array(R.STEPS);
    for (let k = 0; k < R.STEPS; k++) {
      const hk = k / 60;
      const toK = to[k];
      const qmax = R.Q_MAX * (1 - 0.01 * Math.max(0, toK - 35));
      const solar = R.solarGain(hk);
      const dev = hk >= 18 || hk < 0.5 ? 120 : 60;
      const ev = opts.event;
      const eventOn = !!ev && (ev.start <= ev.end ? k >= ev.start && k < ev.end : k >= ev.start || k < ev.end);
      const measure = day === 1 && k >= 19 * 60 && k < 23 * 60; // the evening that becomes the output series
      let total = 0;
      for (let i = 0; i < N; i++) {
        const on = hk >= start[i] || hk < stop[i];
        let sp = NaN;
        if (mode === "base") {
          if (on) sp = baseSp[i];
        } else if (mode === "tgLogic") {
          const o = ctrls[i].step({
            roomC: ta[i],
            roomRH: rh,
            acWanted: on,
            userSet: -1,
            eventSignal: eventOn,
            minuteOfDay: k,
            prefOffset: baseSp[i] - DEFAULT_CONFIG.startSet,
          });
          if (o.acOn) sp = o.setC;
          if (measure && guardHomes && o.mode === Mode.COMFORT_GUARD) guardHomes[i] = 1;
        } else if (on) sp = planned(mode, ownTemp(baseSp[i]), hk, stagger ? slot[i] : 0);
        const g = solar + (on ? 150 : 60) + dev;
        const spn = Number.isNaN(sp) ? 99 : sp;
        const need =
          R.UA_AIR_OUT * scale[i] * (toK - ta[i]) + R.H_AIR_MASS * (tm[i] - ta[i]) + 0.7 * g + 2500 * (ta[i] - spn);
        const q = on && ta[i] > spn - 0.5 ? Math.min(qmax, Math.max(R.Q_MIN, need)) : 0;
        const copv = Math.min(6.5, Math.max(1.8, R.COP_REF * (1 - 0.025 * (toK - 35)) * (1 + 0.03 * (ta[i] - 27))));
        const pw = q > 0 ? (q + 90) / copv : 0;
        total += pw;
        if (measure && peakKwh) peakKwh[i] += pw / 60000;
        const dta = (R.UA_AIR_OUT * scale[i] * (toK - ta[i]) + R.H_AIR_MASS * (tm[i] - ta[i]) + g * 0.7 - q) / R.C_AIR;
        const dtm = (R.UA_MASS_OUT * scale[i] * (toK - tm[i]) + R.H_AIR_MASS * (ta[i] - tm[i]) + g * 0.3) / R.C_MASS;
        ta[i] += dta * R.DT;
        tm[i] += dtm * R.DT;
      }
      load[k] = total / 1000;
    }
    keep.push(load);
  }
  const out = new Float64Array(840);
  out.set(keep[1].subarray(1020), 0);
  out.set(keep[2].subarray(0, 420), 420);
  return out;
}

/** 9 minute centred rolling mean with edge padding, as plots.py roll() (used for the published numbers). */
export function roll(x: ArrayLike<number>, w = 9): Float64Array {
  const n = x.length;
  const half = Math.floor(w / 2);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i - half; j <= i + half; j++) s += x[Math.min(n - 1, Math.max(0, j))];
    out[i] = s / w;
  }
  return out;
}

const maxIn = (a: ArrayLike<number>, from: number, to: number) => {
  let m = -Infinity;
  for (let i = from; i < to; i++) m = Math.max(m, a[i]);
  return m;
};

export interface FeederStats {
  basePeak: number; // kW, max of 9 min mean, 7 to 11 PM
  tgPeak: number;
  cutPct: number;
  reboundNoStagger: number; // kW, max 11 PM to midnight
  reboundStagger: number;
}

/** Index 0 of a feeder series is 5 PM; 120..360 is 7 to 11 PM, 360..420 is 11 PM to midnight. */
export function feederStats(base: ArrayLike<number>, tg: ArrayLike<number>, tgNoStagger: ArrayLike<number>): FeederStats {
  const rb = roll(base);
  const rt = roll(tg);
  const rn = roll(tgNoStagger);
  const basePeak = maxIn(rb, 120, 360);
  const tgPeak = maxIn(rt, 120, 360);
  return {
    basePeak,
    tgPeak,
    cutPct: 100 * (1 - tgPeak / basePeak),
    reboundNoStagger: maxIn(rn, 360, 420),
    reboundStagger: maxIn(rt, 360, 420),
  };
}

/** Minute index (0 = 5 PM) to a clock label like "7:30 PM". */
export function feederClock(i: number): string {
  const mins = (17 * 60 + i) % 1440;
  const h = Math.floor(mins / 60);
  const mm = mins % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
