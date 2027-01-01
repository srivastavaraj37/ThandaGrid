// The family's timers. The puck keeps them (firmware 1.7.3+: up to 8, each works once); the app only adds and removes.

export const MAX_TIMERS = 8;

export interface AcTimer {
  /** ms */
  at: number;
  on: boolean;
}
/** one switch as it was asked for: at a clock time, or after some minutes */
export interface TimerStep {
  on: boolean;
  at?: string;
  inMinutes?: number;
}

const DAY = 24 * 60;
const MINUTE = 60_000;

/** Minutes from now until the timer, on the phone's clock: a time already past today means tomorrow. */
export function timerMinutes(step: { at?: string; inMinutes?: number }, now: Date = new Date()): number {
  if (step.inMinutes) return step.inMinutes;
  const [h, m] = (step.at ?? '0:0').split(':').map(Number);
  const diff = h * 60 + m - (now.getHours() * 60 + now.getMinutes());
  return diff <= 0 ? diff + DAY : diff;
}

/** When each switch happens. An "off" right after an "on" belongs to it: at 6, "on from 5 to 7" is both tomorrow. */
export function timerTimes(steps: readonly TimerStep[], now: Date = new Date()): AcTimer[] {
  const minute = Math.floor(now.getTime() / MINUTE) * MINUTE;
  const out: AcTimer[] = [];
  steps.forEach((step, i) => {
    let at = minute + timerMinutes(step, now) * MINUTE;
    const before = out[i - 1];
    if (!step.on && before?.on && at <= before.at) at += DAY * MINUTE;
    out.push({ at, on: step.on });
  });
  return out;
}

/** The list as the puck sends it: [unix seconds, 1 = on, 0 = off]. undefined = this puck keeps only one. */
export function readTimers(raw: unknown): AcTimer[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((x): x is [number, number] => Array.isArray(x) && typeof x[0] === 'number' && x[0] > 0)
    .map(([at, on]) => ({ at: at * 1000, on: on === 1 }));
}

/** All timers still to come, the next one first. An older puck knows one. */
export function timersOf(t: { timers?: AcTimer[]; timerAt?: number; timerOn?: boolean }, now: number): AcTimer[] {
  const all = t.timers ?? (t.timerAt ? [{ at: t.timerAt, on: t.timerOn === true }] : []);
  return all.filter((x) => x.at > now - MINUTE).sort((a, b) => a.at - b.at);
}

/** The timers set for these clock times ("05:00"), for taking them off again. "On from 5 to 7" goes as a whole. */
export function timersAt(list: readonly AcTimer[], times: readonly string[]): AcTimer[] {
  const named = (ms?: number) => {
    if (ms === undefined) return false;
    const d = new Date(ms);
    return times.includes(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  };
  const gone = timerRows(list).filter((r) => named(r.on) || named(r.off));
  return list.filter((x) => gone.some((r) => x.at === r.on || x.at === r.off));
}

/** The list with new ones added, like the puck does it: the same time again is the newer choice. null = no room. */
export function withTimers(have: readonly AcTimer[], more: readonly AcTimer[]): AcTimer[] | null {
  const all = [...have.filter((x) => !more.some((m) => m.at === x.at)), ...more].sort((a, b) => a.at - b.at);
  return all.length > MAX_TIMERS ? null : all;
}

export interface TimerRow {
  on?: number;
  off?: number;
}
/** For the list on Home: an "on" and the "off" right after it are one line. */
export function timerRows(list: readonly AcTimer[]): TimerRow[] {
  const rows: TimerRow[] = [];
  for (const x of list) {
    const last = rows[rows.length - 1];
    if (!x.on && last?.on !== undefined && last.off === undefined) last.off = x.at;
    else rows.push(x.on ? { on: x.at } : { off: x.at });
  }
  return rows;
}
