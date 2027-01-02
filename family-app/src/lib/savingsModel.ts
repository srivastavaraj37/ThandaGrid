/**
 * Savings shown with the demo puck (a real puck's are in lib/ownSavings.ts). They are SIMULATED: our room model (lib/sim/room.ts, tested against the Python model)
 * for a 1.5 ton inverter AC in Delhi, ThandaGrid against the same AC left at 24 °C all night.
 * Exact savings for this home need a power meter, which the puck does not have yet.
 */
import { DELHI_DAYS_BEFORE, DELHI_WEEK, type WeatherDay } from '../data/delhiWeek';
import type { OwnSavings, Saved, SavedPoint } from './ownSavings';
import { CITIES, type Habit, MONTHS, type Night, nightsFor, runCity, runDay, START_SET, TARIFF } from './sim/room';

/** Indian grid average emission factor, kg CO2 per kWh: CEA CO2 Baseline Database (Central Electricity Authority). */
export const CO2_KG_PER_KWH = 0.71;

export interface SavingsEstimate {
  months: string[]; // Apr ... Sep
  monthlyKwhSaved: number[];
  monthlyRs: number[];
  seasonKwhSaved: number;
  seasonRs: number;
  /** Season hours with the room a little (0.7 °C) warmer than their own temperature: the price of the saving. */
  hotHours: number;
  /** One real week of Delhi weather, each day run through the same model. */
  week: WeekDay[];
  weekRs: number;
  weekKwhSaved: number;
  weekHotHours: number;
}

export interface WeekDay extends WeatherDay {
  kwhSaved: number;
  rs: number;
}

/** The room keeps its warmth from one day to the next, so the days run in order. */
function runWeek(mode: Habit, night?: Night): { kwh: number[]; hotHours: number } {
  let ta = 30;
  let tm = 31;
  let hotMinutes = 0;
  const kwh: number[] = [];
  [...DELHI_DAYS_BEFORE, ...DELHI_WEEK].forEach((w, i) => {
    const day = runDay(w.max, w.min, CITIES.Delhi.humid, mode, ta, tm, { night });
    ta = day.ta;
    tm = day.tm;
    if (i < DELHI_DAYS_BEFORE.length) return;
    kwh.push(day.P.reduce((sum, watts) => sum + watts, 0) / 60 / 1000);
    hotMinutes += day.warm;
  });
  return { kwh, hotHours: hotMinutes / 60 };
}

/** With ThandaGrid: the mean of the 20 learned homes that like 24 °C, as in runCity. */
function weekWithPuck(): { kwh: number[]; hotHours: number } {
  const all = nightsFor(START_SET).map((night) => runWeek('tg', night));
  return {
    kwh: all[0].kwh.map((_, i) => all.reduce((s, r) => s + r.kwh[i], 0) / all.length),
    hotHours: all.reduce((s, r) => s + r.hotHours, 0) / all.length,
  };
}

let cache: SavingsEstimate | null = null;

export function savingsEstimate(): SavingsEstimate {
  if (cache) return cache;
  const base = runCity('Delhi', 'base');
  const tg = runCity('Delhi', 'tg');
  const monthlyKwhSaved = base.monthlyKwh.map((b, i) => b - tg.monthlyKwh[i]);
  const weekBase = runWeek('base');
  const weekTg = weekWithPuck();
  const week = DELHI_WEEK.map((w, i) => {
    const kwhSaved = weekBase.kwh[i] - weekTg.kwh[i];
    return { ...w, kwhSaved, rs: Math.round(kwhSaved * TARIFF) };
  });
  cache = {
    months: MONTHS,
    monthlyKwhSaved,
    monthlyRs: monthlyKwhSaved.map((k) => Math.round(k * TARIFF)),
    seasonKwhSaved: base.kwh - tg.kwh,
    seasonRs: Math.round((base.kwh - tg.kwh) * TARIFF),
    hotHours: tg.warmHours,
    week,
    weekRs: week.reduce((sum, d) => sum + d.rs, 0), // the same rupees the graph shows
    weekKwhSaved: week.reduce((sum, d) => sum + d.kwhSaved, 0),
    weekHotHours: weekTg.hotHours,
  };
  return cache;
}

/** The same simulated home in the shape of a real one: a night, a week and a summer. */
export function demoSavings(): OwnSavings {
  const e = savingsEstimate();
  const all = (points: SavedPoint[]): Saved => ({
    points,
    units: points.reduce((s, p) => s + p.units, 0),
    rs: points.reduce((s, p) => s + p.rs, 0),
    hours: points.reduce((s, p) => s + p.hours, 0),
  });
  const week = e.week.map((d) => ({ at: new Date(`${d.date}T07:00:00`).getTime(), units: d.kwhSaved, rs: d.rs, hours: 13 }));
  const night = week[week.length - 1];
  // the AC runs from 6 PM to 7 AM; most is saved in the evening peak
  const share = [0, 0, 0, 0.1, 0.35, 0.2, 0.2, 0.15];
  const day = share.map((s, i) => ({ at: night.at + (2 + 3 * i) * 3600_000, units: night.units * s, rs: night.rs * s, hours: s ? 2.6 : 0 }));
  const summer = e.monthlyKwhSaved.map((units, i) => ({ at: new Date(2026, 3 + i, 1).getTime(), units, rs: e.monthlyRs[i], hours: 13 * 30 }));
  return { day: all(day), week: all(week), summer: all(summer), nights: 7 };
}
