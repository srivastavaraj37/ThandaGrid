import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';
import { apiUrl, config, firebaseConfigured } from '@/lib/config';
import { HOLD_MS, PUCK_START_GRACE_MS, type FamilyRequest, usesLocalSession, withFamilyRequest } from '@/lib/liveState';
import { FEEDER_ID } from '@/lib/thandaContract';
import type {
  ActiveGridHelp,
  AppSettings,
  ConnectionState,
  DailyStat,
  DayPlan,
  Device,
  GridEvent,
  Telemetry,
} from '@/lib/types';
import type { DrMessage, PuckCmd } from '@/lib/thandaContract';
import {
  createMockGridRequest,
  GRID_REQUEST_MESSAGE,
  INITIAL_TELEMETRY,
  MOCK_DAILY_STATS,
  MOCK_DAY_PLAN,
  MOCK_DEVICE,
  MOCK_DEVICES,
  MOCK_GRID_EVENTS,
  MOCK_TELEMETRY_BY_DEVICE,
} from '@/data/mock';
import { createPuckTransport, type PuckTransport } from '@/services/puckTransport';
import { STORAGE_KEYS, readJson, writeJson } from '@/services/storage';
import {
  deleteDevice,
  fetchDailyStats,
  fetchDevices,
  fetchGridEvents,
  fetchUserDoc,
  saveDevice,
  saveGridEvent,
  saveUserDoc,
} from '@/services/firebase';
import { nativePhoneAuth, signOutPhone, watchPhoneUser } from '@/services/phoneAuth';
import {
  cancelScheduledNotification,
  listenForGridRequests,
  notifyGridRequest,
  registerForPushNotifications,
  scheduleOverrideEndNotification,
} from '@/services/notifications';
import { formatClock } from '@/lib/format';

