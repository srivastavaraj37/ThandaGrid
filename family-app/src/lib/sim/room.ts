// Copied from web/lib/sim/room.ts (port of simulation/roomsim.py, tested against the Python). Keep identical.
// Faithful TypeScript port of simulation/roomsim.py (one Indian bedroom, 2 node thermal model,
// 1.5 ton inverter split AC). Constants and equations are copied one to one; keep them in sync.
// Everything this produces is SIMULATED data.

import nights from "./nights.json";

export const DT = 60; // seconds per step
export const STEPS = 1440;
// ---- room ----
export const VOL = 3.66 * 3.66 * 3.05;
export const C_AIR = VOL * 1200 + 120e3; // J/K, air plus furniture
export const C_MASS = 4.0e6; // J/K, walls, floor, ceiling
export const UA_AIR_OUT = 28.0; // W/K, window, door gaps, leakage
export const UA_MASS_OUT = 55.0; // W/K, outside walls, neighbours, slab
export const H_AIR_MASS = 180.0; // W/K, surfaces to room air
// ---- AC ----
export const Q_MAX = 5300.0; // W cooling at 35 C outside
export const Q_MIN = 0.3 * Q_MAX; // inverter lowest stable output
export const COP_REF = 3.6; // at 35 C outside, 27 C room
export const TARIFF = 8.4; // Rs per kWh, the middle of the home tariffs we looked at

export type CityName = "Delhi" | "Ahmedabad" | "Chennai" | "Kolkata";
export interface City {
  max: number[];
  min: number[];
  humid: boolean;
}
/** Approximate monthly mean daily max and min (C), April to September. */
export const CITIES: Record<CityName, City> = {
  Delhi: { max: [36, 40, 39, 35, 34, 34], min: [21, 26, 28, 27, 27, 25], humid: false },
  Ahmedabad: { max: [39, 41, 38, 33, 32, 34], min: [23, 26, 27, 26, 25, 24], humid: false },
  Chennai: { max: [35, 37, 37, 35, 34, 34], min: [26, 28, 28, 27, 26, 26], humid: true },
  Kolkata: { max: [35, 36, 34, 32, 32, 32], min: [25, 27, 27, 26, 26, 26], humid: true },
};
export const DAYS = [30, 31, 30, 31, 31, 30];
export const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep"];

const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const pymod = (a: number, n: number) => ((a % n) + n) % n; // Python % for negatives

/** Outdoor temperature for one step (coolest near 5 AM, hottest near 3 PM). */
export function outdoorAt(h: number, tmax: number, tmin: number): number {
  const shape =
    h >= 5 && h <= 15
      ? 0.5 - 0.5 * Math.cos((2 * Math.PI * (h - 5)) / 20)
      : 0.5 + 0.5 * Math.cos((Math.PI * pymod(h - 15, 24)) / 14);
  return tmin + (tmax - tmin) * shape;
}

export function outdoor(tmax: number, tmin: number): Float64Array {
  return Float64Array.from({ length: STEPS }, (_, k) => outdoorAt(k / 60, tmax, tmin));
}

/** West window, sun on it in the afternoon (W). */
export const solarGain = (h: number) => (h >= 12 && h <= 19 ? Math.sin((Math.PI * (h - 12)) / 7) * 450 : 0);

export const internalGain = (h: number, acOn: boolean) => (acOn ? 150 : 60) + (h >= 18 || h < 0.5 ? 120 : 60);

export const cop = (tOut: number, tRoom: number) =>
  clip(COP_REF * (1 - 0.025 * (tOut - 35)) * (1 + 0.03 * (tRoom - 27)), 1.8, 6.5);

/** A setting of 16 to 20 C in a warm room means "cool me fast" (tg-logic.ts) ... */
export const FAST_MAX = 20;
/** ... and that family is taken to be comfortable at 24 C until the puck learns more. */
export const START_SET = 24;
/** The temperature a family that sets `baseSet` is comfortable at. */
export const ownTemp = (baseSet: number) => (baseSet <= FAST_MAX ? START_SET : baseSet);

