/**
 * This home's own saving, from what its AC really did: the puck reports every minute what the AC is set to, and the server
 * adds the minutes up per hour (web/supabase/own-savings.sql). Compared with the same hours at the family's own usual setting.
 * While the family's own choice is in force nothing is counted as saved: they would have done that without the puck.
 *
 * It is an ESTIMATE: the puck has no power meter. Units per hour come from studies of Indian homes, not from this AC:
 *   inverter AC about 0.8 units an hour at 24 °C in the hot months, 8% less per degree warmer
 *   non-inverter about 1.0 units an hour, 3.3% less per degree (lab tests of Indian ACs)
 *   about 2% more each year of age (our assumption, 20% after 10 years)
 */
export type AcKind = 'inverter' | 'fixed';
/** What the family told about their AC. Every part can be missing: they may skip it. */
export interface AcInfo {
  brand?: string;
  kind?: AcKind;
  /** years, the middle of the range they picked */
  age?: number;
}

export const AC_BRANDS = ['Samsung', 'LG', 'Voltas', 'Daikin', 'Blue Star', 'Lloyd', 'Hitachi', 'Godrej'] as const;
/** kept as "local" on the server, shown in the family's language */
export const LOCAL_BRAND = 'local';
export const AC_AGES = [1, 3, 6, 10] as const;

/** One hour of one room, as the server keeps it. `on*` and `save*` are minutes at 24 °C that use the same energy. */
export interface AcHour {
  /** start of the hour, epoch ms */
  at: number;
  min: number;
  onI: number;
  onF: number;
  saveI: number;
  saveF: number;
}

/** Rs per unit: the middle home tariff of the states we looked at. */
export const PRICE = 8.4;
const PER_HOUR = { inverter: 0.8, fixed: 1.0 };
/** share of a normal hot month, January to December (our assumption from Delhi weather) */
const MONTH = [0.45, 0.5, 0.65, 0.9, 1, 1, 0.95, 0.9, 0.9, 0.75, 0.55, 0.45];
/** what a typical home saves of its AC's energy, before this home has shown its own (simulated homes, see the ML document) */
const TYPICAL = { inverter: 0.095, fixed: 0.04 };
/** nights with the AC on, April to September, and hours a night: about 700 hours a summer in a typical bedroom */
const SUMMER_NIGHTS = [20, 28, 28, 25, 22, 20];
const TYPICAL_HOURS = 4.9;
export const SUMMER = [3, 4, 5, 6, 7, 8]; // months of the year, 0 = January
/** nights before this home's own numbers replace the typical ones */
export const OWN_NIGHTS = 5;

/** How sure we are that it is an inverter AC: said by the family, else by its age (older ACs seldom are). */
const inverterShare = (ac?: AcInfo) => (ac?.kind ? (ac.kind === 'inverter' ? 1 : 0) : ac?.age === undefined ? 0.6 : ac.age <= 3 ? 0.8 : ac.age <= 6 ? 0.6 : 0.2);
const ageing = (ac?: AcInfo) => 1 + 0.02 * Math.min(15, ac?.age ?? 3);
/** the sun makes the early evening harder than the early morning */
const hourShare = (h: number) => (h >= 12 && h < 19 ? 1.35 : h >= 19 && h < 22 ? 1.15 : h >= 22 || h < 1 ? 1 : h < 4 ? 0.9 : 0.85);

/** Units used and saved in one hour. */
export function hourUnits(x: AcHour, ac?: AcInfo): { used: number; saved: number } {
  const d = new Date(x.at);
  const k = (ageing(ac) * MONTH[d.getMonth()] * hourShare(d.getHours())) / 60;
  const i = inverterShare(ac);
  const mix = (inv: number, fix: number) => k * (i * PER_HOUR.inverter * inv + (1 - i) * PER_HOUR.fixed * fix);
  return { used: mix(x.onI, x.onF), saved: mix(x.saveI, x.saveF) };
}

