import { PermissionsAndroid, Platform, type Permission } from 'react-native';
import { config } from '@/lib/config';
import { topicId } from '@/lib/thandaContract';
import { readJson } from '@/services/storage';
import { loadPuckKeys, savePuckKey, signForAnyPuck } from './puckKeys';
import { toHex } from '@/lib/hmac';
import { BleLinks, keepListening, LinkClosedError, NotAPuckError, type LinkListener, type LinkState } from '@/lib/bleLink';
import { peekPuck } from './puckPeek';
import { getRandomBytes } from 'expo-crypto';


/**
 * The puck currently exposes a Nordic UART-style setup link. If firmware changes,
 * these three UUIDs are the only values that need updating.
 */
export const SETUP_SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const SETUP_WRITE_UUID = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
export const SETUP_NOTIFY_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
export const DEMO_PUCK_CODE = 'DEMO-PUCK';

export type SetupFailureCode =
  | 'permission'
  | 'off'
  | 'unsupported'
  | 'notFound'
  | 'timeout'
  | 'failed'
  | 'password'
  | 'network'
  | 'join'
  | 'ssid'
  /** firmware 0.9.2+: this phone has no pairing key for the puck yet (set up over Bluetooth once) */
  | 'notPaired';

export class PuckSetupError extends Error {
  readonly code: SetupFailureCode;

  constructor(code: SetupFailureCode) {
    super(code);
    this.name = 'PuckSetupError';
    this.code = code;
  }
}

export function setupFailureCode(error: unknown): SetupFailureCode | null {
  return error instanceof PuckSetupError ? error.code : null;
}

export interface FoundPuck {
  id: string;
  name: string;
}

interface SetupAck {
  type: string;
  ok: boolean;
  reason?: string;
}

type BleManager = import('react-native-ble-plx').BleManager;
type Subscription = import('react-native-ble-plx').Subscription;

let managerPromise: Promise<BleManager> | null = null;
/** Simulated setup only in the demo build and in a browser. On a phone, setup always talks to a real puck. */
export function usesMockBle(): boolean {
  return config.useMock || Platform.OS === 'web';
}

async function getManager(): Promise<BleManager> {
  if (!managerPromise) {
    managerPromise = import('react-native-ble-plx').then(
      ({ BleManager }) => new BleManager(),
    );
  }
  return managerPromise;
}

function abortError(): Error {
  const error = new Error('Setup cancelled');
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function isSetupCancelled(error: unknown): boolean {
  return isAbortError(error);
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function mapBleError(error: unknown): SetupFailureCode {
  const code = (error as { errorCode?: number } | null)?.errorCode;
  if (code === 100) return 'unsupported';
  if (code === 101) return 'permission';
  if (code === 102) return 'off';
  return 'failed';
}

/**
 * Android asks the family for Bluetooth access at run time (Nearby devices on Android 12+, location before that).
 * Without it a scan quietly finds nothing, so ask before every scan or connection.
 */
async function ensureBluetoothPermission(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const api = typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10);
  const needed: Permission[] =
    api >= 31
      ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
      : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const result = await PermissionsAndroid.requestMultiple(needed);
  const allGranted = needed.every((p) => result[p] === PermissionsAndroid.RESULTS.GRANTED);
  if (!allGranted) throw new PuckSetupError('permission');
}

async function readyManager(signal?: AbortSignal): Promise<BleManager> {
  if (Platform.OS === 'web') throw new PuckSetupError('unsupported');
  await ensureBluetoothPermission();
  const manager = await getManager();
  if (signal?.aborted) throw abortError();
  const state = await manager.state();
  if (state === 'PoweredOn') return manager;
  if (state === 'PoweredOff') throw new PuckSetupError('off');
  if (state === 'Unauthorized') throw new PuckSetupError('permission');
  if (state === 'Unsupported') throw new PuckSetupError('unsupported');
  throw new PuckSetupError('off');
}

function normaliseId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  try {
    value = decodeURIComponent(value);
  } catch {
    // A literal '%' in an ID is harmless; keep the original text.
  }
  value = value.replace(/^thandagrid:/i, '').replace(/^\/+/, '');
  return /^[A-Za-z0-9_-]{4,64}$/.test(value) ? value.toUpperCase() : null;
}

