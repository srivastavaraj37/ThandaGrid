/** Linking a browser to this home: the phone gives its pairing keys, the browser waits for them (lib/linkBox.ts). */
import { apiUrl } from '@/lib/config';
import { accountMark, lockKeys, openKeys, parseLink, type LinkCode } from '@/lib/linkBox';
import { currentIdToken, currentPhoneUser } from './phoneAuth';
import { pairingKeys, savePuckKey } from './puckKeys';

export type LinkResult = 'done' | 'notCode' | 'noKey' | 'otherAccount' | 'network';

async function call(path: string, body?: object): Promise<Response | null> {
  const url = apiUrl(path);
  const token = await currentIdToken().catch(() => null);
  if (!url || !token) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    return await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
      cache: 'no-store',
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The phone's side: what was scanned, and this home's pucks. */
export async function linkBrowser(scanned: string, puckIds: string[]): Promise<LinkResult> {
  const code = parseLink(scanned);
  if (!code) return 'notCode';
  const uid = currentPhoneUser()?.uid;
  if (!uid || accountMark(uid) !== code.account) return 'otherAccount';
  const keys = await pairingKeys(puckIds);
  if (Object.keys(keys).length === 0) return 'noKey';
  const part = () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
  const box = lockKeys(code.secret, Date.now().toString(16) + part() + part(), keys);
  const res = await call('/api/link', { id: code.id, box });
  return res?.ok ? 'done' : 'network';
}

/** The browser's side: a new code for the signed-in account. */
export function newLinkCode(): LinkCode | null {
  const uid = currentPhoneUser()?.uid;
  if (!uid) return null;
  const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
  return { id: hex(8), secret: hex(16), account: accountMark(uid) };
}

/** True when the phone has answered this code and its keys are saved here. */
export async function takeLink(code: LinkCode): Promise<boolean> {
  const res = await call(`/api/link?id=${code.id}`);
  if (!res?.ok) return false;
  const { box } = (await res.json().catch(() => ({}))) as { box?: string | null };
  const keys = box ? openKeys(code.secret, box) : null;
  if (!keys) return false;
  for (const [id, key] of Object.entries(keys)) await savePuckKey(id, key);
  return Object.keys(keys).length > 0;
}