export interface SavedPoint {
  /** start, epoch ms */
  at: number;
  units: number;
  rs: number;
  hours: number;
}
export interface Saved {
  points: SavedPoint[];
  units: number;
  rs: number;
  hours: number;
}
export interface OwnSavings {
  /** the last 24 hours in parts of 3 hours */
  day: Saved;
  /** the last 7 days, each from 7 in the morning */
  week: Saved;
  /** April to September: what is counted, and for the rest what these habits would give */
  summer: Saved;
  /** nights counted so far; below OWN_NIGHTS the summer is that of a typical home with this AC */
  nights: number;
}

const DAY = 86400_000;
const MORNING = 7;
/** 7 in the morning on the day this moment belongs to, so one night stays in one piece */
export function dayStart(ms: number): number {
  const d = new Date(ms);
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate(), MORNING).getTime();
  return ms >= s ? s : new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, MORNING).getTime();
}
const sum = (points: SavedPoint[]): Saved => ({
  points,
  units: points.reduce((s, p) => s + p.units, 0),
  rs: points.reduce((s, p) => s + p.rs, 0),
  hours: points.reduce((s, p) => s + p.hours, 0),
});
const point = (at: number, list: AcHour[], ac?: AcInfo): SavedPoint => {
  const units = list.reduce((s, x) => s + hourUnits(x, ac).saved, 0);
  return { at, units, rs: units * PRICE, hours: list.reduce((s, x) => s + x.min, 0) / 60 };
};

export function ownSavings(hours: AcHour[], now: number, ac?: AcInfo): OwnSavings {
  const from = Math.floor(now / 3600_000) * 3600_000 - 23 * 3600_000;
  const day = Array.from({ length: 8 }, (_, i) => from + i * 3 * 3600_000).map((at) => point(at, hours.filter((x) => x.at >= at && x.at < at + 3 * 3600_000), ac));
  const today = new Date(dayStart(now));
  const days = Array.from({ length: 7 }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + i, MORNING).getTime());
  const week = days.map((at) => point(at, hours.filter((x) => dayStart(x.at) === at), ac));

  // this home's habits: hours a night and the share it saves, over its last 30 days with the AC on for an hour or more
  const byDay = new Map<number, AcHour[]>();
  for (const x of hours) byDay.set(dayStart(x.at), [...(byDay.get(dayStart(x.at)) ?? []), x]);
  const nights = [...byDay.values()].filter((l) => l.reduce((s, x) => s + x.min, 0) >= 60).slice(-30);
  const own = nights.length >= OWN_NIGHTS;
  const used = nights.flat().reduce((s, x) => s + hourUnits(x, ac).used, 0);
  const saved = nights.flat().reduce((s, x) => s + hourUnits(x, ac).saved, 0);
  const i = inverterShare(ac);
  const share = own && used + saved > 0 ? saved / (used + saved) : i * TYPICAL.inverter + (1 - i) * TYPICAL.fixed;
  const perNight = own ? nights.flat().reduce((s, x) => s + x.min, 0) / 60 / nights.length : TYPICAL_HOURS;
  const unitsHour = ageing(ac) * (i * PER_HOUR.inverter + (1 - i) * PER_HOUR.fixed);

  // the summer in question: this year's until it is over, then the next one
  const n = new Date(now);
  const year = n.getMonth() > SUMMER[SUMMER.length - 1] ? n.getFullYear() + 1 : n.getFullYear();
  const summer = SUMMER.map((m, k) => {
    const at = new Date(year, m, 1).getTime();
    const end = new Date(year, m + 1, 1).getTime();
    const real = point(at, hours.filter((x) => x.at >= at && x.at < end), ac);
    // counted days as they were, the days still to come (and a month before the puck arrived) as expected
    const left = now >= end ? (real.hours ? 0 : 1) : now <= at ? 1 : (end - now) / (end - at);
    const h = SUMMER_NIGHTS[k] * left * perNight;
    const units = real.units + h * unitsHour * MONTH[m] * share;
    return { at, units, rs: units * PRICE, hours: real.hours + h };
  });
  return { day: sum(day), week: sum(week), summer: sum(summer), nights: nights.length };
}

export { DAY as DAY_MS };
