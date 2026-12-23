import type { TranslationKey } from '@/i18n';
import { formatClock } from '@/lib/format';
import type { Telemetry } from '@/lib/types';

// The times the comfort rules use (firmware/ThandaPuck/tg_logic.h). Only for explaining; the puck decides.
const PRE_COOL_START = 17 * 60 + 30;
const PEAK_START = 19 * 60;
const PEAK_END = 23 * 60;

type Line = { key: TranslationKey; params?: Record<string, string | number> };

export interface PuckExplanation {
  why: Line;
  next: Line;
}

/**
 * Why the puck has the AC where it is, and what it will do next, from its latest reading. `deg` formats a
 * temperature in the family's unit. `nowMs` is the phone clock, used only when the puck did not send its minute.
 */
export function explainPuck(t: Telemetry, nowMs: number, deg: (celsius: number) => string): PuckExplanation {
  const phone = new Date(nowMs);
  const minute = typeof t.minute === 'number' && t.minute >= 0 ? t.minute : phone.getHours() * 60 + phone.getMinutes();
  const slot = t.slot ?? 0;
  const mode = t.acOn ? (t.puckMode ?? 'NORMAL') : 'OFF';

  if (mode === 'OFF') return { why: { key: 'puckNow.whyOff' }, next: { key: 'puckNow.nextOff' } };

  // what the plan does next when nothing else is going on
  const planNext = (): Line => {
    if (minute < PRE_COOL_START) return { key: 'puckNow.nextPreCool', params: { time: formatClock(PRE_COOL_START), temp: deg(25), room: deg(27) } };
    if (minute < PEAK_START) return { key: 'puckNow.nextPeak', params: { time: formatClock(PEAK_START), temp: deg(28) } };
    if (minute < PEAK_END + slot) return { key: 'puckNow.nextPeakEnd', params: { time: formatClock(PEAK_END + slot), temp: deg(27) } };
    return { key: 'puckNow.nextTomorrow', params: { time: formatClock(PRE_COOL_START) } };
  };

  switch (mode) {
    case 'USER_HOLD': {
      const until = t.overrideUntil && !t.test ? new Date(t.overrideUntil) : null;
      return {
        why: { key: 'puckNow.whyHold' },
        next: until
          ? { key: 'puckNow.nextHold', params: { time: formatClock(until.getHours() * 60 + until.getMinutes()) } }
          : { key: 'puckNow.nextHoldNoTime' },
      };
    }
    case 'PRE_COOL':
      return { why: { key: 'puckNow.whyPreCool' }, next: planNext() };
    case 'PEAK':
      return { why: { key: 'puckNow.whyPeak' }, next: planNext() };
    case 'EVENT':
      return {
        why: { key: 'puckNow.whyEvent' },
        next: { key: 'puckNow.nextEventEnd', params: { time: formatClock(24 * 60 + slot), temp: deg(27) } },
      };
    case 'COMFORT_GUARD':
      return { why: { key: 'puckNow.whyGuard', params: { room: deg(28.5) } }, next: { key: 'puckNow.nextGuard' } };
    default:
      return { why: { key: 'puckNow.whyNormal' }, next: planNext() };
  }
}
