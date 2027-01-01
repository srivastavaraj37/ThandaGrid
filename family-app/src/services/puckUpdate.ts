/** Is there a newer program for this puck? (web/app/api/firmware). The puck downloads and checks it itself. */
import { apiUrl } from '@/lib/config';

export interface PuckOffer {
  /** null: nothing is offered to this puck */
  v: string | null;
  notes: { en?: string; hi?: string; ta?: string };
}

export const versionParts = (v: string) => v.split('.').map((n) => Number(n) || 0);
export function newerVersion(offered: string, running: string): boolean {
  const [a, b] = [versionParts(offered), versionParts(running)];
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}

/** null when the website could not be asked */
export async function fetchOffer(puck: string): Promise<PuckOffer | null> {
  const url = apiUrl(`/api/firmware?device=${encodeURIComponent(puck)}`);
  if (!url) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const body = res.ok ? ((await res.json()) as { v?: unknown; notes?: PuckOffer['notes'] }) : null;
    if (!body) return null;
    return typeof body.v === 'string' && /^\d+\.\d+\.\d+$/.test(body.v) ? { v: body.v, notes: body.notes ?? {} } : { v: null, notes: {} };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
