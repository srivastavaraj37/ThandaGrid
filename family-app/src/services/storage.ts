import AsyncStorage from '@react-native-async-storage/async-storage';

export const STORAGE_KEYS = {
  telemetry: 'tg.telemetry.v1',
  settings: 'tg.settings.v1',
  plan: 'tg.plan.v1',
  flags: 'tg.flags.v1',
  devices: 'tg.devices.v1',
  activeDeviceId: 'tg.activeDeviceId.v1',
  /** Only used in mock mode. Live sessions come from Firebase Auth. */
  session: 'tg.session.v1',
  gridEvents: 'tg.gridEvents.v1',
  activeGridHelp: 'tg.activeGridHelp.v1',
  /** DISCOM requests already answered (Help or Not tonight), so a request kept in the cloud is not asked again */
  gridAnswered: 'tg.gridAnswered.v1',
  /** whose data is on this phone: another account never starts from it */
  accountUid: 'tg.accountUid.v1',
} as const;

export async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(fallback)) {
      return Array.isArray(parsed) ? (parsed as T) : fallback;
    }
    if (typeof fallback === 'object' && fallback !== null && typeof parsed === 'object' && parsed !== null) {
      return { ...fallback, ...parsed } as T;
    }
    return parsed as T;
  } catch {
    return fallback;
  }
}

export async function writeJson<T>(key: string, value: T): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Offline storage can be unavailable; the in-memory state still works.
  }
}
