/**
 * Savings the app shows. They are SIMULATED: our room model (lib/sim/room.ts, tested against the Python model)
 * for a 1.5 ton inverter AC in Delhi, ThandaGrid against the old habit of 22 °C with the fan off.
 * Exact savings for this home need a power meter, which the puck does not have yet.
 */
import { DAYS, MONTHS, runCity, TARIFF } from './sim/room';

/** Indian grid average emission factor, kg CO2 per kWh: CEA CO2 Baseline Database (Central Electricity Authority). */
export const CO2_KG_PER_KWH = 0.71;

export interface SavingsEstimate {
  months: string[]; // Apr ... Sep
  monthlyKwhSaved: number[];
  monthlyRs: number[];
  seasonKwhSaved: number;
  seasonRs: number;
  /** Hours above the comfort limit in a season with ThandaGrid. */
  hotHours: number;
  /** Month shown for "a typical week": this month in season, otherwise May. */
  weekMonthIndex: number;
  weekDailyRs: number;
  weekDailyKwh: number;
}

let cache: SavingsEstimate | null = null;

export function savingsEstimate(date = new Date()): SavingsEstimate {
  if (cache) return cache;
  const base = runCity('Delhi', 'base');
  const tg = runCity('Delhi', 'tg');
  const monthlyKwhSaved = base.monthlyKwh.map((b, i) => b - tg.monthlyKwh[i]);
  const m = date.getMonth() - 3; // April = 0
  const weekMonthIndex = m >= 0 && m <= 5 ? m : 1;
  const dailyKwh = monthlyKwhSaved[weekMonthIndex] / DAYS[weekMonthIndex];
  cache = {
    months: MONTHS,
    monthlyKwhSaved,
    monthlyRs: monthlyKwhSaved.map((k) => Math.round(k * TARIFF)),
    seasonKwhSaved: base.kwh - tg.kwh,
    seasonRs: Math.round((base.kwh - tg.kwh) * TARIFF),
    hotHours: tg.uncHours,
    weekMonthIndex,
    weekDailyRs: dailyKwh * TARIFF,
    weekDailyKwh: dailyKwh,
  };
  return cache;
}