// The printed sticker: HTTPS://THANDA-GRID.VERCEL.APP/P/<device id>/<Bluetooth MAC, 12 hex>/<setup code>
const STICKER = /\/P\/([A-Za-z0-9_-]{4,64})\/([0-9A-Fa-f]{12})(?:\/[A-Za-z0-9_-]*)?\/?(?:[?#].*)?$/i;

/** The puck's Bluetooth address from its printed QR code (AA:BB:CC:DD:EE:FF), or null when the code has none. */
export function puckMacFromCode(raw: string): string | null {
  const match = STICKER.exec(raw.trim());
  if (!match) return null;
  return (match[2].toUpperCase().match(/.{2}/g) ?? []).join(':');
}

/** Accepts the printed sticker URL, thandagrid: URLs, JSON `{ "id": "..." }`, and plain puck IDs. */
export function parsePuckCode(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;

  const sticker = STICKER.exec(value);
  if (sticker) return normaliseId(sticker[1]);

  const jsonStart = value.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(value.slice(jsonStart)) as {
        id?: unknown;
        deviceId?: unknown;
      };
      const candidate =
        typeof parsed.id === 'string'
          ? parsed.id
          : typeof parsed.deviceId === 'string'
            ? parsed.deviceId
            : null;
      const id = normaliseId(candidate);
      if (id) return id;
    } catch {
      // Not JSON; continue with URL/plain-ID handling.
    }
  }

  try {
    const url = new URL(value);
    if (url.protocol.toLowerCase().startsWith('thandagrid')) {
      const candidate =
        url.searchParams.get('id') ??
        url.searchParams.get('deviceId') ??
        (url.hostname || url.pathname);
      const parts = candidate.split('/').filter(Boolean);
      return normaliseId(parts[parts.length - 1] ?? candidate);
    }
  } catch {
    // Plain IDs are not valid URLs; fall through.
  }

  return normaliseId(value);
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Setup payloads are ASCII JSON, so a small encoder avoids a native base64 dependency. */
function encodeBase64(input: string): string {
  let output = '';
  for (let i = 0; i < input.length; i += 3) {
    const c1 = input.charCodeAt(i);
    const c2 = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
    const c3 = i + 2 < input.length ? input.charCodeAt(i + 2) : 0;
    const block = (c1 << 16) | (c2 << 8) | c3;
    output += BASE64_CHARS[(block >> 18) & 63];
    output += BASE64_CHARS[(block >> 12) & 63];
    output += i + 1 < input.length ? BASE64_CHARS[(block >> 6) & 63] : '=';
    output += i + 2 < input.length ? BASE64_CHARS[block & 63] : '=';
  }
  return output;
}

function decodeBase64(input: string): string {
  const clean = input.replace(/[^A-Za-z0-9+/=]/g, '');
  let output = '';
  for (let i = 0; i < clean.length; i += 4) {
    const b1 = BASE64_CHARS.indexOf(clean[i]);
    const b2 = BASE64_CHARS.indexOf(clean[i + 1]);
    const b3 = BASE64_CHARS.indexOf(clean[i + 2]);
    const b4 = BASE64_CHARS.indexOf(clean[i + 3]);
    if (b1 < 0 || b2 < 0) break;
    const block = (b1 << 18) | (b2 << 12) | ((b3 < 0 ? 0 : b3) << 6) | (b4 < 0 ? 0 : b4);
    output += String.fromCharCode((block >> 16) & 255);
    if (b3 >= 0) output += String.fromCharCode((block >> 8) & 255);
    if (b4 >= 0) output += String.fromCharCode(block & 255);
  }
  return output;
}

function parseMessage(value: string | undefined): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(decodeBase64(value));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function toAck(message: Record<string, unknown>): SetupAck | null {
  if (typeof message.type !== 'string' || typeof message.ok !== 'boolean') return null;
  return {
    type: message.type,
    ok: message.ok,
    reason: typeof message.reason === 'string' ? message.reason : undefined,
  };
}

export async function findPuck(
  expectedId: string | null,
  signal?: AbortSignal,
): Promise<FoundPuck> {
  if (usesMockBle()) {
    await delay(900, signal);
    return { id: expectedId ?? DEMO_PUCK_CODE, name: 'ThandaPuck' };
  }

  const manager = await readyManager(signal);

  // A puck paired in the phone's Bluetooth settings may already be connected to the phone.
  // Use that connection instead of waiting for an advert.
  const alreadyConnected = await manager.connectedDevices([SETUP_SERVICE_UUID]).catch(() => []);
  const linked = alreadyConnected.find((device) =>
    /thanda|puck/i.test(`${device.name ?? ''} ${device.localName ?? ''}`),
  );
  if (linked) return { id: linked.id, name: linked.name ?? linked.localName ?? 'ThandaPuck' };

  return new Promise((resolve, reject) => {
    let finished = false;
    let stateSub: Subscription | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      stateSub?.remove();
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      void manager.stopDeviceScan().catch(() => undefined);
    };
    const fail = (code: SetupFailureCode) => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(new PuckSetupError(code));
    };
    const succeed = (device: FoundPuck) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(device);
    };
    function onAbort() {
      if (finished) return;
      finished = true;
      cleanup();
      reject(abortError());
    }

    signal?.addEventListener('abort', onAbort, { once: true });
    stateSub = manager.onStateChange((state) => {
      if (state !== 'PoweredOn') fail(state === 'PoweredOff' ? 'off' : 'failed');
    }, true);
    timer = setTimeout(() => fail('notFound'), 22_000);

    void manager
      .startDeviceScan([SETUP_SERVICE_UUID], null, (error, device) => {
        if (error) {
          fail(mapBleError(error));
          return;
        }
        if (!device) return;
        const advertised = `${device.name ?? ''} ${device.localName ?? ''}`.trim();
        const nameMatches = /thanda|puck/i.test(advertised);
        const idMatches = Boolean(
          expectedId && advertised.toUpperCase().includes(expectedId.toUpperCase()),
        );
        if (nameMatches || idMatches || !expectedId) {
          succeed({ id: device.id, name: advertised || 'ThandaPuck' });
        }
      })
      .catch((error: unknown) => fail(mapBleError(error)));
  });
}

