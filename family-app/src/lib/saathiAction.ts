// What Saathi may suggest (checked by the server, web/lib/server/saathi-action.ts). The family taps Yes before
// anything reaches the puck; the card's words come from here, never from the model.

import { formatClock } from '@/lib/format';

export type SaathiAction =
  | { kind: 'set_temp'; setC: number }
  | { kind: 'feel'; dir: 1 | -1 }
  | { kind: 'ac'; on: boolean }
  | { kind: 'plan' }
  | { kind: 'timer'; on: boolean; at?: string; inMinutes?: number }
  | { kind: 'cancel_timer' };

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Only what the server can send; anything else is ignored. */
export function readAction(raw: unknown): SaathiAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  if (a.kind === 'set_temp' && typeof a.setC === 'number' && a.setC >= 18 && a.setC <= 30) return { kind: 'set_temp', setC: Math.round(a.setC) };
  if (a.kind === 'feel' && (a.dir === 1 || a.dir === -1)) return { kind: 'feel', dir: a.dir };
  if (a.kind === 'ac' && typeof a.on === 'boolean') return { kind: 'ac', on: a.on };
  if (a.kind === 'plan') return { kind: 'plan' };
  if (a.kind === 'cancel_timer') return { kind: 'cancel_timer' };
  if (a.kind === 'timer' && typeof a.on === 'boolean') {
    if (typeof a.at === 'string' && HHMM.test(a.at)) return { kind: 'timer', on: a.on, at: a.at };
    if (typeof a.inMinutes === 'number' && a.inMinutes >= 1 && a.inMinutes <= 1440) return { kind: 'timer', on: a.on, inMinutes: Math.round(a.inMinutes) };
  }
  return null;
}

/** Minutes from now until the timer, on the phone's clock: a time already past today means tomorrow. */
export function timerMinutes(action: { at?: string; inMinutes?: number }, now: Date = new Date()): number {
  if (action.inMinutes) return action.inMinutes;
  const [h, m] = (action.at ?? '0:0').split(':').map(Number);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let diff = h * 60 + m - nowMin;
  if (diff <= 0) diff += 24 * 60;
  return diff;
}

/** The clock time a timer will run at, for the card. */
export function timerClock(action: { at?: string; inMinutes?: number }, now: Date = new Date()): string {
  const at = new Date(now.getTime() + timerMinutes(action, now) * 60_000);
  return formatClock(at.getHours() * 60 + at.getMinutes());
}