export type Habit = "base" | "tg";

/** One night as the puck sets it once it knows a family: from 7, 10 and 11 PM, and from 1, 2 and 4 AM. */
export type Night = readonly number[];
/** Hours the parts of a night start at, counted on past midnight. */
export const PARTS = [19, 22, 23, 25, 26, 28] as const;
/** 20 such nights for every usual temperature, from the puck's real code in simulated homes (simulation/make_nights.py). */
export const nightsFor = (own: number): Night[] => (nights as Record<string, number[][]>)[String(Math.min(30, Math.max(16, Math.round(own))))];
/** The mean setting from 7 to 11 PM, and from 2 to 7 AM. */
export function usualNight(own: number) {
  const all = nightsFor(own);
  const mean = (f: (n: Night) => number) => all.reduce((s, n) => s + f(n), 0) / all.length;
  return { evening: mean((n) => (3 * n[0] + n[1]) / 4), late: mean((n) => (2 * n[4] + 3 * n[5]) / 5) };
}

/** ThandaGrid's setting at hour h: their own temperature until 7 PM, then the night the puck learned. */
export function planAt(h: number, own: number, night: Night): number {
  const t = h < 12 ? h + 24 : h;
  if (t < PARTS[0]) return own;
  let j = 0;
  while (j < 5 && t >= PARTS[j + 1]) j++;
  return night[j];
}

export interface DayResult {
  P: Float64Array; // W per minute
  TA: Float64Array; // room air C per minute
  /** minutes with the AC on and the room more than 0.7 C warmer than the family likes (the price of the saving) */
  warm: number;
  /** minutes with the AC on and the room more than 1.5 C colder than they like (waking up cold) */
  cold: number;
  ta: number;
  tm: number;
}

export interface RoomOptions {
  baseSet?: number; // what the family sets on their remote (24 C if not given)
  qMaxScale?: number; // AC size relative to 1.5 ton (1 = 1.5 ton)
  /** Fixed setting all AC hours (6 PM to 7 AM), replaces everything else. Used by the validation panel. */
  fixed?: number;
  /** ThandaGrid only: the night the puck learned for this family */
  night?: Night;
}

export function runDay(
  tmax: number,
  tmin: number,
  humid: boolean,
  mode: Habit,
  taIn: number,
  tmIn: number,
  opts: RoomOptions = {},
): DayResult {
  const to = outdoor(tmax, tmin);
  const baseSet = opts.baseSet ?? START_SET;
  const own = ownTemp(baseSet);
  const fast = mode === "tg" && baseSet <= FAST_MAX;
  const night = opts.night ?? nightsFor(own)[10];
  const qs = opts.qMaxScale ?? 1;
  const qMax = Q_MAX * qs;
  const qMin = Q_MIN * qs;
  let ta = taIn;
  let tm = tmIn;
  const P = new Float64Array(STEPS);
  const TA = new Float64Array(STEPS);
  let warm = 0;
  let cold = 0;
  let cooling = false;
  const latent = humid ? 260 : 90; // moisture load, W
  for (let k = 0; k < STEPS; k++) {
    const h = k / 60;
    const acOn = h >= 18 || h < 7;
    if (k === 18 * 60) cooling = fast; // they switch it on
    if (ta <= own + 0.3) cooling = false; // the room sensor says it is cool: back to their temperature
    const g = solarGain(h) + internalGain(h, acOn);
    let q = 0;
    if (acOn) {
      const sp = opts.fixed ?? (mode === "base" || cooling ? baseSet : planAt(h, own, night));
      const need = UA_AIR_OUT * (to[k] - ta) + H_AIR_MASS * (tm - ta) + 0.7 * g + 2500 * (ta - sp);
      q = ta > sp - 0.5 ? clip(need, qMin, qMax * (1 - 0.01 * Math.max(0, to[k] - 35))) : 0;
      P[k] = (q + (q > 0 ? latent : 0)) / cop(to[k], ta);
      if (ta > own + 0.7) warm++;
      if (ta < own - 1.5) cold++;
    }
    const dta = (UA_AIR_OUT * (to[k] - ta) + H_AIR_MASS * (tm - ta) + g * 0.7 - q) / C_AIR;
    const dtm = (UA_MASS_OUT * (to[k] - tm) + H_AIR_MASS * (ta - tm) + g * 0.3) / C_MASS;
    ta += dta * DT;
    tm += dtm * DT;
    TA[k] = ta;
  }
  return { P, TA, warm, cold, ta, tm };
}