/** The phone's Bluetooth, as the link needs it. What the link does when something fails is in lib/bleLink.ts. */
const bleLinks = new BleLinks({
  isConnected: async (id) => (await getManager()).isDeviceConnected(id),
  connect: async (id, timeoutMs, fresh) => {
    const device = await (await getManager()).connectToDevice(id, { autoConnect: false, timeout: timeoutMs, ...(fresh ? { refreshGatt: 'OnConnected' as const } : null) });
    if (Platform.OS === 'android') await device.requestMTU(256).catch(() => undefined);
  },
  discover: async (id) => {
    const device = await (await getManager()).discoverAllServicesAndCharacteristicsForDevice(id);
    return (await device.services()).some((service) => service.uuid.toLowerCase() === SETUP_SERVICE_UUID);
  },
  subscribe: (id, onMessage, onError) => {
    let subscription: Subscription | undefined;
    let removed = false;
    void getManager().then((manager) => {
      if (removed) return;
      subscription = manager.monitorCharacteristicForDevice(id, SETUP_SERVICE_UUID, SETUP_NOTIFY_UUID, (error, characteristic) => {
        if (error) {
          onError(new PuckSetupError(mapBleError(error)));
          return;
        }
        const message = parseMessage(characteristic?.value ?? undefined);
        if (!message) return;
        if (message.type === 'status') noteStatus(id, message);
        onMessage(message);
      });
    });
    return {
      remove: () => {
        removed = true;
        subscription?.remove();
      },
    };
  },
  write: async (id, payload) => {
    try {
      await (await getManager()).writeCharacteristicWithResponseForDevice(
        id,
        SETUP_SERVICE_UUID,
        SETUP_WRITE_UUID,
        encodeBase64(JSON.stringify(payload)),
      );
    } catch (error) {
      throw new PuckSetupError(mapBleError(error));
    }
  },
  disconnect: async (id) => {
    await (await getManager()).cancelDeviceConnection(id);
  },
});

/** The puck's own id for each Bluetooth address, and the Wi-Fi link used when Bluetooth cannot be reached. */
const puckIds = new Map<string, string>();
const wifiInstead = new Map<string, string>();

/** Over Bluetooth the puck adds its id and pairing key (firmware 0.9.2+) to its status: kept for Wi-Fi commands. */
function noteStatus(linkId: string, message: Record<string, unknown>) {
  if (typeof message.id === 'string') puckIds.set(linkId, message.id);
  if (typeof message.key === 'string') void savePuckKey(typeof message.id === 'string' ? message.id : linkId, message.key);
}

async function openBluetooth(id: string, signal?: AbortSignal, tries?: number): Promise<void> {
  await readyManager(signal);
  try {
    await bleLinks.open(id, tries);
  } catch (error) {
    if (error instanceof LinkClosedError) throw abortError();
    if (error instanceof NotAPuckError) throw new PuckSetupError('notFound');
    throw error instanceof PuckSetupError ? error : new PuckSetupError(mapBleError(error));
  }
  if (signal?.aborted) throw abortError();
}

/**
 * Connects straight to the Bluetooth address printed in the puck's QR code, with no scan. Resolves null when the
 * puck does not answer at that address, so the caller can look for it by name instead.
 */
export async function connectPuckByMac(mac: string, signal?: AbortSignal): Promise<FoundPuck | null> {
  if (usesMockBle() || Platform.OS !== 'android') return null;
  await readyManager(signal);
  try {
    await openBluetooth(mac, signal, 2);
    wifiInstead.delete(mac);
    const id = puckIds.get(mac);
    return { id: mac, name: id ? `ThandaPuck-${id}` : 'ThandaPuck' };
  } catch (error) {
    if (isAbortError(error)) throw error;
    return null;
  }
}

/**
 * Resolves only when the puck has really answered, so "Connected" on the screen is always true. Gives the id the puck itself says:
 * the phone remembers an old Bluetooth name for a board, and a room was once saved under another puck's id because of it.
 */
export async function connectPuck(puck: FoundPuck, signal?: AbortSignal): Promise<string | null> {
  if (usesMockBle()) {
    await delay(900, signal);
    return null;
  }
  const manager = await readyManager(signal);
  await manager.stopDeviceScan();
  await openBluetooth(puck.id, signal);
  wifiInstead.delete(puck.id);
  return puckIds.get(puck.id) ?? null;
}

/**
 * A puck that is already online has its Bluetooth off. This asks it over Wi-Fi to switch it on (firmware 1.2.1+, it
 * restarts for that), so nobody has to unplug it. Does nothing when the puck cannot be reached or is older.
 */
export async function wakePuckBluetooth(deviceId: string, signal?: AbortSignal): Promise<void> {
  if (usesMockBle() || deviceId === DEMO_PUCK_CODE) return;
  try {
    let link = await puckSetupOverWifi(deviceId);
    if (!link && (await peekPuck(deviceId))) link = await puckSetupOverWifi(deviceId); // its address had changed
    if (!link || signal?.aborted) return;
    await exchange(link, { type: 'bluetooth' }, (message) => (message.type === 'bluetooth' ? true : undefined), 4000, signal);
  } catch {
    // Bluetooth may be on already, or the family plugs the puck in again: the search goes on either way
  }
}

