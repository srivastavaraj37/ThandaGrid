/** What this family's own AC did, hour by hour, from our server (web/app/api/savings). Kept while the app is open. */
import { apiUrl } from '@/lib/config';
import type { AcHour } from '@/lib/ownSavings';
import { currentIdToken } from './phoneAuth';

const TIMEOUT_MS = 10_000;
const kept = new Map<string, AcHour[]>();
const keyOf = (puck: string, room: number) => `${puck.toLowerCase()}|${room}`;

/** the last answer for this room, while a new one is on its way */
export const keptHours = (puck: string, room: number): AcHour[] | null => kept.get(keyOf(puck, room)) ?? null;

/** null when the server could not be reached or the family is not signed in */
export async function fetchHours(puck: string, room: number): Promise<AcHour[] | null> {
  const url = apiUrl(`/api/savings?deviceId=${encodeURIComponent(puck)}&room=${room}`);
  const token = await currentIdToken().catch(() => null);
  if (!url || !token) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal });
    if (!res.ok) return null;
    const body = (await res.json()) as { hours?: unknown };
    if (!Array.isArray(body.hours)) return null;
    const hours = body.hours
      .filter((r): r is number[] => Array.isArray(r) && r.length === 6 && r.every((n) => Number.isFinite(n)))
      .map(([at, min, onI, onF, saveI, saveF]) => ({ at, min, onI, onF, saveI, saveF }));
    kept.set(keyOf(puck, room), hours);
    return hours;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
