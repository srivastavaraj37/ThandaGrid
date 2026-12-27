/**
 * The comfort profile the cloud learns from this family's whole history of choices (web/lib/comfort-model.ts).
 * The app fetches it for the active puck and hands it to the puck as a PROFILE command.
 */
import { apiUrl } from '@/lib/config';
import type { CloudProfile } from '@/lib/tg-learn';
import { currentIdToken } from './phoneAuth';

const TIMEOUT_MS = 10_000;

/** null when the server could not be reached; profile null when there are too few choices yet. */
export async function fetchComfortProfile(deviceId: string, room = 0): Promise<{ profile: CloudProfile | null; choices: number } | null> {
  const url = apiUrl(`/api/comfort?deviceId=${encodeURIComponent(deviceId)}&room=${room}`);
  const token = await currentIdToken().catch(() => null);
  if (!url || !token) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal });
    if (!res.ok) return null;
    const body = (await res.json()) as { profile?: CloudProfile | null; choices?: number };
    const p = body.profile;
    const ok =
      !!p && p.v === 2 && typeof p.at === 'number' && typeof p.n === 'number' && Array.isArray(p.w) && p.w.length === 3 &&
      Array.isArray(p.band) && p.band.length === 8 && [...p.w, ...p.band].every((v) => typeof v === 'number');
    return { profile: ok ? p : null, choices: typeof body.choices === 'number' ? body.choices : 0 };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