// ---------- setup link: Bluetooth, or the home Wi-Fi when the puck is already online ----------
const WIFI_LINK = 'wifi:';
const WIFI_POLL_MS = 350;
const WIFI_REQUEST_MS = 2500;

type SetupMessage = Record<string, unknown>;

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), WIFI_REQUEST_MS);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

/** The puck answers setup requests at http://<ip>/setup. The app posts a request and collects the answers. */
class WifiSetupLink {
  private seq = -1;
  private listeners = new Set<LinkListener>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ready: Promise<void> | null = null;
  private fails = 0;

  constructor(private readonly ip: string) {}

  private async poll(): Promise<void> {
    const data = (await fetchJson(`http://${this.ip}/setup?after=${Math.max(0, this.seq)}`)) as {
      seq?: unknown;
      msgs?: unknown;
    };
    const seq = typeof data.seq === 'number' ? data.seq : 0;
    // the first answer only marks where we start: older answers belong to an earlier step
    if (this.seq >= 0 && seq > this.seq && Array.isArray(data.msgs)) {
      for (const message of data.msgs) {
        if (!message || typeof message !== 'object') continue;
        for (const listener of [...this.listeners]) listener.onMessage(message as SetupMessage);
      }
    }
    this.seq = seq;
  }

  private loop() {
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.listeners.size === 0) return;
      void this.poll().then(
        () => {
          this.fails = 0;
        },
        () => {
          this.fails++;
          if (this.fails < 6) return;
          this.fails = 0;
          for (const listener of [...this.listeners]) listener.onError(new PuckSetupError('network'));
        },
      ).finally(() => {
        if (this.listeners.size > 0 && !this.timer) this.loop();
      });
    }, WIFI_POLL_MS);
  }

  private start(): Promise<void> {
    if (!this.ready) {
      this.seq = -1;
      this.fails = 0;
      this.ready = this.poll().catch(() => {
        this.ready = null;
        throw new PuckSetupError('network');
      });
    }
    return this.ready;
  }

  monitor(listener: LinkListener): { remove: () => void } {
    this.listeners.add(listener);
    void this.start().then(
      () => {
        if (this.listeners.size > 0 && !this.timer) this.loop();
      },
      (error: unknown) => listener.onError(error),
    );
    return {
      remove: () => {
        this.listeners.delete(listener);
        if (this.listeners.size === 0) {
          if (this.timer) clearTimeout(this.timer);
          this.timer = null;
          this.ready = null;
        }
      },
    };
  }

  async write(payload: SetupMessage): Promise<void> {
    await this.start();
    // firmware 0.9.2+ takes only signed requests; the link knows the puck by its address, so each paired key is
    // tried (a phone usually has one). Older firmware takes the plain request.
    await loadPuckKeys();
    const bodies = [...signForAnyPuck(payload as Record<string, unknown>), JSON.stringify(payload)];
    let refused = false;
    for (const body of bodies) {
      try {
        await fetchJson(`http://${this.ip}/setup`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body });
        return;
      } catch (err) {
        if (err instanceof Error && err.message === '401') {
          refused = true;
          continue;
        }
        if (err instanceof Error && err.message === '400' && refused) continue;
        throw new PuckSetupError('network');
      }
    }
    throw new PuckSetupError(refused ? 'notPaired' : 'network');
  }
}

const wifiLinks = new Map<string, WifiSetupLink>();
function wifiLink(deviceId: string): WifiSetupLink | null {
  if (!deviceId.startsWith(WIFI_LINK)) return null;
  const ip = deviceId.slice(WIFI_LINK.length);
  let link = wifiLinks.get(ip);
  if (!link) {
    link = new WifiSetupLink(ip);
    wifiLinks.set(ip, link);
  }
  return link;
}

/**
 * A puck that is already online can be set up again over Wi-Fi: no Bluetooth and no Wi-Fi step. Returns the link id
 * to use in place of a Bluetooth id, or null when the puck does not answer here (older firmware, another network).
 */
export async function puckSetupOverWifi(deviceId: string): Promise<string | null> {
  if (usesMockBle()) return null;
  const ip = await readJson<string | null>(`tg.puckIp.${topicId(deviceId)}`, null);
  if (!ip || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = (await fetchJson(`http://${ip}/setup`)) as { seq?: unknown };
      if (typeof data.seq === 'number') return `${WIFI_LINK}${ip}`;
    } catch {
      // try once more, then use Bluetooth
    }
  }
  return null;
}

/**
 * Pairs this phone with an online puck using the family's AC remote (firmware 0.9.2+): the puck waits 60 seconds for
 * a press on the remote pointed at it, then hands this phone its key. Needs the phone on the same Wi-Fi as the puck.
 * Resolves with the puck's id when paired; rejects with 'timeout' (no press heard), 'network' or 'failed' (busy).
 */
