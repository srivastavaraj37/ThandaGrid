import { peakSetFor } from './tg-logic';
import type { Telemetry } from './types';

/** One extra signal of a taught remote: this temperature with the AC's fan on low (1) or high (3). */
export interface FanPress {
  t: number;
  f: 1 | 3;
}

/**
 * The signals this home uses most: low and high at the family's own temperature, then cooling fast and the evening
 * peak (firmware tg_fan.h). `first` is the one the family asked for on Home just now.
 */
export function fanPresses(wish: number, first?: FanPress): FanPress[] {
  const usual: FanPress[] = [
    { t: wish, f: 1 },
    { t: wish, f: 3 },
    { t: peakSetFor(wish), f: 3 },
    { t: 16, f: 3 },
  ];
  const all = first ? [first, ...usual] : usual;
  return all.filter((p, i) => all.findIndex((q) => q.t === p.t && q.f === p.f) === i);
}

export const fanTaught = (telemetry: Telemetry, p: FanPress) =>
  ((p.f === 3 ? telemetry.fanHigh : telemetry.fanLow) ?? []).includes(p.t);

/** Can the puck send this fan speed at this temperature? A known brand always, a taught remote only what it was taught. */
export const canSendFan = (t: Telemetry, f: number) =>
  f === 0 || t.fanCtl === 2 || (t.fanCtl === 1 && ((f === 1 ? t.fanLow : t.fanHigh) ?? []).includes(t.setTemp));

/** The puck's automatic fan (firmware tg_fan.h), for the demo puck. */
export function autoFan(mode: string | undefined, above: number, humidity: number): 0 | 1 | 2 | 3 {
  if (mode === 'USER_HOLD') return 0;
  if (mode === 'COOL_FAST' || mode === 'COMFORT_GUARD' || above >= 3) return 3;
  if (humidity >= 70) return 1;
  return mode === 'PEAK' || mode === 'EVENT' ? 2 : 0;
}

/**
 * Minutes until the room is at the temperature it is being cooled to, from how fast this room cooled before. Undefined
 * when the puck has not measured the room yet, or the room is nearly there already.
 */
export function minutesToCool(t: Telemetry): { minutes: number; to: number } | undefined {
  if (!t.acOn || t.test || !t.coolMin) return undefined;
  const to = t.puckMode === 'COOL_FAST' ? (t.wish ?? 24) : t.setTemp;
  const above = t.temp - to;
  if (above < 1) return undefined;
  const minutes = Math.round((above * t.coolMin) / 5) * 5;
  return minutes > 180 ? undefined : { minutes: Math.max(5, minutes), to };
}
