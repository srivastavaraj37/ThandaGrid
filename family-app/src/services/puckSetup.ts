import { PermissionsAndroid, Platform, type Permission } from 'react-native';
import { config } from '@/lib/config';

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
  | 'ssid';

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
let mockBleOverride: boolean | null = null;

export function setMockBleMode(enabled: boolean) {
  mockBleOverride = enabled;
}

function usesMockBle(): boolean {
  return (mockBleOverride ?? config.useMock) || Platform.OS === 'web';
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

/** Accepts thandagrid: URLs, JSON `{ "id": "..." }`, and plain puck IDs. */
export function parsePuckCode(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;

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
    timer = setTimeout(() => fail('notFound'), 15_000);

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

export async function connectPuck(puck: FoundPuck, signal?: AbortSignal): Promise<void> {
  if (usesMockBle()) {
    await delay(900, signal);
    return;
  }

  const manager = await readyManager(signal);
  await manager.stopDeviceScan();
  const device = await manager.connectToDevice(puck.id, { autoConnect: false });
  if (Platform.OS === 'android') {
    await device.requestMTU(256).catch(() => undefined);
  }
  await device.discoverAllServicesAndCharacteristics();
  if (signal?.aborted) throw abortError();
}

async function ensureConnected(manager: BleManager, deviceId: string, signal?: AbortSignal): Promise<void> {
  const connected = await manager.isDeviceConnected(deviceId).catch(() => false);
  if (connected) return;
  const device = await manager.connectToDevice(deviceId, { autoConnect: false });
  if (Platform.OS === 'android') {
    await device.requestMTU(256).catch(() => undefined);
  }
  await device.discoverAllServicesAndCharacteristics();
  if (signal?.aborted) throw abortError();
}

/** Writes one command to the puck and reads its notifications until `handle` returns a result. */
async function exchange<R>(
  deviceId: string,
  payload: Record<string, unknown>,
  handle: (message: Record<string, unknown>) => R | undefined,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<R> {
  const manager = await readyManager(signal);
  await ensureConnected(manager, deviceId, signal);

  return new Promise((resolve, reject) => {
    let finished = false;
    let subscription: Subscription | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let writeTimer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      subscription?.remove();
      if (timer) clearTimeout(timer);
      if (writeTimer) clearTimeout(writeTimer);
      signal?.removeEventListener('abort', onAbort);
    };
    const succeed = (result: R) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(result);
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
    subscription = manager.monitorCharacteristicForDevice(
      deviceId,
      SETUP_SERVICE_UUID,
      SETUP_NOTIFY_UUID,
      (error, characteristic) => {
        if (error) {
          fail(new PuckSetupError(mapBleError(error)));
          return;
        }
        const message = parseMessage(characteristic?.value ?? undefined);
        if (!message) return;
        const result = handle(message);
        if (result !== undefined) succeed(result);
      },
    );

    timer = setTimeout(() => fail(new PuckSetupError('timeout')), timeoutMs);

    // Give Android BLE a brief moment to finish enabling CCCD notifications before writing.
    writeTimer = setTimeout(() => {
      if (finished) return;
      void manager
        .writeCharacteristicWithResponseForDevice(
          deviceId,
          SETUP_SERVICE_UUID,
          SETUP_WRITE_UUID,
          encodeBase64(JSON.stringify(payload)),
        )
        .catch((error: unknown) => fail(new PuckSetupError(mapBleError(error))));
    }, 250);
  });
}

function sendCommandAndWait(
  deviceId: string,
  payload: Record<string, unknown>,
  expectedType: string,
  timeoutMs: number,
  signal?: AbortSignal,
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
  );
}

export async function provisionWifi(
  deviceId: string,
  ssid: string,
  password: string,
  signal?: AbortSignal,
): Promise<void> {
  if (usesMockBle()) {
    await delay(1400, signal);
    // A predictable demo failure keeps the error path testable without hardware.
    if (password.toLowerCase() === 'wrong') throw new PuckSetupError('password');
    return;
  }

  const ack = await sendCommandAndWait(
    deviceId,
    { type: 'wifi', ssid, password },
    'wifi',
    20_000,
    signal,
  );
  if (!ack.ok) {
    throw new PuckSetupError(
      ack.reason === 'password' ? 'password' : ack.reason === 'notfound' ? 'ssid' : 'network',
    );
  }
}

export async function waitForRemote(
  deviceId: string,
  signal?: AbortSignal,
): Promise<string> {
  if (usesMockBle()) {
    await delay(2600, signal);
    return 'DEMO-REMOTE-CODE';
  }

  const manager = await readyManager(signal);

  return new Promise((resolve, reject) => {
    let finished = false;
    let subscription: Subscription | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      subscription?.remove();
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
    subscription = manager.monitorCharacteristicForDevice(
      deviceId,
      SETUP_SERVICE_UUID,
      SETUP_NOTIFY_UUID,
      (error, characteristic) => {
        if (error) {
          fail(new PuckSetupError(mapBleError(error)));
          return;
        }
        if (!characteristic?.value) return;
        const text = decodeBase64(characteristic.value);
        try {
          const parsed = JSON.parse(text) as { type?: unknown; code?: unknown };
          if (parsed.type === 'remote' && typeof parsed.code === 'string' && parsed.code) {
            succeed(parsed.code);
          }
        } catch {
          if (/^REMOTE:/i.test(text) && text.length > 7) succeed(text.slice(7));
        }
      },
    );
    timer = setTimeout(() => fail(new PuckSetupError('timeout')), 25_000);
  });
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

export async function disconnectPuck(deviceId?: string | null): Promise<void> {
  if (!deviceId || usesMockBle() || !managerPromise) return;
  try {
    const manager = await managerPromise;
    await manager.cancelDeviceConnection(deviceId);
  } catch {
    // Cleanup during teardown should never break navigation.
  }
}