const DEFAULT_SETTINGS: AppSettings = {
  language: 'english',
  unit: 'celsius',
  notifications: true,
  comfortLimit: 28.5,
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
  connectionError: string | null;
  /** when the puck last came online (phone clock); null while it is not online */
  onlineSince: number | null;
  /** the puck's IR receiver last heard a remote: when, which protocol, and whether that AC brand is supported */
  irHeard: { proto: string; known: boolean; at: number } | null;
  /** until when the puck is expected to be starting up (after setup or a Wi-Fi change) */
  puckStartingUntil: number | null;
  /** the puck was just set up or given new Wi-Fi: it is starting, not offline */
  notePuckStarting: () => void;
  /** connect to the puck again (does not open setup) */
  retryConnection: () => void;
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
  renameDevice: (id: string, room: string) => void;
  removeDevice: (id: string) => void;
  setPower: (on: boolean) => void;
  setSetTemp: (celsius: number) => void;
  boostComfort: () => void;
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
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [onlineSince, setOnlineSince] = useState<number | null>(null);
  const onlineSinceRef = useRef<number | null>(null);
  const [irHeard, setIrHeard] = useState<{ proto: string; known: boolean; at: number } | null>(null);
  const irHeardKeyRef = useRef('');
  const [puckStartingUntil, setPuckStartingUntil] = useState<number | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const notePuckStarting = useCallback(() => setPuckStartingUntil(Date.now() + PUCK_START_GRACE_MS), []);
  const retryConnection = useCallback(() => setRetryKey((k) => k + 1), []);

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
  const [dailyStats, setDailyStats] = useState<DailyStat[]>(config.useMock ? MOCK_DAILY_STATS : []);
  const [allGridEvents, setGridEvents] = useState<GridEvent[]>(MOCK_GRID_EVENTS);
  const [pendingGridEvent, setPendingGridEvent] = useState<GridEvent | null>(null);
  const [anyGridHelp, setActiveGridHelp] = useState<ActiveGridHelp | null>(null);
  const transportRef = useRef<PuckTransport | null>(null);
  const overrideNotifIdRef = useRef<string | null>(null);
  const drRef = useRef<DrMessage | null>(null);
  const answeredRef = useRef(new Set<string>());
  const requestedRef = useRef<FamilyRequest | null>(null);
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

  const telemetry = telemetryByDevice[device.id] ?? INITIAL_TELEMETRY;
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
      ] = await Promise.all([
        readJson<Telemetry>(STORAGE_KEYS.telemetry, INITIAL_TELEMETRY),
        readJson<AppSettings>(STORAGE_KEYS.settings, DEFAULT_SETTINGS),
        readJson<DayPlan>(STORAGE_KEYS.plan, MOCK_DAY_PLAN),
        readJson<Flags>(STORAGE_KEYS.flags, { welcomeDone: false, setupDone: false }),
        readJson<Device[]>(STORAGE_KEYS.devices, MOCK_DEVICES),
        readJson<string>(STORAGE_KEYS.activeDeviceId, MOCK_DEVICES[0].id),
        readJson<GridEvent[]>(STORAGE_KEYS.gridEvents, MOCK_GRID_EVENTS),
        readJson<ActiveGridHelp | null>(STORAGE_KEYS.activeGridHelp, null),
        readJson<boolean>(STORAGE_KEYS.session, false),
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
        [resolvedId]: cachedTelemetry,
      }));
      setSettings({
        ...DEFAULT_SETTINGS,
        ...cachedSettings,
        // When live mode is configured via env, start in live MQTT/BLE mode rather than stale cached mock mode.
        mockMode: config.useMock ? cachedSettings.mockMode : false,
      });
      setPlan(cachedPlan);
      // the live app was closed inside the demo: its "setup done" does not count for a real home
      const demoSetup = !config.useMock && nativePhoneAuth && cachedSettings.mockMode && !validDevices.some((d) => !SAMPLE_IDS.has(d.id));
      const startFlags = demoSetup ? { ...cachedFlags, setupDone: false } : cachedFlags;
      setFlags(startFlags);
      if (demoSetup) {
        void writeJson(STORAGE_KEYS.flags, startFlags);
        void writeJson(STORAGE_KEYS.settings, { ...DEFAULT_SETTINGS, ...cachedSettings, mockMode: false });
      }
      setGridEvents(cachedGridEvents);
      setActiveGridHelp(cachedActiveGridHelp);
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

  useEffect(() => {
    if (!isReady || !userId || !firebaseConfigured || settings.mockMode) return;
    let alive = true;
    (async () => {
      try {
        const [remoteUser, remoteDevices, remoteStats, remoteEvents] = await Promise.all([
          fetchUserDoc(userId),
          fetchDevices(userId),
          fetchDailyStats(userId),
          fetchGridEvents(userId),
        ]);
        if (!alive) return;
        if (remoteUser?.settings) {
          setSettings((prev) => {
            const next = { ...prev, ...remoteUser.settings, mockMode: prev.mockMode };
            void writeJson(STORAGE_KEYS.settings, next);
            return next;
          });
        }
        if (remoteUser?.plan) {
          setPlan((prev) => {
            const next = { ...prev, ...remoteUser.plan };
            void writeJson(STORAGE_KEYS.plan, next);
            return next;
          });
        }
        if (remoteDevices.length > 0) {
          setDevices(remoteDevices);
          void writeJson(STORAGE_KEYS.devices, remoteDevices);
          setActiveDeviceId((prev) =>
            remoteDevices.some((d) => d.id === prev) ? prev : remoteDevices[0].id,
          );
        }
        if (remoteStats.length > 0) {
          setDailyStats(remoteStats);
        }
        if (remoteEvents.length > 0) {
          setGridEvents(remoteEvents);
          void writeJson(STORAGE_KEYS.gridEvents, remoteEvents);
        }
      } catch {
        // Offline or Firestore rules restricted; cached AsyncStorage data stays active.
      }
    })();
    return () => {
      alive = false;
    };
  }, [isReady, userId, settings.mockMode]);

  useEffect(() => {
    if (!isReady) return;
    const targetId = device.id;
    // the demo puck never starts from a real reading
    const cached = telemetryByDevice[targetId];
    const initial = cached && !cached.live ? cached : INITIAL_TELEMETRY;
    requestedRef.current = null;
    const transport = createPuckTransport(settings.mockMode);
    transportRef.current = transport;
    transport.start(
      targetId,
      {
        onTelemetry: (incoming) => {
          // The puck applies a choice on its next minute step, and may hold the AC signal back for up to 5 minutes.
          // the same reading can come over both links: show each remote press once
          if (incoming.irHeard) {
            const key = `${incoming.ts}-${incoming.irHeard.proto}`;
            if (key !== irHeardKeyRef.current) {
              irHeardKeyRef.current = key;
              setIrHeard({ ...incoming.irHeard, at: Date.now() });
            }
          }
          const { next, done } = withFamilyRequest(incoming, requestedRef.current, Date.now());
          if (done) requestedRef.current = null;
          telemetryRef.current = next;
          setTelemetryByDevice((prev) => ({ ...prev, [targetId]: next }));
          // keep the last real reading: demo values are not saved over it
          if (config.useMock || next.live) void writeJson(STORAGE_KEYS.telemetry, next);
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
        onGridRequest: (dr) => {
          drRef.current = dr;
          const live = !!dr && dr.active && Date.now() < dr.end * 1000;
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
      const req = request ? { ...request, at: Date.now() } : null;
      if (req) requestedRef.current = req;
      // not delivered: the next reading shows what the puck is really doing
      const notSent = () => {
        if (req && requestedRef.current === req) requestedRef.current = null;
      };
      const next: Telemetry = { ...telemetryRef.current, ...optimistic };
      telemetryRef.current = next;
      setTelemetryByDevice((prev) => ({ ...prev, [device.id]: next }));
      transportRef.current?.command(device.id, cmd).then((sent) => { if (sent === false) notSent(); }, notSent);
    },
    [device.id, settings.mockMode],
  );

  const selectDevice = useCallback((id: string) => {
    setActiveDeviceId(id);
    void writeJson(STORAGE_KEYS.activeDeviceId, id);
  }, []);

  const renameDevice = useCallback(
    (id: string, room: string) => {
      const trimmed = room.trim();
      if (!trimmed) return;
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
            },
            ...allDevices,
          ];
      setDevices(next);
      void writeJson(STORAGE_KEYS.devices, next);
      const saved = next.find((d) => d.id === id);
      if (saved && userId && firebaseConfigured && !settings.mockMode) {
        void saveDevice(userId, saved).catch(() => undefined);
      }
      if (!exists) {
        setActiveDeviceId(id);
        void writeJson(STORAGE_KEYS.activeDeviceId, id);
      }
    },
    [allDevices, userId, settings.mockMode],
  );

  const removeDevice = useCallback(
    (id: string) => {
      setDevices((prev) => {
        if (prev.length <= 1) return prev;
        const next = prev.filter((d) => d.id !== id);
        void writeJson(STORAGE_KEYS.devices, next);
        if (userId && firebaseConfigured && !settings.mockMode) {
          void deleteDevice(userId, id).catch(() => undefined);
        }
        if (activeDeviceId === id && next[0]) {
          setActiveDeviceId(next[0].id);
          void writeJson(STORAGE_KEYS.activeDeviceId, next[0].id);
        }
        return next;
      });
    },
    [activeDeviceId, userId, settings.mockMode],
  );

  const completeActiveGridHelp = useCallback(() => {
    setActiveGridHelp((current) => {
      if (!current) return null;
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
      if (userId && firebaseConfigured && !settings.mockMode) {
        void saveGridEvent(userId, completed).catch(() => undefined);
      }
      void writeJson(STORAGE_KEYS.activeGridHelp, null);
      return null;
    });
  }, [userId, settings.mockMode]);

  useEffect(() => {
    if (!activeGridHelp) return;
    const remaining = Math.max(0, activeGridHelp.endsAt - Date.now());
    const timer = setTimeout(completeActiveGridHelp, remaining);
    return () => clearTimeout(timer);
  }, [activeGridHelp, completeActiveGridHelp]);

  const triggerGridRequest = useCallback(() => {
    const event = createMockGridRequest();
    setPendingGridEvent(event);
    if (settings.notifications) {
      void notifyGridRequest(event);
    }
  }, [settings.notifications]);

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
      connectionError,
      onlineSince,
      irHeard,
      puckStartingUntil,
      notePuckStarting,
      retryConnection,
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
      removeDevice,
      setPower: (on) => command({ type: 'AC', on }, { acOn: on, pendingSet: undefined }, { acOn: on }),
      // Choosing a temperature is the family's own choice: the puck keeps it for 2 hours, like their remote.
      setSetTemp: (celsius) => {
        const setC = Math.min(30, Math.max(18, Math.round(celsius)));
        command(
          { type: 'SET', setC },
          { pendingSet: setC, acOn: true, overrideUntil: Date.now() + HOLD_MS, puckMode: 'USER_HOLD' },
          { setC, acOn: true },
        );
      },
      boostComfort: () => {
        const until = Date.now() + 2 * 60 * 60 * 1000;
        const base = telemetry.acOn ? telemetry.setTemp : 27;
        const setC = Math.max(16, base - 2);
        command(
          { type: 'FEEL_HOT' },
          { acOn: true, pendingSet: setC, overrideUntil: until, puckMode: 'USER_HOLD' },
          { setC, acOn: true },
        );
        void cancelScheduledNotification(overrideNotifIdRef.current);
        overrideNotifIdRef.current = null;
        if (settings.notifications) {
          void scheduleOverrideEndNotification(until).then((id) => {
            overrideNotifIdRef.current = id;
          });
        }
      },
      triggerGridRequest,
      respondToGrid: (id, accept) => {
        const event = pendingGridEvent;
        setPendingGridEvent(null);
        answeredRef.current.add(id);
        // The puck does the rest: it holds 28 °C from 6:30 PM to midnight (its own slot), fan on low.
        command({ type: 'EVENT_REPLY', accept }, accept ? { puckMode: 'EVENT' } : {});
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
          if (userId && firebaseConfigured && !next.mockMode) {
            void saveUserDoc(userId, { settings: next }).catch(() => undefined);
          }
          return next;
        });
      },
      updatePlan: (patch) => {
        setPlan((p) => {
          const next = { ...p, ...patch };
          void writeJson(STORAGE_KEYS.plan, next);
          if (userId && firebaseConfigured && !settings.mockMode) {
            void saveUserDoc(userId, { plan: next }).catch(() => undefined);
          }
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
      userId,
      device,
      devices,
      telemetry,
      telemetryByDevice,
      connection,
      connectionError,
      onlineSince,
      irHeard,
      puckStartingUntil,
      notePuckStarting,
      retryConnection,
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
      removeDevice,
      command,
      triggerGridRequest,
      completeActiveGridHelp,
    ],
  );

  useEffect(
    () =>
      listenForGridRequests((event) =>
        setPendingGridEvent((prev) => (prev?.id === event.id ? prev : event)),
      ),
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
