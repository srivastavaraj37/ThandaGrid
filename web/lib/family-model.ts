// Numbers the Family app shows. Savings come from the room model (SIMULATED) for a Delhi home with a 1.5 ton
// inverter AC, compared with the old habit of 22 °C and no fan. Live readings come only from the device.

import type { DeviceMode, Telemetry } from "./contract";
import { DAYS, runCity, TARIFF } from "./sim/room";

/** Grid emission and plant water factors implied by the deck (10 lakh ACs x 297 kWh -> 0.21 Mt CO2, 0.89 bn L). */
export const CO2_KG_PER_KWH = 0.21e9 / (297 * 1e6);
export const WATER_L_PER_KWH = 0.89e9 / (297 * 1e6);

export interface HomeSavings {
  baseSeasonKwh: number;
  tgSeasonKwh: number;
  seasonKwhSaved: number;
  seasonRs: number;
  hotHours: number; // uncomfortable hours with ThandaGrid
  monthIndex: number; // 0 = April ... 5 = September
  inSeason: boolean;
  dayKwhSaved: number;
  dayRs: number;
  monthKwhSaved: number;
  monthRs: number;
  co2Kg: number;
  waterL: number;
}

let cache: HomeSavings | null = null;

export function homeSavings(date = new Date()): HomeSavings {
  if (cache) return cache;
  const base = runCity("Delhi", "base");
  const tg = runCity("Delhi", "tg");
  const m = date.getMonth() - 3; // April = 3
  const inSeason = m >= 0 && m <= 5;
  const mi = inSeason ? m : 1; // outside the season show a typical May day
  const monthSaved = base.monthlyKwh[mi] - tg.monthlyKwh[mi];
  const seasonSaved = base.kwh - tg.kwh;
  cache = {
    baseSeasonKwh: base.kwh,
    tgSeasonKwh: tg.kwh,
    seasonKwhSaved: seasonSaved,
    seasonRs: seasonSaved * TARIFF,
    hotHours: tg.uncHours,
    monthIndex: mi,
    inSeason,
    dayKwhSaved: monthSaved / DAYS[mi],
    dayRs: (monthSaved / DAYS[mi]) * TARIFF,
    monthKwhSaved: monthSaved,
    monthRs: monthSaved * TARIFF,
    co2Kg: seasonSaved * CO2_KG_PER_KWH,
    waterL: seasonSaved * WATER_L_PER_KWH,
  };
  return cache;
}

/** India time, minute of day. */
export function istMinuteNow(nowMs = Date.now()): number {
  const d = new Date(nowMs + 5.5 * 3600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** The clock the home lives on: the device's demo clock when it runs DEMO_MODE, otherwise India time. */
export function homeMinute(t: Telemetry | null, nowMs: number): number {
  return t?.demo && typeof t.minute === "number" ? t.minute : istMinuteNow(nowMs);
}

/** Minute of day the peak setting ends for this device (11 PM + its spread slot). */
export const peakEndMinute = (slot: number | undefined) => 23 * 60 + (slot ?? 0);

/** The plan the comfort rules follow tonight, for the timeline (5:30 PM to midnight). */
export function tonightPlan(slot: number | undefined) {
  const start = 17 * 60 + 30;
  const end = 24 * 60;
  const peakEnd = Math.min(end, peakEndMinute(slot));
  return {
    start,
    end,
    segments: [
      { key: "pre" as const, from: start, to: 19 * 60, setC: 25 },
      { key: "peak" as const, from: 19 * 60, to: peakEnd, setC: 28 },
      { key: "normal" as const, from: peakEnd, to: end, setC: 27 },
    ],
  };
}

export const MODE_COLORS: Record<DeviceMode, string> = {
  OFF: "bg-ink-soft text-surface",
  NORMAL: "bg-brand text-on-brand",
  PRE_COOL: "bg-cool text-[#05293b]",
  PEAK: "bg-brand text-on-brand",
  EVENT: "bg-warm text-white",
  COMFORT_GUARD: "bg-[#0b6e99] text-white",
  USER_HOLD: "bg-amber text-[#2a1600]",
};

/** Comfortable with a fan up to 28 °C (the field study limit used in the model), with a small margin. */
export const isComfortable = (t: Telemetry) => (t.fan > 0 ? t.roomC <= 28.5 : t.roomC <= 26.5);