export interface CityResult {
  kwh: number; // season kWh, April to September
  warmHours: number; // season hours warmer than the family likes, see DayResult
  coldHours: number; // season hours colder than they like
  peakKwMay: number; // mean kW 7 to 11 PM, May
  peakKwAvg: number;
  monthlyKwh: number[];
  /** May evening and night, 5 PM to 7 AM (840 minutes): power W and room temperature C */
  mayNight: { P: number[]; TA: number[] };
}
/** Nights in the season, for "hours a night". */
export const NIGHTS = DAYS.reduce((a, b) => a + b, 0);

/** A season. ThandaGrid: the mean of the 20 learned homes with this family's temperature. */
export function runCity(name: CityName, mode: Habit, opts: RoomOptions = {}): CityResult {
  if (mode === "base" || opts.night) return runHome(name, mode, opts);
  const all = nightsFor(ownTemp(opts.baseSet ?? START_SET)).map((night) => runHome(name, mode, { ...opts, night }));
  const mean = (f: (r: CityResult) => number) => all.reduce((s, r) => s + f(r), 0) / all.length;
  const each = (f: (r: CityResult) => number[]) => f(all[0]).map((_, i) => mean((r) => f(r)[i]));
  return {
    kwh: mean((r) => r.kwh),
    warmHours: mean((r) => r.warmHours),
    coldHours: mean((r) => r.coldHours),
    peakKwMay: mean((r) => r.peakKwMay),
    peakKwAvg: mean((r) => r.peakKwAvg),
    monthlyKwh: each((r) => r.monthlyKwh),
    mayNight: { P: each((r) => r.mayNight.P), TA: each((r) => r.mayNight.TA) },
  };
}

function runHome(name: CityName, mode: Habit, opts: RoomOptions): CityResult {
  const c = CITIES[name];
  let kwh = 0;
  let warm = 0;
  let cold = 0;
  const peakKw: number[] = [];
  const monthlyKwh: number[] = [];
  let mayNight = { P: [] as number[], TA: [] as number[] };
  for (let m = 0; m < 6; m++) {
    let ta = 30;
    let tm = 31;
    let prev: DayResult | null = null;
    let day: DayResult | null = null;
    for (let d = 0; d < 3; d++) {
      prev = day;
      day = runDay(c.max[m], c.min[m], c.humid, mode, ta, tm, opts);
      ta = day.ta;
      tm = day.tm;
    }
    const r = day!;
    const dayKwh = r.P.reduce((s, x) => s + x, 0) / 60 / 1000;
    monthlyKwh.push(dayKwh * DAYS[m]);
    kwh += dayKwh * DAYS[m];
    warm += (r.warm / 60) * DAYS[m];
    cold += (r.cold / 60) * DAYS[m];
    let sum = 0;
    for (let k = 19 * 60; k < 23 * 60; k++) sum += r.P[k];
    peakKw.push(sum / 240 / 1000);
    if (m === 1 && prev) {
      mayNight = {
        P: [...prev.P.slice(1020), ...r.P.slice(0, 420)],
        TA: [...prev.TA.slice(1020), ...r.TA.slice(0, 420)],
      };
    }
  }
  return { kwh, warmHours: warm, coldHours: cold, peakKwMay: peakKw[1], peakKwAvg: peakKw.reduce((s, x) => s + x, 0) / peakKw.length, monthlyKwh, mayNight };
}
