import { DEFAULT_CONFIG } from '@/lib/tg-logic';

/**
 * When an accepted DISCOM request changes the AC. The puck acts on it only in the evening window, 6:30 PM to midnight
 * (each home ending within its own spread slot), the same as the comfort rules (tg-logic eventStart / eventEnd).
 *  now:   inside the window, the puck is helping
 *  later: it starts at `at` (today 6:30 PM)
 *  never: the request ends before the window opens, so the AC stays as it is
 */
export type GridHelpTiming = { kind: 'now' } | { kind: 'later'; at: number } | { kind: 'never' };

export function gridHelpTiming(nowMs: number, endsAtMs: number, slotMinutes = DEFAULT_CONFIG.spreadMinutes): GridHelpTiming {
  const d = new Date(nowMs);
  const m = d.getHours() * 60 + d.getMinutes();
  const te = m < 6 * 60 ? m + 24 * 60 : m; // after midnight still counts as the same evening
  if (te >= DEFAULT_CONFIG.eventStart && te < DEFAULT_CONFIG.eventEnd + slotMinutes) return { kind: 'now' };
  const start = new Date(nowMs);
  start.setHours(Math.floor(DEFAULT_CONFIG.eventStart / 60), DEFAULT_CONFIG.eventStart % 60, 0, 0);
  return endsAtMs > start.getTime() ? { kind: 'later', at: start.getTime() } : { kind: 'never' };
}
