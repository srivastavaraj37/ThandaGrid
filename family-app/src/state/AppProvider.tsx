import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { apiUrl, config } from '@/lib/config';
import { puckOf, roomId, roomOf, roomToFollow, samePuck } from '@/lib/rooms';
import { gridHelpTiming } from '@/lib/gridWindow';
import { HOLD_MS, PUCK_START_GRACE_MS, RETRY_GRACE_MS, type FamilyRequest, usesLocalSession, withFamilyRequest } from '@/lib/liveState';
import { FEEDER_ID } from '@/lib/thandaContract';
import type {
  ActiveGridHelp,
  AppSettings,
  ConnectionState,
  PuckLink,
  DailyStat,
  DayPlan,
  Device,
  GridEvent,
  PuckNetwork,
  Telemetry,
} from '@/lib/types';
import type { AcTimer } from '@/lib/timers';
import type { DrMessage, PuckCmd } from '@/lib/thandaContract';
import {
  createMockGridRequest,
  DEMO_NETWORKS,
  GRID_REQUEST_MESSAGE,
  INITIAL_TELEMETRY,
  MOCK_DAILY_STATS,
  MOCK_DAY_PLAN,
  MOCK_DEVICE,
  MOCK_DEVICES,
  MOCK_GRID_EVENTS,
  MOCK_TELEMETRY_BY_DEVICE,
} from '@/data/mock';
import { translate } from '@/i18n/translate';
import { hasPuckKey, lockForPuck } from '@/services/puckKeys';
import { createPuckTransport, type PuckTransport, type PuckVersionNote } from '@/services/puckTransport';
import { STORAGE_KEYS, readJson, writeJson } from '@/services/storage';
import type { AcInfo } from '@/lib/ownSavings';
import { fetchAccount, saveAccount, type AccountData } from '@/services/account';
import { nativePhoneAuth, signOutPhone, watchPhoneUser } from '@/services/phoneAuth';
import { fetchComfortProfile } from '@/services/comfort';
import {
  listenForGridRequests,
  notifyGridRequest,
  registerForPushNotifications,
} from '@/services/notifications';
import { formatClock } from '@/lib/format';
import { DEFAULT_CONFIG } from '@/lib/tg-logic';

const DEFAULT_SETTINGS: AppSettings = {
  language: 'english',
  talkStyle: 'mix',
  unit: 'celsius',
  notifications: true,
  mockMode: config.useMock,
  theme: 'light',
};

interface Flags {
  welcomeDone: boolean;
  setupDone: boolean;
}

interface AppContextValue {
  isReady: boolean;
  isAuthenticated: boolean;
  device: Device;
  devices: Device[];
  telemetry: Telemetry;
  telemetryByDevice: Record<string, Telemetry>;
  connection: ConnectionState;
  /** how the real puck is reached now: direct Wi-Fi or the cloud; null while it is not reached */
  puckLink: PuckLink | null;
  connectionError: string | null;
  /** when the puck last came online (phone clock); null while it is not online */
  onlineSince: number | null;
  /** the puck's IR receiver last heard a remote: when, which protocol, and whether that AC brand is supported */
  irHeard: { proto: string; known: boolean; at: number } | null;
  /** when the family's last command never reached the puck (0: it did) */
  missedAt: number;
  /** until when the puck is expected to be starting up (after setup or a Wi-Fi change) */
  puckStartingUntil: number | null;
  /** the puck was just set up or given new Wi-Fi: it is starting, not offline */
  notePuckStarting: () => void;
  /** connect to the puck again (does not open setup) */
  retryConnection: () => void;
  /** the signed-in family's saved data: being fetched, in use, or not reachable just now */
  accountState: 'idle' | 'loading' | 'ready' | 'failed';
  /** goes up when signing in brought a set-up home back (so setup is skipped) */
  accountRestored: number;
  settings: AppSettings;
  plan: DayPlan;
  flags: Flags;
  dailyStats: DailyStat[];
  gridEvents: GridEvent[];
  totalCredits: number;
  pendingGridEvent: GridEvent | null;
  activeGridHelp: ActiveGridHelp | null;
  /** after a phone sign-in (pass the uid) or a demo/local sign-in (no argument) */
  signIn: (uid?: string) => void;
  signOut: () => void;
  /** "Try the demo puck": simulated puck, no account; goes straight to Home */
  startDemo: () => void;
  selectDevice: (id: string) => void;
  /** names a room; `onPuck` (from Add room) adds room n of that puck as a new entry */
  renameDevice: (id: string, room: string, onPuck?: { puck: string; room: number }) => void;
  /** what the family told about the room's AC (for their own saving) */
  setRoomAc: (id: string, ac: AcInfo) => void;
  removeDevice: (id: string) => void;
  /** the puck downloads this version and changes over (firmware 1.8.0+) */
  updatePuck: (version: string) => void;
  setPower: (on: boolean) => void;
  setSetTemp: (celsius: number) => void;
  /** TEST mode: start, change or end a fast day on the real AC (see Settings) */
  runTest: (patch: { on: boolean; minute?: number; speed?: number; roomC?: number; event?: boolean }) => void;
  /** ends the family's 2-hour choice now: the puck follows the plan again at once */
  backToPlan: () => void;
  /** "Too cold" (1) or "Too warm" (-1): 1 C now, no 2-hour hold, and the puck learns this family's taste */
  feelFeedback: (dir: 1 | -1) => void;
  /** the family's timers, kept by the puck: added to the ones already set (an older puck keeps only the first) */
  addTimers: (list: AcTimer[]) => void;
  /** these (ms), or all of them */
  cancelTimer: (at?: number[]) => void;
  /** forget what the puck learned about this family */
  resetLearning: () => void;
  /** a baby or an older person sleeps in the room in use (firmware 1.7.0+): the plan stays at 26 C or below */
  setCare: (on: boolean) => void;
  /** the Wi-Fi networks saved on the puck (firmware 1.5.0+): its next readings carry the list */
  wifiList: () => void;
  /** false when it cannot be sent now, or this phone is not paired with the puck */
  wifiAdd: (name: string, password: string, home: boolean) => boolean;
  wifiForget: (name: string) => void;
  /** an online puck switches its Bluetooth setup on (firmware 1.5.1+), wherever the phone is */
  wakeBluetooth: () => void;
  wifiKind: (name: string, home: boolean) => void;
  /** the puck goes to this saved network now (firmware 1.5.7+) */
  wifiUse: (name: string) => void;
  /** the AC's own fan: the family's choice, and the extra signals of a taught remote */
  fanCommand: (cmd: Extract<PuckCmd, { type: 'FAN' | 'FAN_TEACH' | 'FAN_SAVE' }>) => void;
  triggerGridRequest: () => void;
  respondToGrid: (id: string, accept: boolean) => void;
  completeActiveGridHelp: () => void;
  completeWelcome: () => void;
  completeSetup: () => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  updatePlan: (patch: Partial<DayPlan>) => void;
}