export async function pairWithRemote(deviceId: string, signal?: AbortSignal): Promise<string> {
  const ip = await readJson<string | null>(`tg.puckIp.${topicId(deviceId)}`, null);
  if (!ip) throw new PuckSetupError('network');
  const nonce = toHex(getRandomBytes(16));
  try {
    await fetchJson(`http://${ip}/pair`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ nonce }) });
  } catch (err) {
    throw new PuckSetupError(err instanceof Error && err.message === '409' ? 'failed' : 'network');
  }
  const until = Date.now() + 62_000;
  while (Date.now() < until) {
    if (signal?.aborted) throw new PuckSetupError('timeout');
    await new Promise((r) => setTimeout(r, 1000));
    try {
      const r = (await fetchJson(`http://${ip}/pair?nonce=${nonce}`)) as { key?: unknown; id?: unknown };
      if (typeof r.key === 'string') {
        const id = typeof r.id === 'string' ? r.id : deviceId;
        await savePuckKey(id, r.key);
        if (id.toLowerCase() !== deviceId.toLowerCase()) await savePuckKey(deviceId, r.key);
        return id;
      }
    } catch (err) {
      if (err instanceof Error && err.message === '410') throw new PuckSetupError('timeout');
      // a missed answer: ask again next second
    }
  }
  throw new PuckSetupError('timeout');
}

/** Firmware 0.9.4+: the puck switches to room n (its own remote signals and learning). Resolves with the room in use. */
export async function setPuckRoom(deviceId: string, room: number, signal?: AbortSignal): Promise<number> {
  if (usesMockBle()) return room;
  return exchange(
    deviceId,
    { type: 'room', room },
    (message): number | undefined => {
      if (message.type !== 'room') return undefined;
      if (message.ok !== true || typeof message.room !== 'number') throw new PuckSetupError('failed');
      return message.room;
    },
    10_000,
    signal,
  );
}

/** Listens to the puck's setup answers on whichever link this id uses. */
async function monitorLink(
  deviceId: string,
  listener: LinkListener,
  signal?: AbortSignal,
  bluetoothOnly = false,
): Promise<{ remove: () => void; write: (payload: SetupMessage) => Promise<void> }> {
  const overWifi = (link: WifiSetupLink) => ({
    remove: link.monitor(listener).remove,
    write: (payload: SetupMessage) => link.write(payload),
  });
  const wifi = wifiLink(deviceId);
  if (wifi) return overWifi(wifi);
  if (!wifiInstead.has(deviceId) || bluetoothOnly) {
    try {
      await openBluetooth(deviceId, signal);
    } catch (error) {
      if (isAbortError(error) || bluetoothOnly) throw error;
      // Bluetooth is gone but the puck may be on this Wi-Fi: carry on there, with everything it already stored
      const id = puckIds.get(deviceId);
      const other = id ? await puckSetupOverWifi(id) : null;
      if (signal?.aborted) throw abortError();
      if (!other) throw error;
      wifiInstead.set(deviceId, other);
    }
  }
  const other = bluetoothOnly ? undefined : wifiInstead.get(deviceId);
  const instead = other ? wifiLink(other) : null;
  if (instead) return overWifi(instead);
  return {
    remove: bleLinks.listen(deviceId, listener).remove,
    write: (payload) => bleLinks.write(deviceId, payload),
  };
}

interface ExchangeOptions {
  /** do not send again after a dropped link: for requests that make the AC beep, or that the caller checks itself */
  once?: boolean;
  /** the puck takes this request only over Bluetooth */
  bluetoothOnly?: boolean;
}

/** Sends one command and waits for the answer. When the link drops meanwhile, connects again and sends it once more. */
async function exchange<R>(
  deviceId: string,
  payload: Record<string, unknown>,
  handle: (message: Record<string, unknown>) => R | undefined,
  timeoutMs: number,
  signal?: AbortSignal,
  options: ExchangeOptions = {},
): Promise<R> {
  let answered = false;
  const noted = (message: Record<string, unknown>) => {
    try {
      return handle(message);
    } catch (error) {
      answered = true; // the puck answered "no": that is a result, not a lost link
      throw error;
    }
  };
  const send = () => exchangeOnce(deviceId, payload, noted, timeoutMs, signal, options.bluetoothOnly);
  try {
    return await send();
  } catch (error) {
    if (isAbortError(error) || answered) throw error;
    const code = setupFailureCode(error);
    if (code === 'timeout') bleLinks.doubt(deviceId);
    if (code !== 'failed' || options.once || signal?.aborted) throw error;
    return send();
  }
}

