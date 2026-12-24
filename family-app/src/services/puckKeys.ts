/**
 * Pairing keys: each puck gives this phone its key over Bluetooth during setup (firmware 0.9.2+), and the phone
 * signs every command it sends to that puck over Wi-Fi with it. Kept in the app's own private storage; a puck
 * without a key here is still reached through the cloud.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fromHex, hmacSha256Hex } from '@/lib/hmac';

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
  if (keys[norm(deviceId)] === keyHex) return;
  keys = { ...keys, [norm(deviceId)]: keyHex };
  await AsyncStorage.setItem(STORE, JSON.stringify(keys)).catch(() => undefined);
}

export const hasPuckKey = (deviceId: string) => !!keys[norm(deviceId)];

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
