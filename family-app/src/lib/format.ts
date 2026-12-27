import type { Telemetry } from './types';
import { translate, type Language } from '@/i18n/translate';

const COOL_C = 26;
const WARM_C = 30;

/** 0 = fully cool, 1 = fully warm, linearly blended in between. */
export function warmth(temp: number): number {
  return Math.min(1, Math.max(0, (temp - COOL_C) / (WARM_C - COOL_C)));
}

export function formatTemp(value: number, unit: 'celsius' | 'fahrenheit' = 'celsius'): string {
  return unit === 'fahrenheit' ? String(Math.round(value * 1.8 + 32)) : String(Math.round(value));
}

export function toDisplayTemp(
  celsius: number,
  unit: 'celsius' | 'fahrenheit' = 'celsius',
): number {
  return unit === 'fahrenheit' ? Math.round(celsius * 1.8 + 32) : Math.round(celsius);
}

export function fromDisplayTemp(
  value: number,
  unit: 'celsius' | 'fahrenheit' = 'celsius',
): number {
  return unit === 'fahrenheit' ? Math.round(((value - 32) * 5) / 9) : value;
}

export function formatAgo(ts: number, now: number, language: Language = 'english'): string {
  const minutes = Math.max(0, Math.floor((now - ts) / 60_000));
  if (minutes < 1) return translate(language, 'time.justNow');
  if (minutes === 1) return translate(language, 'time.minAgo');
  if (minutes < 60) return translate(language, 'time.minsAgo', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours === 1) return translate(language, 'time.hourAgo');
  return translate(language, 'time.hoursAgo', { count: hours });
}

export function formatCountdown(until: number, now: number, language: Language = 'english'): string {
  const minutes = Math.max(0, Math.ceil((until - now) / 60_000));
  if (minutes < 1) return translate(language, 'time.endingNow');
  if (minutes < 60) return translate(language, 'time.minLeft', { count: minutes });
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (rest === 0) {
    return hours === 1
      ? translate(language, 'time.hourLeft')
      : translate(language, 'time.hoursLeft', { count: hours });
  }
  return translate(language, 'time.hmLeft', { hours, mins: rest });
}

/** Minutes since midnight to a calm, sentence-case clock label. */
export function formatClock(minutes: number, short = false): string {
  const value = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(value / 60);
  const minute = value % 60;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const time = minute === 0 ? String(hour12) : `${hour12}:${String(minute).padStart(2, '0')}`;
  if (short && minute === 0) return time;
  return `${time} ${hour24 < 12 ? 'AM' : 'PM'}`;
}

/** Quiet status. One thought per line. */
export function statusLine(
  t: Telemetry,
  now: number,
  language: Language = 'english',
  unit: 'celsius' | 'fahrenheit' = 'celsius',
): string {
  const boosting = t.overrideUntil !== null && t.overrideUntil > now;
  const displaySet = toDisplayTemp(t.setTemp, unit);
  const unitLabel = unit === 'fahrenheit' ? '°F' : '°C';
  if (!t.acOn) {
    return t.temp >= 30
      ? translate(language, 'home.statusOffWarm')
      : translate(language, 'home.statusOffComfort');
  }
  // With a real or demo puck, say what the comfort rules are doing right now.
  if (t.puckMode) {
    const p = { temp: displaySet, unit: unitLabel };
    switch (t.puckMode) {
      case 'PEAK':
        return translate(language, 'home.statusPeak', { ...p, until: formatClock(23 * 60 + (t.slot ?? 0)) });
      case 'PRE_COOL':
        return translate(language, 'home.statusPreCool', p);
      case 'EVENT':
        return translate(language, 'home.statusEvent', { ...p, until: formatClock((24 * 60 + (t.slot ?? 0)) % (24 * 60)) });
      case 'COMFORT_GUARD':
        return translate(language, 'home.statusGuard', p);
      case 'USER_HOLD':
        if (t.pendingSet !== undefined) {
          return translate(language, 'home.statusHoldPending', { temp: toDisplayTemp(t.pendingSet, unit), unit: unitLabel });
        }
        return boosting
          ? `${translate(language, 'home.statusHold', p)} ${formatCountdown(t.overrideUntil!, now, language)}.`
          : translate(language, 'home.statusHold', p);
      case 'COOL_FAST':
        return translate(language, 'home.statusFast', { temp: toDisplayTemp(t.wish ?? 24, unit), unit: unitLabel });
      case 'NORMAL':
        return translate(language, t.temp > t.setTemp + 1 ? 'home.statusCooling' : 'home.statusNormal', p);
    }
  }
  if (boosting) {
    return translate(language, 'home.statusBoosting', {
      countdown: formatCountdown(t.overrideUntil!, now, language),
    });
  }
  if (t.temp >= 29.5) {
    return translate(language, 'home.statusCoolingToward', { temp: displaySet, unit: unitLabel });
  }
  return translate(language, 'home.statusSavingPower', { temp: displaySet, unit: unitLabel });
}

export function isPeakHour(now: number): boolean {
  const hour = new Date(now).getHours();
  return hour >= 19 && hour < 23;
}
