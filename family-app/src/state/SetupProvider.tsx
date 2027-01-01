import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { AcInfo } from '@/lib/ownSavings';

interface SetupValues {
  deviceId: string | null;
  bleDeviceId: string | null;
  /** Bluetooth address from the printed QR code, when it has one. */
  bleMac: string | null;
  wifiSsid: string | null;
  /** Kept in memory only; never persisted to AsyncStorage. */
  wifiPassword: string | null;
  remoteCode: string | null;
  testPassed: boolean;
  usedDemo: boolean;
  /** opened from Add room: a puck that already has rooms gets a new room number before its remote is taught */
  addingRoom: boolean;
  /** the room number on the puck this setup teaches (null = not chosen yet) */
  room: number | null;
  /** what they told about the AC; null = skipped */
  ac: AcInfo | null;
}

interface SetupContextValue extends SetupValues {
  setDevice: (id: string, mac?: string | null) => void;
  setConnection: (id: string) => void;
  setWifi: (ssid: string, password: string) => void;
  setRemote: (code: string) => void;
  setTestPassed: (passed: boolean) => void;
  markDemo: () => void;
  markAddingRoom: () => void;
  setRoom: (room: number) => void;
  setAc: (ac: AcInfo | null) => void;
}

const INITIAL: SetupValues = {
  deviceId: null,
  bleDeviceId: null,
  bleMac: null,
  wifiSsid: null,
  wifiPassword: null,
  remoteCode: null,
  testPassed: false,
  usedDemo: false,
  addingRoom: false,
  room: null,
  ac: null,
};

const SetupContext = createContext<SetupContextValue | null>(null);

/** Per-setup session state. Dropping the screen unmounts it, so credentials do not linger. */
export function SetupProvider({ children }: { children: ReactNode }) {
  const [values, setValues] = useState<SetupValues>(INITIAL);

  const setDevice = useCallback(
    (id: string, mac?: string | null) =>
      setValues((v) => ({ ...v, deviceId: id, bleMac: mac === undefined ? v.bleMac : mac })),
    [],
  );
  const setConnection = useCallback(
    (id: string) => setValues((v) => ({ ...v, bleDeviceId: id })),
    [],
  );
  const setWifi = useCallback(
    (ssid: string, password: string) =>
      setValues((v) => ({ ...v, wifiSsid: ssid, wifiPassword: password })),
    [],
  );
  const setRemote = useCallback(
    (code: string) => setValues((v) => ({ ...v, remoteCode: code })),
    [],
  );
  const setTestPassed = useCallback(
    (passed: boolean) => setValues((v) => ({ ...v, testPassed: passed })),
    [],
  );
  const markDemo = useCallback(() => setValues((v) => ({ ...v, usedDemo: true })), []);
  const markAddingRoom = useCallback(() => setValues((v) => ({ ...v, addingRoom: true })), []);
  const setRoom = useCallback((room: number) => setValues((v) => ({ ...v, room })), []);
  const setAc = useCallback((ac: AcInfo | null) => setValues((v) => ({ ...v, ac })), []);

  const value = useMemo<SetupContextValue>(
    () => ({
      ...values,
      setDevice,
      setConnection,
      setWifi,
      setRemote,
      setTestPassed,
      markDemo,
      markAddingRoom,
      setRoom,
      setAc,
    }),
    [values, setDevice, setConnection, setWifi, setRemote, setTestPassed, markDemo, markAddingRoom, setRoom, setAc],
  );

  return <SetupContext.Provider value={value}>{children}</SetupContext.Provider>;
}

export function useSetup(): SetupContextValue {
  const value = useContext(SetupContext);
  if (!value) throw new Error('useSetup must be used inside <SetupProvider>');
  return value;
}
