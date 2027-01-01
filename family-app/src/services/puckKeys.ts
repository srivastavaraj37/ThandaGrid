/**
 * Pairing keys: each puck gives this phone its key over Bluetooth during setup (firmware 0.9.2+), and the phone
 * signs every command it sends to that puck over Wi-Fi with it. Kept in the app's own private storage; a puck
 * without a key here is still reached through the cloud.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fromHex, hmacSha256Hex } from '@/lib/hmac';
import { lineTopic } from '@/lib/liveLine';
import { lockText } from '@/lib/lockText';

const STORE = 'tg.puckKeys.v1';
let keys: Record<string, string> = {};
let loaded: Promise<void> | null = null;

const norm = (id: string) => id.trim().toLowerCase();

export function loadPuckKeys(): Promise<void> {
  loaded ??= AsyncStorage.getItem(STORE)
    .then((raw) => {
      const data = raw ? (JSON.parse(raw) as unknown) : null;
      if (data && typeof data === 'object') keys = data as Record<string, string>;
    })
    .catch(() => undefined);
  return loaded;
}

export async function savePuckKey(deviceId: string, keyHex: string): Promise<void> {
  if (!/^[0-9a-f]{32}$/.test(keyHex)) return;
  await loadPuckKeys();
  // A key is made by one board at random, so it belongs to one puck. A board that got a new name kept its key under the old name
  // too, and commands for the other puck then went to it.
  const others = Object.entries(keys).filter(([id, key]) => id !== norm(deviceId) && key !== keyHex);
  if (keys[norm(deviceId)] === keyHex && others.length === Object.keys(keys).length - 1) return;
  keys = { ...Object.fromEntries(others), [norm(deviceId)]: keyHex };
  await AsyncStorage.setItem(STORE, JSON.stringify(keys)).catch(() => undefined);
}

/** The keys of this home's pucks, to link a browser with (services/browserLink.ts). */
export async function pairingKeys(deviceIds: string[]): Promise<Record<string, string>> {
  await loadPuckKeys();
  return Object.fromEntries(deviceIds.map(norm).filter((id) => keys[id]).map((id) => [id, keys[id]]));
}

export const hasPuckKey = (deviceId: string) => !!keys[norm(deviceId)];

/** The puck's channel on the live line over port 443; null when this phone is not paired with it. */
export function lineTopicFor(deviceId: string): string | null {
  const key = keys[norm(deviceId)];
  return key ? lineTopic(key) : null;
}

/** A Wi-Fi password only this puck can read; null when this phone is not paired with it. */
export function lockForPuck(deviceId: string, text: string): { n: string; p: string } | null {
  const key = keys[norm(deviceId)];
  if (!key) return null;
  const part = () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
  const n = Date.now().toString(16).padStart(12, '0') + part() + part();
  return { n, p: lockText(key, n, text) };
}

/** Signed bodies for each paired puck, for a link that knows the puck only by its address. */
export function signForAnyPuck(payload: Record<string, unknown>): string[] {
  return Object.keys(keys).map((id) => signForPuck(id, payload)).filter((b): b is string => !!b);
}

/** The request body for the puck's /cmd or /setup: the command with the time, and its signature. null without a key. */
export function signForPuck(deviceId: string, payload: Record<string, unknown>): string | null {
  const key = keys[norm(deviceId)];
  if (!key) return null;
  const c = JSON.stringify({ ...payload, ts: Math.floor(Date.now() / 1000) });
  return JSON.stringify({ c, s: hmacSha256Hex(fromHex(key), c) });
}
