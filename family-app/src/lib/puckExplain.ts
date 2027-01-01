import type { TranslationKey } from '@/i18n';
import { formatClock } from '@/lib/format';
import { DEFAULT_CONFIG, peakSetFor, raised } from '@/lib/tg-logic';
import { nextChange } from '@/lib/dayPlan';
import type { Telemetry } from '@/lib/types';

// The comfort rules' own numbers. Only for explaining; the puck decides.
const { peakStart: PEAK_START, peakEnd: PEAK_END, lateStart: LATE_START, lateEnd: LATE_END } = DEFAULT_CONFIG;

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

  const wish = t.wish ?? DEFAULT_CONFIG.startSet;
  const own = { temp: deg(wish) };
  const late = minute >= LATE_START + slot && minute < LATE_END + slot;
  // what the plan does next when nothing else is going on
  const day = t.test ? undefined : t.day;
  const planNext = (): Line => {
    if (day) {
      const next = nextChange(day, minute);
      return next ? { key: 'puckNow.nextPlan', params: { time: formatClock(next.at), temp: deg(next.setC) } } : { key: 'puckNow.nextSame' };
    }
    if (late) return { key: 'puckNow.nextMorning', params: { time: formatClock(LATE_END + slot), ...own } };
    if (minute >= LATE_END + slot && minute < PEAK_START) return { key: 'puckNow.nextPeak', params: { time: formatClock(PEAK_START), temp: deg(peakSetFor(wish)) } };
    if (minute >= PEAK_START && minute < PEAK_END + slot) return { key: 'puckNow.nextPeakEnd', params: { time: formatClock(PEAK_END + slot), ...own } };
    return { key: 'puckNow.nextLate', params: { time: formatClock(LATE_START + slot), temp: deg(raised(wish, DEFAULT_CONFIG.lateRaise, DEFAULT_CONFIG.wishMax)) } };
  };

  const smartWhy = (): Line =>
    t.nudge ? { key: 'puckNow.whyNudge' } : t.ease ? { key: 'puckNow.whyEase' } : t.setTemp > wish ? { key: 'puckNow.whyPlan', params: own } : { key: 'puckNow.whyNormal', params: own };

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
    case 'COOL_FAST':
      return { why: { key: 'puckNow.whyFast' }, next: { key: 'puckNow.nextFast', params: own } };
    case 'PRE_COOL':
      return { why: { key: 'puckNow.whyPreCool' }, next: planNext() };
    case 'PEAK':
      if (day) return { why: smartWhy(), next: planNext() };
      return { why: { key: t.setTemp > wish ? 'puckNow.whyPeak' : 'puckNow.whyPeakSame', params: own }, next: planNext() };
    case 'EVENT':
      return {
        why: { key: 'puckNow.whyEvent' },
        next: { key: 'puckNow.nextEventEnd', params: { time: formatClock(24 * 60 + slot), temp: deg(day ? day[3] : wish) } },
      };
    case 'COMFORT_GUARD':
      return { why: { key: 'puckNow.whyGuard' }, next: { key: 'puckNow.nextGuard' } };
    default:
      if (day) return { why: smartWhy(), next: planNext() };
      return {
        why: t.nudge ? { key: 'puckNow.whyNudge' } : late ? { key: 'puckNow.whyLate' } : { key: 'puckNow.whyNormal', params: own },
        next: planNext(),
      };
  }
}
