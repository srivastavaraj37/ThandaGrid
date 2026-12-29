import type { Telemetry } from './types';

export type FanSpeed = 0 | 1 | 2 | 3;

/** What the family teaches once, with the remote's fan button. The puck uses each speed with every temperature. */
export const FAN_SPEEDS: readonly FanSpeed[] = [0, 2, 3];

const has = (mask: number | undefined, f: number) => (((mask ?? 0) >> f) & 1) === 1;

export const fanTaught = (t: Telemetry, f: FanSpeed) => has(t.fanSaved, f);

/** Can the puck send this fan speed now? A known brand always, a taught remote only what it was taught. */
export const canSendFan = (t: Telemetry, f: number) =>
  f === 0 ||
  t.fanCtl === 2 ||
  (t.fanCtl === 1 && (has(t.fanReady, f) || ((f === 1 ? t.fanLow : f === 3 ? t.fanHigh : undefined) ?? []).includes(t.setTemp)));

/** The speeds shown on Home. Low is there only when the puck can send it: it is not one of the three taught. */
export const fanChoices = (t: Telemetry): FanSpeed[] =>
  t.fanCtl === 1 ? (canSendFan(t, 1) || t.fanSaved === undefined ? [0, 1, 2, 3] : [0, 2, 3]) : [0, 1, 2, 3];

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