/** One try of a command: reads the puck's answers until `handle` returns a result. */
async function exchangeOnce<R>(
  deviceId: string,
  payload: Record<string, unknown>,
  handle: (message: Record<string, unknown>) => R | undefined,
  timeoutMs: number,
  signal?: AbortSignal,
  bluetoothOnly = false,
): Promise<R> {
  let link: Awaited<ReturnType<typeof monitorLink>> | undefined;
  let settle: { resolve: (value: R) => void; reject: (error: unknown) => void } | undefined;
  let early: { ok: true; value: R } | { ok: false; error: unknown } | undefined;
  const succeed = (value: R) => (settle ? settle.resolve(value) : (early ??= { ok: true, value }));
  const fail = (error: unknown) => (settle ? settle.reject(error) : (early ??= { ok: false, error }));

  link = await monitorLink(
    deviceId,
    {
      onMessage: (message) => {
        let result: R | undefined;
        try {
          result = handle(message);
        } catch (handleError) {
          fail(handleError);
          return;
        }
        if (result !== undefined) succeed(result);
      },
      onError: fail,
    },
    signal,
    bluetoothOnly,
  );
  const opened = link;

  return new Promise<R>((resolve, reject) => {
    let finished = false;
    const timer = setTimeout(() => settle?.reject(new PuckSetupError('timeout')), timeoutMs);
    const cleanup = () => {
      finished = true;
      opened.remove();
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    function onAbort() {
      settle?.reject(abortError());
    }
    settle = {
      resolve: (value) => {
        if (finished) return;
        cleanup();
        resolve(value);
      },
      reject: (error) => {
        if (finished) return;
        cleanup();
        reject(error);
      },
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();
    else if (early) {
      if (early.ok) settle.resolve(early.value);
      else settle.reject(early.error);
    } else opened.write(payload).catch((error: unknown) => settle?.reject(error));
  });
}

function sendCommandAndWait(
  deviceId: string,
  payload: Record<string, unknown>,
  expectedType: string,
  timeoutMs: number,
  signal?: AbortSignal,
  options?: ExchangeOptions,
): Promise<SetupAck> {
  return exchange(
    deviceId,
    payload,
    (message) => {
      const ack = toAck(message);
      return ack?.type === expectedType ? ack : undefined;
    },
    timeoutMs,
    signal,
    options,
  );
}

/** A Wi-Fi network the puck can see. The puck's radio is 2.4 GHz only, so every listed network can work. */
export interface WifiNetwork {
  ssid: string;
  /** signal strength in dBm, closer to 0 is stronger */
  rssi: number;
  open: boolean;
}

/** Asks the puck to scan for Wi-Fi networks; strongest first. */
export async function scanWifi(deviceId: string, signal?: AbortSignal): Promise<WifiNetwork[]> {
  if (usesMockBle()) {
    await delay(1200, signal);
    return [
      { ssid: 'Demo home Wi-Fi', rssi: -48, open: false },
      { ssid: 'Demo phone hotspot', rssi: -60, open: false },
    ];
  }
  const found: WifiNetwork[] = [];
  return exchange(
    deviceId,
    { type: 'scan' },
    (message) => {
      if (message.type === 'net' && typeof message.ssid === 'string' && message.ssid) {
        if (!found.some((n) => n.ssid === message.ssid)) {
          found.push({
            ssid: message.ssid,
            rssi: typeof message.rssi === 'number' ? message.rssi : -100,
            open: message.open === true,
          });
        }
        return undefined;
      }
      if (message.type === 'scan') return [...found].sort((a, b) => b.rssi - a.rssi);
      return undefined;
    },
    20_000,
    signal,
    { bluetoothOnly: true },
  );
}

export async function provisionWifi(
  deviceId: string,
  ssid: string,
  password: string,
  signal?: AbortSignal,
  hotspot = false,
): Promise<void> {
  if (usesMockBle()) {
    await delay(1400, signal);
    // A predictable demo failure keeps the error path testable without hardware.
    if (password.toLowerCase() === 'wrong') throw new PuckSetupError('password');
    return;
  }

  // Already on this very network: there is nothing to change, so nothing is sent and nothing can fail.
  const onIt = (status: { connected: boolean; ssid: string } | null) => status?.connected === true && status.ssid === ssid;
  if (onIt(await puckWifiStatus(deviceId, signal))) return;

  let ack: SetupAck | null = null;
  for (let attempt = 0; !ack; attempt++) {
    try {
      ack = await sendCommandAndWait(deviceId, { type: 'wifi', ssid, password, hotspot }, 'wifi', 50_000, signal, {
        once: true,
        bluetoothOnly: true,
      });
    } catch (error) {
      const code = setupFailureCode(error);
      if (isAbortError(error) || (code !== 'failed' && code !== 'timeout')) throw error;
      // The answer was lost, for example because the link dropped while the puck joined. It may well have joined:
      // ask it before saying that it failed. While it is still joining it cannot answer yet.
      let status: Awaited<ReturnType<typeof puckWifiStatus>> = null;
      for (let ask = 0; ask < 3 && !status; ask++) status = await puckWifiStatus(deviceId, signal);
      if (onIt(status)) return;
      if (!status || attempt > 0) throw error;
    }
  }
  if (!ack.ok) {
    throw new PuckSetupError(
      ack.reason === 'password'
        ? 'password'
        : ack.reason === 'notfound'
          ? 'ssid'
          : ack.reason === 'join'
            ? 'join'
            : 'network',
    );
  }
}

/**
 * What the puck already has, so setting up again does not repeat a step that is still fine.
 * Returns null when the puck does not answer (older firmware): the normal steps are shown then.
 */
export async function puckWifiStatus(
  deviceId: string,
  signal?: AbortSignal,
): Promise<{ connected: boolean; ssid: string } | null> {
  if (usesMockBle()) return null;
  try {
    return await exchange(
      deviceId,
      { type: 'status' },
      (message) =>
        {
          if (message.type !== 'status') return undefined;
          return { connected: message.wifi === true, ssid: typeof message.ssid === 'string' ? message.ssid : '' };
        },
      3_000,
      signal,
    );
  } catch (statusError) {
    if (isSetupCancelled(statusError)) throw statusError;
    return null;
  }
}

/** Every signal the puck's IR receiver hears during setup: its protocol, and whether the AC brand is supported. */
export type RemoteSignal = { proto: string; known: boolean };

export async function waitForRemote(
  deviceId: string,
  signal?: AbortSignal,
  onSignal?: (heard: RemoteSignal) => void,
): Promise<string> {
  if (usesMockBle()) {
    await delay(2600, signal);
    return 'DEMO-REMOTE-CODE';
  }

  return new Promise((resolve, reject) => {
    let finished = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const link = new AbortController(); // ends the listening together with this step

    const cleanup = () => {
      link.abort();
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const succeed = (code: string) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(code);
    };
    const fail = (error: unknown) => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(error);
    };
    function onAbort() {
      fail(abortError());
    }

    signal?.addEventListener('abort', onAbort, { once: true });
    listenThroughDrops(
      deviceId,
      (parsed) => {
        if (parsed.type === 'ir' && typeof parsed.proto === 'string') {
          onSignal?.({ proto: parsed.proto, known: parsed.known === true });
          // the family is pressing buttons: give them more time
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => fail(new PuckSetupError('timeout')), REMOTE_WAIT_MS);
        } else if (parsed.type === 'remote' && typeof parsed.code === 'string' && parsed.code) {
          succeed(parsed.code);
        }
      },
      link.signal,
      (state) => {
        if (state === 'gone') fail(new PuckSetupError('failed'));
      },
    ).catch((error: unknown) => fail(error));
    timer = setTimeout(() => fail(new PuckSetupError('timeout')), REMOTE_WAIT_MS);
  });
}
const REMOTE_WAIT_MS = 45_000;

