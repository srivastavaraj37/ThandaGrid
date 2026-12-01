// Copied from web/lib/sim/room.ts (port of simulation/roomsim.py, tested against the Python). Keep identical.
// Faithful TypeScript port of simulation/roomsim.py (one Indian bedroom, 2 node thermal model,
// 1.5 ton inverter split AC). Constants and equations are copied one to one; keep them in sync.
// Everything this produces is SIMULATED data.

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
export const FAN_W = 60.0; // ceiling fan, low speed
export const TARIFF = 7.0; // Rs per kWh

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

export type Habit = "base" | "tg";

/** Setpoint per minute (NaN = AC off) and fan on per minute. Baseline set temperature is 22 C unless given. */
export function schedule(mode: Habit, baseSet = 22): { sp: Float64Array; fan: Uint8Array } {
  const sp = new Float64Array(STEPS).fill(NaN);
  const fan = new Uint8Array(STEPS);
  for (let k = 0; k < STEPS; k++) {
    const h = k / 60;
    const on = h >= 18 || h < 7;
    if (mode === "base") {
      if (on) sp[k] = baseSet;
    } else {
      if (h >= 17.5 && h < 18) sp[k] = 25;
      if (on) sp[k] = 27;
      if (h >= 19 && h < 23) sp[k] = 28;
      if (on) fan[k] = 1;
    }
  }
  return { sp, fan };
}

/** Same AC hours as the baseline (6 PM to 7 AM), one constant setting, fan on or off. */
export function fixedSchedule(set: number, withFan: boolean): { sp: Float64Array; fan: Uint8Array } {
  const sp = new Float64Array(STEPS).fill(NaN);
  const fan = new Uint8Array(STEPS);
  for (let k = 0; k < STEPS; k++) {
    const h = k / 60;
    if (h >= 18 || h < 7) {
      sp[k] = set;
      fan[k] = withFan ? 1 : 0;
    }
  }
  return { sp, fan };
}

export interface DayResult {
  P: Float64Array; // W per minute
  TA: Float64Array; // room air C per minute
  unc: number; // uncomfortable minutes
  ta: number;
  tm: number;
}

export interface RoomOptions {
  baseSet?: number; // baseline habit set temperature (Python uses 22)
  qMaxScale?: number; // AC size relative to 1.5 ton (1 = 1.5 ton)
  /** Fixed setting all AC hours (6 PM to 7 AM), replaces the schedule. Used by the validation panel. */
  fixed?: { set: number; fan: boolean };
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
  const { sp, fan } = opts.fixed ? fixedSchedule(opts.fixed.set, opts.fixed.fan) : schedule(mode, opts.baseSet ?? 22);
  const qs = opts.qMaxScale ?? 1;
  const qMax = Q_MAX * qs;
  const qMin = Q_MIN * qs;
  let ta = taIn;
  let tm = tmIn;
  const P = new Float64Array(STEPS);
  const TA = new Float64Array(STEPS);
  let unc = 0;
  const latent = humid ? 260 : 90; // moisture load, W
  for (let k = 0; k < STEPS; k++) {
    const h = k / 60;
    const acOn = !Number.isNaN(sp[k]);
    const g = solarGain(h) + internalGain(h, acOn);
    let q = 0;
    if (acOn) {
      const need = UA_AIR_OUT * (to[k] - ta) + H_AIR_MASS * (tm - ta) + 0.7 * g + 2500 * (ta - sp[k]);
      q = ta > sp[k] - 0.5 ? clip(need, qMin, qMax * (1 - 0.01 * Math.max(0, to[k] - 35))) : 0;
      const elec = (q + (q > 0 ? latent : 0)) / cop(to[k], ta);
      P[k] = elec + (fan[k] ? FAN_W : 0);
      const limit = fan[k] ? 28 : 26;
      const occupied = h >= 18 || h < 7;
      if (occupied && ta > limit + 0.2) unc++;
    }
    const dta = (UA_AIR_OUT * (to[k] - ta) + H_AIR_MASS * (tm - ta) + g * 0.7 - q) / C_AIR;
    const dtm = (UA_MASS_OUT * (to[k] - tm) + H_AIR_MASS * (ta - tm) + g * 0.3) / C_MASS;
    ta += dta * DT;
    tm += dtm * DT;
    TA[k] = ta;
  }
  return { P, TA, unc, ta, tm };
}

export interface CityResult {
  kwh: number; // season kWh, April to September
  uncHours: number;
  comfortPct: number;
  peakKwMay: number; // mean kW 7 to 11 PM, May
  peakKwAvg: number;
  monthlyKwh: number[];
  /** May evening and night, 5 PM to 7 AM (840 minutes): power W and room temperature C */
  mayNight: { P: number[]; TA: number[] };
}

export function runCity(name: CityName, mode: Habit, opts: RoomOptions = {}): CityResult {
  const c = CITIES[name];
  let kwh = 0;
  let uncH = 0;
  let onHours = 0;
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
    uncH += (r.unc / 60) * DAYS[m];
    onHours += 13 * DAYS[m];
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
  return {
    kwh,
    uncHours: uncH,
    comfortPct: 100 * (1 - uncH / onHours),
    peakKwMay: peakKw[1],
    peakKwAvg: peakKw.reduce((s, x) => s + x, 0) / peakKw.length,
    monthlyKwh,
    mayNight,
  };
}
