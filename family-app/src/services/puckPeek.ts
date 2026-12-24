/**
 * A quick look at one puck before setup: its last reading kept in the cloud (retained MQTT message). Used when
 * adding a room to see whether the scanned puck is already online on Wi-Fi, and on which network.
 */
import { config } from '@/lib/config';
import { topicId, topics } from '@/lib/thandaContract';
import { readJson, writeJson } from '@/services/storage';

export interface PuckPeek {
  ip: string;
  ssid: string;
  fw: string;
}

const FRESH_S = 180; // a reading older than 3 minutes: not online now

/** Asks the puck itself on this Wi-Fi, at the address it had last time: works even when its cloud link is down. */
async function peekLocal(id: string): Promise<PuckPeek | null> {
  const ip = await readJson<string | null>(`tg.puckIp.${id}`, null);
  if (!ip) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const res = await fetch(`http://${ip}/t`, { signal: ctrl.signal });
    if (!res.ok) return null;
    const t = (await res.json()) as { ip?: unknown; ssid?: unknown; fw?: unknown };
    return { ip, ssid: typeof t.ssid === 'string' ? t.ssid : '', fw: typeof t.fw === 'string' ? t.fw : '' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The first of these pucks that answers directly on this Wi-Fi (used when the family skips the QR code). */
export async function findPuckOnWifi(ids: string[]): Promise<{ id: string; peek: PuckPeek } | null> {
  const seen = new Set<string>();
  for (const raw of ids) {
    const id = topicId(raw);
    if (!raw || seen.has(id)) continue;
    seen.add(id);
    const peek = await peekLocal(id);
    if (peek) return { id: raw, peek };
  }
  return null;
}

/** null when the puck is not online now: asks the puck directly first, then its last reading in the cloud. */
export async function peekPuck(deviceId: string, timeoutMs = 6000): Promise<PuckPeek | null> {
  const id = topicId(deviceId);
  const local = await peekLocal(id);
  if (local) return local;
  if (!config.mqttUrl) return null;
  let client: import('mqtt').MqttClient | null = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mqttMod = require('mqtt/dist/mqtt.esm') as typeof import('mqtt') & { default?: typeof import('mqtt') };
    const connect = mqttMod.connect ?? mqttMod.default?.connect;
    if (!connect) return null;
    const c = connect(config.mqttUrl, {
      username: config.mqttUsername || undefined,
      password: config.mqttPassword || undefined,
      clientId: `tg-peek-${Math.random().toString(16).slice(2, 10)}`,
      clean: true,
      connectTimeout: timeoutMs,
      reconnectPeriod: 0,
      protocolVersion: 4,
      forceNativeWebSocket: true,
      createWebsocket: (url, protocols) => {
        const ws = new WebSocket(url, protocols);
        ws.binaryType = 'arraybuffer';
        return ws as unknown as ReturnType<NonNullable<import('mqtt').IClientOptions['createWebsocket']>>;
      },
    });
    client = c;
    const found = await new Promise<PuckPeek | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), timeoutMs);
      c.on('connect', () => c.subscribe(topics.telemetry(id), { qos: 1 }));
      c.on('error', () => {
        clearTimeout(timer);
        resolve(null);
      });
      c.on('message', (_topic, payload) => {
        try {
          const t = JSON.parse(payload.toString()) as { ts?: unknown; ip?: unknown; ssid?: unknown; fw?: unknown };
          const ts = typeof t.ts === 'number' ? t.ts : 0;
          const fresh = ts > 0 && Math.abs(Date.now() / 1000 - ts) < FRESH_S;
          const ip = typeof t.ip === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(t.ip) && t.ip !== '0.0.0.0' ? t.ip : '';
          clearTimeout(timer);
          resolve(fresh && ip ? { ip, ssid: typeof t.ssid === 'string' ? t.ssid : '', fw: typeof t.fw === 'string' ? t.fw : '' } : null);
        } catch {
          // not a reading: keep waiting until the time is up
        }
      });
    });
    if (found) await writeJson(`tg.puckIp.${id}`, found.ip); // setup over Wi-Fi starts from this address
    return found;
  } catch {
    return null;
  } finally {
    client?.end(true);
  }
}

/** Firmware 0.9.2 and later take signed requests and pair with the AC remote. */
export function firmwareHasPairing(fw: string | undefined): boolean {
  const [maj, min, pat] = String(fw ?? '0').split('.').map((n) => Number(n) || 0);
  return maj > 0 || min > 9 || (min === 9 && pat >= 2);
}