/** One step of "Find my AC brand": the puck sends "AC on, 24 C" in one brand's signal. */
export interface BrandTry {
  index: number;
  count: number;
  name: string | null;
  done: boolean;
  /** true: the puck's own receiver saw the signal, so the IR LEDs lit. null: the puck did not check. */
  echo: boolean | null;
}

const MOCK_BRANDS = ['VOLTAS', 'DAIKIN', 'LG', 'SAMSUNG_AC'];

export async function tryAcBrand(deviceId: string, index: number, signal?: AbortSignal): Promise<BrandTry> {
  if (usesMockBle()) {
    await delay(700, signal);
    return {
      index,
      count: MOCK_BRANDS.length,
      name: MOCK_BRANDS[index] ?? null,
      done: index >= MOCK_BRANDS.length,
      echo: null,
    };
  }
  return exchange(
    deviceId,
    { type: 'try', i: index },
    (message) => {
      if (message.type !== 'try') return undefined;
      return {
        index: typeof message.i === 'number' ? message.i : index,
        count: typeof message.count === 'number' ? message.count : 0,
        name: typeof message.name === 'string' ? message.name : null,
        done: message.done === true,
        echo: typeof message.echo === 'boolean' ? message.echo : null,
      };
    },
    10_000,
    signal,
    { once: true },
  );
}

function rememberOnPuck(deviceId: string, payload: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
  return exchange(
    deviceId,
    payload,
    (message) => {
      if (message.type === 'remote' && typeof message.code === 'string' && message.code) return message.code;
      if (message.type === 'rawfail') throw new PuckSetupError('failed');
      return undefined;
    },
    10_000,
    signal,
  );
}

/** The family heard their AC beep: the puck keeps this brand. */
export async function chooseAcBrand(deviceId: string, index: number, signal?: AbortSignal): Promise<string> {
  if (usesMockBle()) {
    await delay(500, signal);
    return MOCK_BRANDS[index] ?? 'DEMO-REMOTE-CODE';
  }
  return rememberOnPuck(deviceId, { type: 'pick', i: index }, signal);
}

/** The puck copies the remote's own signal (the presses it just heard) and plays it back for on and off. */
export async function copyRemoteSignal(deviceId: string, signal?: AbortSignal): Promise<string> {
  if (usesMockBle()) {
    await delay(500, signal);
    return 'COPIED';
  }
  return rememberOnPuck(deviceId, { type: 'useraw' }, signal);
}

/**
 * Teach the puck a remote the library does not know: the puck stores the remote's own signal for power on (slot 1),
 * power off (slot 0) and each temperature (slots 16 to 30), and plays them back.
 */
export type TeachResult =
  /** `odd`: temperatures saved earlier whose signal now differs in length from the others */
  | { ok: true; odd: number[] }
  | { ok: false; why: 'none' | 'unclear' | 'same' | 'storage' | 'slot' };

/** What the puck already has stored when teaching starts (empty unless `keep` was asked). */
export interface TeachStart {
  have: number[];
  on: boolean;
  off: boolean;
}

/** Starts teaching. With `keep` the signals already stored stay, so more temperatures can be added. */
export async function teachStart(deviceId: string, signal?: AbortSignal, keep = false): Promise<TeachStart> {
  if (usesMockBle()) {
    await delay(300, signal);
    return { have: [], on: false, off: false };
  }
  return exchange(
    deviceId,
    { type: 'teachstart', keep },
    (message): TeachStart | undefined => {
      if (message.type !== 'teachstart') return undefined;
      if (message.ok !== true) throw new PuckSetupError('failed');
      return {
        have: Array.isArray(message.have) ? message.have.filter((c): c is number => typeof c === 'number') : [],
        on: message.on === true,
        off: message.off === true,
      };
    },
    10_000,
    signal,
  );
}