const SAMPLE_IDS = new Set([...MOCK_DEVICES.map((d) => d.id), 'DEMO-PUCK']);
/** live mode before any puck was set up */
/** Grid help raised by the demo (real DISCOM requests have other ids, for example dr-...). */
const isSampleEvent = (id: string) => id.startsWith('grid-');
const NO_DEVICE: Device = { id: 'none', name: 'ThandaPuck', room: 'Home', online: false, firmwareVersion: '-' };

const AppContext = createContext<AppContextValue | null>(null);

/** What the app sends on its own: when one of these is lost it is simply asked again, the family is not told. */
const OWN_WORK = new Set(['PROFILE', 'PROFILE_CLEAR', 'ROOM', 'TIME', 'DR', 'FAN_TEACH', 'WIFI_LIST', 'WIFI_ADD', 'WIFI_FORGET', 'WIFI_KIND', 'WIFI_USE', 'BLUETOOTH']);

export function AppProvider({ children }: { children: ReactNode }) {
  const [isReady, setReady] = useState(false);
  // live sessions come from phone sign-in (native Firebase); demo and web use a local session
  const [authReady, setAuthReady] = useState(config.useMock || !nativePhoneAuth);
  const [phoneUid, setPhoneUid] = useState<string | null>(null);
  const [allDevices, setDevices] = useState<Device[]>(MOCK_DEVICES);
  const [activeDeviceId, setActiveDeviceId] = useState<string>(MOCK_DEVICES[0].id);
  const [telemetryByDevice, setTelemetryByDevice] =
    useState<Record<string, Telemetry>>(MOCK_TELEMETRY_BY_DEVICE);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [puckLink, setPuckLink] = useState<PuckLink | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [onlineSince, setOnlineSince] = useState<number | null>(null);
  const onlineSinceRef = useRef<number | null>(null);
  const [irHeard, setIrHeard] = useState<{ proto: string; known: boolean; at: number } | null>(null);
  const irHeardKeyRef = useRef('');
  const [missedAt, setMissedAt] = useState(0);
  const [puckStartingUntil, setPuckStartingUntil] = useState<number | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  // whose saved data was fetched last, and how that went (set only when the server has answered)
  const [accountLoad, setAccountLoad] = useState<{ uid: string; state: 'ready' | 'failed' } | null>(null);
  const [accountRestored, setAccountRestored] = useState(0);
  // the Demo puck keeps its own list of networks; a real puck's list only ever comes from the puck
  const demoNetsRef = useRef(DEMO_NETWORKS);
  const notePuckStarting = useCallback(() => setPuckStartingUntil(Date.now() + PUCK_START_GRACE_MS), []);
  const retryConnection = useCallback(() => {
    // look for it for a while before saying offline again: the cloud still remembers "offline" for some seconds
    setPuckStartingUntil((until) => Math.max(until ?? 0, Date.now() + RETRY_GRACE_MS));
    setRetryKey((k) => k + 1);
  }, []);

  // Back in front after a while: the next reading is a few seconds away, so the grace for it starts again
  // (the last reading stays on screen meanwhile instead of a "Connecting" or "No reading" screen).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || onlineSinceRef.current === null) return;
      onlineSinceRef.current = Date.now();
      setOnlineSince(onlineSinceRef.current);
    });
    return () => sub.remove();
  }, []);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [plan, setPlan] = useState<DayPlan>(MOCK_DAY_PLAN);
  const [flags, setFlags] = useState<Flags>({ welcomeDone: false, setupDone: false });
  // A first-time user always starts at Welcome. In mock mode the demo session
  // is remembered after they sign in; live sessions come from Firebase Auth.
  const [session, setSession] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [dailyStats] = useState<DailyStat[]>(config.useMock ? MOCK_DAILY_STATS : []);
  const [allGridEvents, setGridEvents] = useState<GridEvent[]>(MOCK_GRID_EVENTS);
  const [pendingGridEvent, setPendingGridEvent] = useState<GridEvent | null>(null);
  const completeRef = useRef<(running: string | null) => void>(() => {});
  const [anyGridHelp, setActiveGridHelp] = useState<ActiveGridHelp | null>(null);
  const transportRef = useRef<PuckTransport | null>(null);
  const drRef = useRef<DrMessage | null>(null);
  const answeredRef = useRef(new Set<string>());
  const requestedRef = useRef<FamilyRequest | null>(null);
  const lastReadingRef = useRef<{ id: string; reading: Telemetry } | null>(null); // as the puck sent it, without any choice still on its way
  const [puckRoom, setPuckRoom] = useState<{ puck: string; room: number } | null>(null);   // the room a puck said it is using
  const connectionRef = useRef<ConnectionState>(connection);

  useEffect(() => {
    connectionRef.current = connection;
  }, [connection]);

  // Live mode lists only pucks that were really set up; the demo puck of the live app lists only sample rooms,
  // so simulated and real readings never share a room. (The demo build keeps everything in one list.)
  const devices = useMemo(() => {
    if (config.useMock) return allDevices;
    if (settings.mockMode) return MOCK_DEVICES;
    return allDevices.filter((d) => !SAMPLE_IDS.has(d.id));
  }, [allDevices, settings.mockMode]);
  // the same for grid help: sample history and credits never count for a real home
  const gridEvents = useMemo(
    () => (config.useMock ? allGridEvents : allGridEvents.filter((e) => isSampleEvent(e.id) === settings.mockMode)),
    [allGridEvents, settings.mockMode],
  );
  const activeGridHelp =
    anyGridHelp && (config.useMock || isSampleEvent(anyGridHelp.eventId) === settings.mockMode) ? anyGridHelp : null;
  const device = useMemo(
    () => devices.find((d) => d.id === activeDeviceId) ?? devices[0] ?? (settings.mockMode ? MOCK_DEVICE : NO_DEVICE),
    [devices, activeDeviceId, settings.mockMode],
  );

  // what a puck without a working sensor says about itself, until its next reading
  const [versionNotes, setVersionNotes] = useState<Record<string, PuckVersionNote>>({});
  const baseTelemetry = telemetryByDevice[device.id] ?? INITIAL_TELEMETRY;
  const versionNote = versionNotes[device.id];
  const puckRoomNow = puckRoom && samePuck(puckRoom.puck, puckOf(device)) ? puckRoom.room : undefined;   // never another puck's room
  const telemetry = useMemo(() => (versionNote ? { ...baseTelemetry, ...versionNote } : baseTelemetry), [baseTelemetry, versionNote]);
  const telemetryRef = useRef(telemetry);

  useEffect(() => {
    telemetryRef.current = telemetry;
  }, [telemetry]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [
        cachedTelemetry,
        cachedSettings,
        cachedPlan,
        cachedFlags,
        cachedDevices,
        cachedActiveId,
        cachedGridEvents,
        cachedActiveGridHelp,
        cachedSession,
        cachedAnswered,
      ] = await Promise.all([
        readJson<Telemetry & { of?: string }>(STORAGE_KEYS.telemetry, INITIAL_TELEMETRY),
        readJson<AppSettings>(STORAGE_KEYS.settings, DEFAULT_SETTINGS),
        readJson<DayPlan>(STORAGE_KEYS.plan, MOCK_DAY_PLAN),
        readJson<Flags>(STORAGE_KEYS.flags, { welcomeDone: false, setupDone: false }),
        readJson<Device[]>(STORAGE_KEYS.devices, MOCK_DEVICES),
        readJson<string>(STORAGE_KEYS.activeDeviceId, MOCK_DEVICES[0].id),
        readJson<GridEvent[]>(STORAGE_KEYS.gridEvents, MOCK_GRID_EVENTS),
        readJson<ActiveGridHelp | null>(STORAGE_KEYS.activeGridHelp, null),
        readJson<boolean>(STORAGE_KEYS.session, false),
        readJson<string[]>(STORAGE_KEYS.gridAnswered, []),
      ]);
      if (!alive) return;
      const validDevices = cachedDevices.length > 0 ? cachedDevices : MOCK_DEVICES;
      const resolvedId = validDevices.some((d) => d.id === cachedActiveId)
        ? cachedActiveId
        : (validDevices.find((d) => !SAMPLE_IDS.has(d.id)) ?? validDevices[0]).id;
      setDevices(validDevices);
      setActiveDeviceId(resolvedId);
      setTelemetryByDevice((prev) => ({
        ...prev,
        // one reading is kept: it belongs to the room it came from, never to another one
        [resolvedId]: config.useMock || cachedTelemetry.of === resolvedId ? cachedTelemetry : INITIAL_TELEMETRY,
      }));
      setSettings({
        ...DEFAULT_SETTINGS,
        ...cachedSettings,
        // When live mode is configured via env, start in live MQTT/BLE mode rather than stale cached mock mode.
        mockMode: config.useMock || Platform.OS === 'web' ? cachedSettings.mockMode : false,
      });
      setPlan(cachedPlan);
      // the live app was closed inside the demo: its "setup done" does not count for a real home
      const demoSetup = Platform.OS !== 'web' && !config.useMock && nativePhoneAuth && cachedSettings.mockMode && !validDevices.some((d) => !SAMPLE_IDS.has(d.id));
      const startFlags = demoSetup ? { ...cachedFlags, setupDone: false } : cachedFlags;
      setFlags(startFlags);
      if (demoSetup) {
        void writeJson(STORAGE_KEYS.flags, startFlags);
        void writeJson(STORAGE_KEYS.settings, { ...DEFAULT_SETTINGS, ...cachedSettings, mockMode: false });
      }
      setGridEvents(cachedGridEvents);
      setActiveGridHelp(cachedActiveGridHelp);
      // before the cloud link starts: a request the family already answered is never asked again
      if (Array.isArray(cachedAnswered)) for (const answered of cachedAnswered) answeredRef.current.add(answered);
      if (cachedActiveGridHelp?.eventId) answeredRef.current.add(cachedActiveGridHelp.eventId);   // already helping
      // Demo (and the web copy) remember a local sign-in; the live app signs in with the phone number.
      if (usesLocalSession(config.useMock, nativePhoneAuth, cachedSettings.mockMode)) setSession(cachedSession === true);
      setReady(true);
    })();
    // fires straight away with the current user, then on every sign-in and sign-out
    const stopAuth = watchPhoneUser((user) => {
      setPhoneUid(user?.uid ?? null);
      setUserId(user?.uid ?? null);
      setAuthReady(true);
    });
    return () => {
      alive = false;
      stopAuth();
    };
  }, []);

  // The family's own data lives under their sign-in. Signing in brings it back; every later change is saved.
  const accountSavedRef = useRef('');
  // a browser follows the room the puck is in (roomToFollow); the family's own choice stays in the account
  const pickedHereRef = useRef(false);
  const accountRoomRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isReady || !userId || !nativePhoneAuth || settings.mockMode) return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | null = null;
    (async () => {
      const lastUid = await readJson<string | null>(STORAGE_KEYS.accountUid, null);
      if (!alive) return;
      if (lastUid !== null && lastUid !== userId) {
        // another family signed in on this phone: nothing of the last account stays
        setDevices(MOCK_DEVICES);
        void writeJson(STORAGE_KEYS.devices, MOCK_DEVICES);
        setTelemetryByDevice(MOCK_TELEMETRY_BY_DEVICE);
        void writeJson(STORAGE_KEYS.telemetry, INITIAL_TELEMETRY);
        setGridEvents(MOCK_GRID_EVENTS);
        void writeJson(STORAGE_KEYS.gridEvents, MOCK_GRID_EVENTS);
        setPlan(MOCK_DAY_PLAN);
        void writeJson(STORAGE_KEYS.plan, MOCK_DAY_PLAN);
        setFlags((f) => {
          const next = { ...f, setupDone: false };
          void writeJson(STORAGE_KEYS.flags, next);
          return next;
        });
      }
      void writeJson(STORAGE_KEYS.accountUid, userId);
      const load = async () => {
        const res = await fetchAccount();
        if (!alive) return;
        if (!res.ok) {
          // no internet just now: the phone's own copy stays in use, and nothing is saved over the account
          setAccountLoad({ uid: userId, state: 'failed' });
          retry = setTimeout(() => void load(), Platform.OS === 'web' ? 5000 : 20_000); // in a browser there is no own copy to show meanwhile
          return;
        }
        const remote = res.data;
        if (remote) {
          accountSavedRef.current = JSON.stringify({ ...remote, savedAt: 0 });
          const pucks = remote.devices.filter((d) => !SAMPLE_IDS.has(d.id));
          if (pucks.length > 0) {
            setDevices(pucks);
            void writeJson(STORAGE_KEYS.devices, pucks);
            const active = pucks.some((d) => d.id === remote.activeDeviceId) ? remote.activeDeviceId : pucks[0].id;
            setActiveDeviceId(active);
            void writeJson(STORAGE_KEYS.activeDeviceId, active);
          }
          if (remote.settings) {
            setSettings((prev) => {
              const next = { ...prev, ...remote.settings, mockMode: prev.mockMode };
              void writeJson(STORAGE_KEYS.settings, next);
              return next;
            });
          }
          if (remote.plan) {
            const nextPlan = { ...MOCK_DAY_PLAN, ...remote.plan };
            setPlan(nextPlan);
            void writeJson(STORAGE_KEYS.plan, nextPlan);
          }
          if (Array.isArray(remote.gridEvents) && remote.gridEvents.length > 0) {
            setGridEvents(remote.gridEvents);
            void writeJson(STORAGE_KEYS.gridEvents, remote.gridEvents);
          }
          if (remote.setupDone && pucks.length > 0) {
            setFlags((f) => {
              if (f.setupDone) return f;
              const next = { ...f, setupDone: true };
              void writeJson(STORAGE_KEYS.flags, next);
              setAccountRestored((n) => n + 1);
              return next;
            });
          }
        }
        setAccountLoad({ uid: userId, state: 'ready' });
      };
      await load();
    })();
    return () => {
      alive = false;
      if (retry) clearTimeout(retry);
    };
  }, [isReady, userId, settings.mockMode]);

  const accountState: 'idle' | 'loading' | 'ready' | 'failed' =
    !isReady || !userId || !nativePhoneAuth || settings.mockMode ? 'idle' : accountLoad?.uid === userId ? accountLoad.state : 'loading';

  // Saved a moment after any change, and only once the account's own copy has been read (so an empty phone
  // never overwrites it). Sample rooms and sample grid help are never saved.
  useEffect(() => {
    if (accountState !== 'ready' || !userId || settings.mockMode) return;
    const data: AccountData = {
      v: 1,
      devices: allDevices.filter((d) => !SAMPLE_IDS.has(d.id)),
      activeDeviceId: accountRoomRef.current ?? activeDeviceId,
      settings: { ...settings, mockMode: false },
      plan,
      gridEvents: allGridEvents.filter((e) => !isSampleEvent(e.id)).slice(0, 100),
      setupDone: flags.setupDone,
      savedAt: 0,
    };
    const key = JSON.stringify(data);
    if (key === accountSavedRef.current) return;
    const timer = setTimeout(() => {
      void saveAccount({ ...data, savedAt: Date.now() }).then((ok) => {
        if (ok) accountSavedRef.current = key;
      });
    }, 1500);
    return () => clearTimeout(timer);
  }, [accountState, userId, allDevices, activeDeviceId, settings, plan, allGridEvents, flags.setupDone]);

  useEffect(() => {
    if (!isReady) return;
    const targetId = device.id;
    const puck = puckOf(device);
    // the demo puck never starts from a real reading
    const cached = telemetryByDevice[targetId];
    const initial = cached && !cached.live ? cached : INITIAL_TELEMETRY;
    requestedRef.current = null;
    const transport = createPuckTransport(settings.mockMode);
    transportRef.current = transport;
    transport.start(
      puck,
      {
        // the sensor is silent: the last reading stays as old as it is, only its timers are new
        onTimers: (timers, room) => {
          if (room !== undefined) setPuckRoom((prev) => (prev?.puck === puck && prev.room === room ? prev : { puck, room }));
          const last = lastReadingRef.current;
          if (last?.id !== targetId || (room !== undefined && room !== roomOf(device))) return;
          lastReadingRef.current = { id: targetId, reading: { ...last.reading, timers } };
          telemetryRef.current = { ...telemetryRef.current, timers };
          setTelemetryByDevice((prev) => (prev[targetId] ? { ...prev, [targetId]: { ...prev[targetId], timers } } : prev));
        },
        onVersion: (note) => setVersionNotes((prev) => ({ ...prev, [targetId]: note })),
        onTelemetry: (incoming) => {
          setVersionNotes((prev) => {
            if (!prev[targetId]) return prev;
            const { [targetId]: _old, ...rest } = prev;
            return rest;
          });
          // The puck applies a choice on its next minute step, and may hold the AC signal back for up to 5 minutes.
          // the same reading can come over both links: show each remote press once
          if (incoming.irHeard) {
            const key = `${incoming.ts}-${incoming.irHeard.proto}`;
            if (key !== irHeardKeyRef.current) {
              irHeardKeyRef.current = key;
              setIrHeard({ ...incoming.irHeard, at: Date.now() });
            }
          }
          // One puck, many rooms: a reading from the room the puck is still on belongs to that room, not this one.
          // It is not shown here; the puck is asked to switch (below) and its next reading is this room's own.
          // The website copy often knows the puck as one room only: then its saved reading is simply this puck's.
          const onlyRoom = incoming.saved && devices.filter((d) => samePuck(puckOf(d), puck)).length < 2;
          if (incoming.room !== undefined && !onlyRoom) setPuckRoom((prev) => (prev?.puck === puck && prev.room === incoming.room ? prev : { puck, room: incoming.room! }));
          if (incoming.room !== undefined && !onlyRoom && incoming.room !== roomOf(device)) {
            const there =
              Platform.OS === 'web' && !settings.mockMode
                ? roomToFollow(devices, device, incoming.room, pickedHereRef.current && hasPuckKey(puck))
                : null;
            if (there) {
              accountRoomRef.current ??= device.id;
              setActiveDeviceId(there);
            }
            return;
          }
          lastReadingRef.current = { id: targetId, reading: incoming };
          const { next, done } = withFamilyRequest(incoming, requestedRef.current, Date.now());
          if (done) requestedRef.current = null;
          if (settings.mockMode) next.nets = demoNetsRef.current;
          telemetryRef.current = next;
          setTelemetryByDevice((prev) => ({ ...prev, [targetId]: next }));
          // keep the last real reading: demo values are not saved over it
          if (config.useMock || next.live) void writeJson(STORAGE_KEYS.telemetry, { ...next, of: targetId });
        },
        onConnection: (state, err) => {
          setConnection(state);
          const since = state === 'online' ? (onlineSinceRef.current ?? Date.now()) : null;
          if (since !== onlineSinceRef.current) {
            onlineSinceRef.current = since;
            setOnlineSince(since);
          }
          if (state === 'online') {
            setConnectionError(null);
          } else if (err !== undefined) {
            setConnectionError(err);
          }
        },
        onLink: setPuckLink,
        onGridRequest: (dr) => {
          drRef.current = dr;
          const live = !!dr && dr.active && Date.now() < dr.end * 1000;
          // the DISCOM ended the request the family accepted, or replaced it: it moves to the history
          if (dr) completeRef.current(live ? `dr-${dr.start}` : null);
          if (!live) {
            setPendingGridEvent(null);
            return;
          }
          const id = `dr-${dr.start}`;
          if (answeredRef.current.has(id)) return;
          setPendingGridEvent({
            id,
            title: 'Grid help',
            message: GRID_REQUEST_MESSAGE,
            createdAt: dr.start * 1000,
            status: 'pending',
            credits: 0,
            durationMinutes: Math.max(1, Math.round((dr.end - dr.start) / 60)),
          });
        },
      },
      { initialTelemetry: initial, online: device.online },
    );
    return () => {
      transport.stop();
      transportRef.current = null;
      setPuckLink(null);
    };
    // Restart transport only when ready state, active device, mockMode changes, or the family taps Try again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, device.id, device.online, settings.mockMode, retryKey]);

  /**
   * Sends one command to the puck. The screen updates at once with `optimistic`, and the puck's next telemetry
   * confirms it. Nothing is sent, and nothing changes on screen, while a live puck is offline.
   */
  const command = useCallback(
    (cmd: PuckCmd, optimistic: Partial<Telemetry> = {}, request?: Omit<FamilyRequest, 'at'>) => {
      if (!settings.mockMode && connectionRef.current !== 'online') return;
      if (!OWN_WORK.has(cmd.type)) setMissedAt(0);
      const req: FamilyRequest | null = request ? { ...request, at: Date.now(), confirmed: false } : null;
      if (req) requestedRef.current = req;
      // not delivered: the next reading shows what the puck is really doing
      const notSent = () => {
        if (req && requestedRef.current === req) {
          requestedRef.current = null;
          // the choice did not arrive: what the puck last said is shown again, never "Running" for an AC that is off
          const last = lastReadingRef.current;
          if (last?.id === device.id) {
            telemetryRef.current = last.reading;
            setTelemetryByDevice((prev) => ({ ...prev, [device.id]: last.reading }));
          }
        }
        if (!OWN_WORK.has(cmd.type)) setMissedAt(Date.now());
      };
      // nothing to show at once (a room switch): the screen is not touched, so no other room's reading lands here
      if (Object.keys(optimistic).length > 0) {
        const next: Telemetry = { ...telemetryRef.current, ...optimistic };
        telemetryRef.current = next;
        const show = () => setTelemetryByDevice((prev) => ({ ...prev, [device.id]: next }));
        // on and off change most of Home: drawing that must not hold up the switch under the finger
        if (cmd.type === 'AC') startTransition(show);
        else show();
      }
      transportRef.current?.command(puckOf(device), cmd).then((sent) => {
        if (sent === false) notSent();
        else if (req) req.confirmed = true;
      }, notSent);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [device.id, settings.mockMode],
  );

  const demoNets = useCallback(
    (change: (nets: PuckNetwork[]) => PuckNetwork[]): Partial<Telemetry> => {
      if (!settings.mockMode) return {};
      demoNetsRef.current = change(demoNetsRef.current);
      return { nets: demoNetsRef.current };
    },
    [settings.mockMode],
  );

  // Cloud comfort profile: once the puck is online, fetch what the cloud learned from this family's history and
  // hand it to the puck (at most every 6 hours; the puck ignores a profile it already has). Switched off in
  // Settings, the puck is told to stop using it and goes back to its own learning alone.
  const profileSyncRef = useRef<{ device: string; at: number } | null>(null);
  useEffect(() => {
    if (settings.mockMode || connection !== 'online' || !userId || !nativePhoneAuth) return;
    if (settings.cloudComfort === false) {
      // newer pucks also stop sharing with the model of all homes; told once each time the app meets the puck
      if (telemetryRef.current.profAt || (telemetryRef.current.ota && profileSyncRef.current?.device !== `${device.id} off`)) {
        profileSyncRef.current = { device: `${device.id} off`, at: Date.now() };
        command({ type: 'PROFILE_CLEAR' }, { profAt: undefined, profN: undefined });
      }
      return;
    }
    // each room has its own cloud profile; it is handed over only while the puck uses this room, so it is kept there
    if (puckRoomNow !== roomOf(device)) return;
    const last = profileSyncRef.current;
    if (last && last.device === device.id && Date.now() - last.at < 6 * 3600_000) return;
    profileSyncRef.current = { device: device.id, at: Date.now() };
    const forDevice = device.id;
    void fetchComfortProfile(puckOf(device), roomOf(device)).then((r) => {
      if (!r) {
        profileSyncRef.current = null; // server not reached: try again next time the puck comes online
        return;
      }
      if (forDevice !== device.id || connectionRef.current !== 'online') return;
      if (r.profile) command({ type: 'PROFILE', ...r.profile });
      if (telemetryRef.current.ota) command({ type: 'START', ...(r.start ?? {}) });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, device.id, settings.mockMode, settings.cloudComfort, userId, command, puckRoomNow]);

  // A puck that cannot reach the internet time (some hotspots) gets it from this phone, in a signed request.
  const puckNoClock = telemetryByDevice[device.id]?.puckClock === false;
  useEffect(() => {
    if (settings.mockMode || connection !== 'online' || !puckNoClock) return;
    const ask = () => command({ type: 'TIME' });
    const first = setTimeout(ask, 300);
    const again = setInterval(ask, 5000);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
  }, [connection, puckNoClock, settings.mockMode, command]);

  // One puck, many rooms: when the family picks a room, the puck switches to that room's remote and learning.
  // Asked again every 3 s until the puck reports this room: right after a room switch the new link is not up yet,
  // so the first ask can be lost.
  const liveRoom = puckRoomNow;
  useEffect(() => {
    if (settings.mockMode || connection !== 'online' || liveRoom === undefined) return;
    const want = roomOf(device);
    if (liveRoom === want) return;
    const ask = () => command({ type: 'ROOM', room: want });
    const first = setTimeout(ask, 500);
    const again = setInterval(ask, 3000);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, device.id, liveRoom, settings.mockMode, command]);

  const selectDevice = useCallback((id: string) => {
    pickedHereRef.current = true;
    accountRoomRef.current = null;
    setActiveDeviceId(id);
    void writeJson(STORAGE_KEYS.activeDeviceId, id);
  }, []);

  const renameDevice = useCallback(
    (puckOrRoomId: string, room: string, onPuck?: { puck: string; room: number }) => {
      const trimmed = room.trim();
      if (!trimmed) return;
      const id = onPuck ? roomId(onPuck.puck, onPuck.room) : puckOrRoomId;
      // Setup can finish with a freshly scanned puck, not just a seeded demo device.
      const exists = allDevices.some((d) => d.id === id);
      const next = exists
        ? allDevices.map((d) => (d.id === id ? { ...d, room: trimmed } : d))
        : [
            {
              id,
              name: 'ThandaPuck',
              room: trimmed,
              online: true,
              firmwareVersion: '1.0.0',
              ...(onPuck && onPuck.room > 0 ? { puckId: onPuck.puck, puckRoom: onPuck.room } : {}),
            },
            ...allDevices,
          ];
      setDevices(next);
      void writeJson(STORAGE_KEYS.devices, next);
      if (!exists) {
        setActiveDeviceId(id);
        void writeJson(STORAGE_KEYS.activeDeviceId, id);
      }
    },
    [allDevices],
  );

  const setRoomAc = useCallback((id: string, ac: AcInfo) => {
    setDevices((prev) => {
      const next = prev.map((d) => (d.id === id ? { ...d, ac } : d));
      void writeJson(STORAGE_KEYS.devices, next);
      return next;
    });
  }, []);

  const removeDevice = useCallback(
    (id: string) => {
      setDevices((prev) => {
        if (prev.length <= 1) return prev;
        const next = prev.filter((d) => d.id !== id);
        void writeJson(STORAGE_KEYS.devices, next);
        if (activeDeviceId === id && next[0]) {
          setActiveDeviceId(next[0].id);
          void writeJson(STORAGE_KEYS.activeDeviceId, next[0].id);
        }
        return next;
      });
    },
    [activeDeviceId],
  );

  /** Finishes the accepted request. With `running`, only when that is not the request still running. */
  const completeActiveGridHelp = useCallback((running?: string | null) => {
    setActiveGridHelp((current) => {
      if (!current || current.eventId === running) return current;
      const durationMinutes = Math.max(
        1,
        Math.round((Math.min(Date.now(), current.endsAt) - current.startedAt) / 60_000),
      );
      const completed: GridEvent = {
        id: current.eventId,
        title: 'Grid help',
        message: GRID_REQUEST_MESSAGE,
        createdAt: current.startedAt,
        status: 'accepted',
        credits: current.credits,
        durationMinutes,
      };
      setGridEvents((prev) => {
        const next = [completed, ...prev.filter((e) => e.id !== completed.id)];
        void writeJson(STORAGE_KEYS.gridEvents, next);
        return next;
      });
      void writeJson(STORAGE_KEYS.activeGridHelp, null);
      return null;
    });
  }, []);

  useEffect(() => {
    completeRef.current = completeActiveGridHelp;
  }, [completeActiveGridHelp]);

  useEffect(() => {
    if (!activeGridHelp) return;
    const remaining = Math.max(0, activeGridHelp.endsAt - Date.now());
    const timer = setTimeout(() => completeActiveGridHelp(), remaining);
    return () => clearTimeout(timer);
  }, [activeGridHelp, completeActiveGridHelp]);

  const triggerGridRequest = useCallback(() => {
    const event = createMockGridRequest();
    setPendingGridEvent(event);
    if (settings.notifications) {
      void notifyGridRequest(
        event,
        translate(settings.language, 'placeholders.gridRequestsTitle'),
        translate(settings.language, 'gridAsk.message'),
      );
    }
  }, [settings.notifications, settings.language]);

  const totalCredits = useMemo(
    () =>
      gridEvents
        .filter((event) => event.status === 'accepted')
        .reduce((sum, event) => sum + event.credits, 0),
    [gridEvents],
  );

  /** Live app only: the demo is over, and setup counts as done only if a real puck was set up. */
  const leaveDemo = useCallback(() => {
    if (config.useMock || !nativePhoneAuth || !settings.mockMode) return;
    setSettings((prev) => {
      const next = { ...prev, mockMode: false };
      void writeJson(STORAGE_KEYS.settings, next);
      return next;
    });
    const hasPuck = allDevices.some((d) => !SAMPLE_IDS.has(d.id));
    setFlags((prev) => {
      const next = { ...prev, setupDone: hasPuck };
      void writeJson(STORAGE_KEYS.flags, next);
      return next;
    });
  }, [settings.mockMode, allDevices]);

  const value = useMemo<AppContextValue>(
    () => ({
      isReady: isReady && authReady,
      isAuthenticated: usesLocalSession(config.useMock, nativePhoneAuth, settings.mockMode) ? session : Boolean(phoneUid),
      device,
      devices,
      telemetry,
      telemetryByDevice,
      connection,
      puckLink,
      connectionError,
      onlineSince,
      irHeard,
      missedAt,
      puckStartingUntil,
      notePuckStarting,
      retryConnection,
      accountState,
      accountRestored,
      settings,
      plan,
      flags,
      dailyStats,
      gridEvents,
      totalCredits,
      pendingGridEvent,
      activeGridHelp,
      signIn: (uid?: string) => {
        if (uid) {
          setPhoneUid(uid);
          setUserId(uid);
          // a real account never continues in the demo someone tried before signing in
          leaveDemo();
          return;
        }
        setSession(true);
        if (usesLocalSession(config.useMock, nativePhoneAuth, settings.mockMode)) void writeJson(STORAGE_KEYS.session, true);
      },
      signOut: () => {
        setSession(false);
        setPhoneUid(null);
        void writeJson(STORAGE_KEYS.session, false);
        void signOutPhone().catch(() => undefined);
        leaveDemo();
      },
      startDemo: () => {
        setSettings((prev) => {
          const next = { ...prev, mockMode: true };
          void writeJson(STORAGE_KEYS.settings, next);
          return next;
        });
        setSession(true);
        void writeJson(STORAGE_KEYS.session, true);
        setFlags((f) => {
          const next = { ...f, welcomeDone: true, setupDone: true };
          void writeJson(STORAGE_KEYS.flags, next);
          return next;
        });
      },
      selectDevice,
      renameDevice,
      setRoomAc,
      removeDevice,
      updatePuck: (version) => command({ type: 'UPDATE', v: version }),
      setPower: (on) => command({ type: 'AC', on }, { acOn: on, puckMode: on ? 'USER_HOLD' : 'OFF', overrideUntil: null, pendingSet: undefined }, { acOn: on }),
      runTest: (patch) => command({ type: 'TEST', ...patch }),
      feelFeedback: (dir) => {
        // the puck decides the new setting within its limits: the next reading shows it, nothing is guessed here
        requestedRef.current = null;
        command({ type: 'FEEDBACK', dir }, { overrideUntil: null });
      },
      resetLearning: () => command({ type: 'LEARN_RESET' }),
      setCare: (on) => command({ type: 'CARE', on }, { care: on }),
      wifiList: () => command({ type: 'WIFI_LIST' }, demoNets((nets) => nets)),
      wifiAdd: (name, password, home) => {
        if (settings.mockMode) {
          command({ type: 'WIFI_LIST' }, demoNets((nets) => [...nets, { name, home, inUse: false, wrongPassword: false }]));
          return true;
        }
        const locked = lockForPuck(puckOf(device), password);
        if (!locked || connectionRef.current !== 'online') return false;
        command({ type: 'WIFI_ADD', ssid: name, home, ...locked });
        return true;
      },
      wakeBluetooth: () => {
        if (!settings.mockMode) command({ type: 'BLUETOOTH' });
      },
      wifiForget: (name) => command({ type: 'WIFI_FORGET', ssid: name }, demoNets((nets) => nets.filter((n) => n.name !== name))),
      wifiKind: (name, home) => 
        command({ type: 'WIFI_KIND', ssid: name, home }, demoNets((nets) => nets.map((n) => (n.name === name ? { ...n, home } : n)))),
      wifiUse: (name) =>
        command({ type: 'WIFI_USE', ssid: name }, demoNets((nets) => nets.map((n) => ({ ...n, inUse: n.name === name })))),
      fanCommand: (cmd) => command(cmd),
      addTimers: (list) =>
        command(
          telemetryRef.current.timers
            ? { type: 'TIMER', list: list.map((x) => [Math.round(x.at / 1000), x.on ? 1 : 0]) }
            : { type: 'TIMER', inMin: Math.max(1, Math.round((list[0].at - Date.now()) / 60_000)), on: list[0].on },
        ),
      cancelTimer: (at) => command(at && telemetryRef.current.timers ? { type: 'TIMER_CANCEL', at: at.map((x) => Math.round(x / 1000)) } : { type: 'TIMER_CANCEL' }),
      backToPlan: () => {
        // what the plan sets is decided by the puck: the next reading shows it, nothing is guessed here
        requestedRef.current = null;   // a temperature chosen just before must not hide the plan's reading
        command({ type: 'PLAN' }, { overrideUntil: null });
      },
      // Choosing a temperature is the family's own choice: the puck keeps it for 2 hours, like their remote.
      // 16 to 20 °C in a warm room means "cool me fast": the puck decides which it is, its next reading says so.
      setSetTemp: (celsius) => {
        const setC = Math.min(30, Math.max(16, Math.round(celsius)));
        command(
          { type: 'SET', setC },
          { pendingSet: setC, acOn: true, overrideUntil: setC <= DEFAULT_CONFIG.fastMax ? null : Date.now() + HOLD_MS, puckMode: 'USER_HOLD' },
          { setC, acOn: true },
        );
      },
      triggerGridRequest,
      respondToGrid: (id, accept) => {
        const event = pendingGridEvent;
        setPendingGridEvent(null);
        answeredRef.current.add(id);
        void writeJson(STORAGE_KEYS.gridAnswered, [...answeredRef.current].slice(-20));
        // the website copy is not a paired phone: the puck would not take its answer, so nothing is sent or shown as helping
        if (Platform.OS === 'web' && !settings.mockMode) return;
        // The puck does the rest: 3 °C above their own temperature (27 °C at most) from 6:30 PM to midnight.
        // shown as helping at once only inside the evening window; outside it the puck waits (home says until when)
        const dr0 = drRef.current;
        const helpingNow = accept && (!dr0 || gridHelpTiming(Date.now(), dr0.end * 1000, telemetry.slot).kind === 'now');
        command({ type: 'EVENT_REPLY', accept }, helpingNow ? { puckMode: 'EVENT' } : {});
        if (accept) {
          const dr = drRef.current;
          const end = new Date();
          if (dr && `dr-${dr.start}` === id) {
            end.setTime(dr.end * 1000);
          } else {
            end.setHours(Math.floor(plan.peakEnd / 60), plan.peakEnd % 60, 0, 0);
            if (end.getTime() <= Date.now()) end.setDate(end.getDate() + 1);
          }
          const nextActive: ActiveGridHelp = {
            eventId: event?.id ?? id,
            startedAt: Date.now(),
            endsAt: end.getTime(),
            untilLabel: formatClock(end.getHours() * 60 + end.getMinutes()),
            credits: event?.credits ?? 12,
          };
          setActiveGridHelp(nextActive);
          void writeJson(STORAGE_KEYS.activeGridHelp, nextActive);
        }
      },
      completeActiveGridHelp,
      completeWelcome: () => {
        setFlags((f) => {
          const next = { ...f, welcomeDone: true };
          void writeJson(STORAGE_KEYS.flags, next);
          return next;
        });
      },
      completeSetup: () => {
        notePuckStarting();
        setFlags((f) => {
          const next = { ...f, setupDone: true };
          void writeJson(STORAGE_KEYS.flags, next);
          return next;
        });
      },
      updateSettings: (patch) => {
        setSettings((s) => {
          const next = { ...s, ...patch };
          void writeJson(STORAGE_KEYS.settings, next);
          return next;
        });
      },
      updatePlan: (patch) => {
        setPlan((p) => {
          const next = { ...p, ...patch };
          void writeJson(STORAGE_KEYS.plan, next);
          return next;
        });
      },
    }),
    [
      isReady,
      authReady,
      leaveDemo,
      session,
      phoneUid,
      device,
      devices,
      telemetry,
      telemetryByDevice,
      connection,
      puckLink,
      connectionError,
      onlineSince,
      irHeard,
      missedAt,
      puckStartingUntil,
      notePuckStarting,
      retryConnection,
      accountState,
      accountRestored,
      settings,
      plan,
      flags,
      dailyStats,
      gridEvents,
      totalCredits,
      pendingGridEvent,
      activeGridHelp,
      selectDevice,
      renameDevice,
      setRoomAc,
      removeDevice,
      command,
      demoNets,
      triggerGridRequest,
      completeActiveGridHelp,
    ],
  );

  useEffect(
    () =>
      listenForGridRequests((event) => {
        if (answeredRef.current.has(event.id)) return;
        setPendingGridEvent((prev) => (prev?.id === event.id ? prev : event));
        void transportRef.current?.askDr?.(); // the push can come first: the request itself is needed to answer it
      }),
    [],
  );

  // Push: the website's /api/notify sends DISCOM requests to this phone (Expo push token, live mode only).
  useEffect(() => {
    if (!settings.notifications) return;
    void registerForPushNotifications().then((token) => {
      const url = apiUrl('/api/push/register');
      if (!token || !url || settings.mockMode) return;
      void fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, role: 'family', feeder: FEEDER_ID }),
      }).catch(() => undefined);
    });
  }, [settings.notifications, settings.mockMode]);

  // Grid requests arrive as notifications; this also lets the demo screen raise one directly.
  useEffect(() => {
    if (__DEV__ && config.useMock) {
      (globalThis as { showGridRequest?: (event: GridEvent) => void }).showGridRequest = (event) =>
        setPendingGridEvent(event);
    }
  }, []);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside <AppProvider>');
  return value;
}
