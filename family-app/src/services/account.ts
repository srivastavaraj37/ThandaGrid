/**
 * The signed-in family's own data (their pucks, settings, plan and grid help), kept on our server under their
 * sign-in so it is there again after a reinstall or on a new phone. Each call carries the family's sign-in token.
 */
import { apiUrl } from '@/lib/config';
import type { AppSettings, DayPlan, Device, GridEvent } from '@/lib/types';
import { currentIdToken } from './phoneAuth';

export interface AccountData {
  v: 1;
  devices: Device[];
  activeDeviceId: string;
  settings: AppSettings;
  plan: DayPlan;
  gridEvents: GridEvent[];
  setupDone: boolean;
  savedAt: number;
}

const TIMEOUT_MS = 10_000;

async function call(method: 'GET' | 'POST', body?: string): Promise<Response | null> {
  const url = apiUrl('/api/account');
  const token = await currentIdToken().catch(() => null);
  if (!url || !token) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body,
      signal: ctrl.signal,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** ok:false means the server could not be reached; data:null means this account has nothing saved yet. */
export async function fetchAccount(): Promise<{ ok: true; data: AccountData | null } | { ok: false }> {
  const res = await call('GET');
  if (!res || !res.ok) return { ok: false };
  try {
    const body = (await res.json()) as { data?: AccountData | null };
    const data = body.data && typeof body.data === 'object' && Array.isArray(body.data.devices) ? body.data : null;
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}

export async function saveAccount(data: AccountData): Promise<boolean> {
  const res = await call('POST', JSON.stringify(data));
  return !!res && res.ok;
}