/** Stores the last signal the puck heard as this slot. */
export async function teachSlot(deviceId: string, slot: number, signal?: AbortSignal): Promise<TeachResult> {
  if (usesMockBle()) {
    await delay(300, signal);
    return { ok: true, odd: [] };
  }
  return exchange(
    deviceId,
    { type: 'teach', slot },
    (message): TeachResult | undefined => {
      if (message.type !== 'teach' || message.slot !== slot) return undefined;
      if (message.ok === true) {
        const odd = Array.isArray(message.odd) ? message.odd.filter((c): c is number => typeof c === 'number') : [];
        return { ok: true, odd };
      }
      const why = message.why;
      return {
        ok: false,
        why: why === 'none' || why === 'unclear' || why === 'same' || why === 'storage' ? why : 'slot',
      };
    },
    10_000,
    signal,
  );
}

export interface TeachDoneResult {
  code?: string;
  /** Temperatures whose signal differs in length from most of the others: probably not heard cleanly. */
  check?: number[];
}

/** Ends teaching. Without `force` the puck first reports temperatures that look badly heard. */
export async function teachDone(deviceId: string, force: boolean, signal?: AbortSignal): Promise<TeachDoneResult> {
  if (usesMockBle()) {
    await delay(300, signal);
    return { code: 'TAUGHT' };
  }
  return exchange(
    deviceId,
    { type: 'teachdone', force },
    (message): TeachDoneResult | undefined => {
      if (message.type === 'remote' && message.code === 'TAUGHT') return { code: 'TAUGHT' };
      if (message.type === 'teachcheck' && Array.isArray(message.temps)) {
        return { check: message.temps.filter((value): value is number => typeof value === 'number') };
      }
      if (message.type === 'rawfail') throw new PuckSetupError('failed');
      return undefined;
    },
    10_000,
    signal,
  );
}

/** Listens until the signal is aborted. A dropped link is opened again by itself, and `onLink` says so. */
function listenThroughDrops(
  deviceId: string,
  onMessage: (message: SetupMessage) => void,
  signal: AbortSignal,
  onLink?: (state: LinkState) => void,
): Promise<void> {
  return keepListening(
    async (onLost) => {
      const link = await monitorLink(deviceId, { onMessage, onError: onLost }, signal);
      // over Wi-Fi only an answer proves that the puck is there; over Bluetooth opening the link already did
      if ((deviceId.startsWith(WIFI_LINK) || wifiInstead.has(deviceId)) && !(await puckWifiStatus(deviceId, signal))) {
        link.remove();
        throw new PuckSetupError('network');
      }
      return link;
    },
    signal,
    onLink,
  );
}

/** Calls back for every remote signal the puck hears, until the signal is aborted. */
export async function watchRemoteSignals(
  deviceId: string,
  onSignal: (heard: RemoteSignal) => void,
  signal: AbortSignal,
  onLink?: (state: LinkState) => void,
): Promise<void> {
  if (usesMockBle()) return;
  await listenThroughDrops(
    deviceId,
    (parsed) => {
      if (parsed.type === 'ir' && typeof parsed.proto === 'string') onSignal({ proto: parsed.proto, known: parsed.known === true });
    },
    signal,
    onLink,
  );
}

export async function sendTestCommand(deviceId: string, signal?: AbortSignal): Promise<void> {
  if (usesMockBle()) {
    await delay(1200, signal);
    return;
  }

  const ack = await sendCommandAndWait(
    deviceId,
    { type: 'test' },
    'test',
    10_000,
    signal,
    { once: true },
  );
  if (!ack.ok) throw new PuckSetupError('failed');
}

/**
 * The puck names itself "ThandaPuck-<device id>" over Bluetooth (for example ThandaPuck-tgpuck-01).
 * That id is what it uses on MQTT, so it wins over a QR or demo code typed earlier.
 */
export function deviceIdFromBleName(name: string | null | undefined): string | null {
  const match = /ThandaPuck-([A-Za-z0-9_-]{3,40})/i.exec(name ?? '');
  return match ? match[1].toUpperCase() : null;
}

let leaving: Promise<void> | null = null;

/**
 * Setup is finished: says goodbye and lets go. On "bye" the puck switches Bluetooth off at once and goes online
 * (firmware 1.6.0+); without it, it waits up to a minute in case the app still needs it.
 */
export async function disconnectPuck(deviceId?: string | null): Promise<void> {
  if (!deviceId || deviceId.startsWith(WIFI_LINK) || usesMockBle() || !managerPromise) return;
  wifiInstead.delete(deviceId);
  const gone = Promise.race([bleLinks.write(deviceId, { type: 'bye' }).catch(() => undefined), new Promise<void>((r) => setTimeout(r, 1000))]).then(() =>
    bleLinks.close(deviceId),
  );
  leaving = gone;
  await gone;
}

/** Setup was left, by any way: lets go of the puck, so it can switch Bluetooth off and go online. */
export async function releaseBluetooth(): Promise<void> {
  wifiInstead.clear();
  if (usesMockBle() || !managerPromise) return;
  await leaving; // the goodbye goes out first
  await bleLinks.closeAll();
}
