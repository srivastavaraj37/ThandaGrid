/** Ceiling fan speed. The puck uses off, low and medium; high is never chosen by the comfort rules. */
export type FanSpeed = 'off' | 'low' | 'medium' | 'high';
export type AcMode = 'cool' | 'fan';

/** Last state reported by a puck. `ts` is epoch milliseconds. */
export interface Telemetry {
  temp: number;
  humidity: number;
  acOn: boolean;
  setTemp: number;
  fan: FanSpeed;
  mode: AcMode;
  overrideUntil: number | null;
  ts: number;
  /** Fields below come from the real ThandaPuck firmware (see lib/thandaContract.ts). */
  /** Comfort-rule mode the puck is in right now. */
  puckMode?: import('./thandaContract').PuckMode;
  /** Minutes after 11 PM this home returns from the peak setting (spread so the grid sees no spike). */
  slot?: number;
  /** Sensor model, e.g. DHT11 (whole degrees) or SHT31. */
  sensor?: string;
  firmware?: string;
  /** The puck runs its demo clock (DEMO_MODE). */
  demo?: boolean;
  /** The puck's clock, minute of day. */
  minute?: number;
  /** The family's choice while the puck waits to send it (it never sends IR more often than every 5 minutes). */
  pendingSet?: number;
  /** the puck's address on the local network (direct link, no cloud) */
  ip?: string;
  /** the puck's IR receiver heard a remote just before this reading */
  irHeard?: { proto: string; known: boolean };
  /** TEST mode: the puck runs a fast day on the real AC; `minute` is the test clock. */
  test?: boolean;
  testEvent?: boolean;
  /** TEST mode: SIMULATED room temperature used by the rules only. `temp` stays the real reading. */
  simC?: number;
  /** a rule change is waiting because the puck is not sure the AC is on */
  held?: boolean;
  /** temperatures the rules use that the taught remote does not have yet */
  teach?: number[];
  /** personal comfort: choices learned from, what was learned for now (C against the plan), a tap in force */
  learnN?: number;
  learnC?: number;
  /** the family's own temperature as the puck knows it now, C (24 in a new home) */
  wish?: number;
  /** firmware 1.7.0+: the puck's own plan for the day, the 26 C room, and the easy minutes before they switch off */
  day?: number[];
  care?: boolean;
  ease?: boolean;
  /** firmware 1.8.0+: it can be updated over Wi-Fi, percent while it does, and why the last one did not work */
  ota?: boolean;
  upd?: number;
  updWhy?: string;
  nudge?: number;
  /** the plan's limit is reached right now: 1 = no cooler, 2 = no warmer, 3 = neither */
  lim?: number;
  /** the family's timer: when (ms) and whether the AC goes on or off then */
  timerAt?: number;
  timerOn?: boolean;
  /** firmware 1.7.3+: all of them, the next one first; undefined = this puck keeps only one */
  timers?: { at: number; on: boolean }[];
  /** the cloud comfort profile the puck uses: made at (unix seconds), learned from profN choices */
  profAt?: number;
  profN?: number;
  /** firmware 0.9.4+: which of the family's rooms the puck is using now */
  room?: number;
  /** firmware 1.3.0+, the AC's own fan (see lib/thandaContract.ts) */
  fanCtl?: number;
  acFan?: number;
  fanSet?: number;
  fanLow?: number[];
  fanHigh?: number[];
  /** firmware 1.5.4+: fan speeds taught once, and those usable with every temperature (bit n = speed n) */
  fanSaved?: number;
  fanReady?: number;
  fanHeard?: number;
  fanSeq?: number;
  fanRes?: string;
  /** minutes this room needs for 1 C, measured by the puck */
  coolMin?: number;
  warmMin?: number;
  /** firmware 1.5.0+: the Wi-Fi networks saved on the puck, only while the app asks for them */
  nets?: PuckNetwork[];
  /** false when the puck has no clock yet (it sends time 0): the app then gives it the time */
  puckClock?: boolean;
  /** True only for readings that really came from the puck (never for sample or demo values). */
  live?: boolean;
  /** when this phone received the reading (its own clock, so a wrong puck clock cannot fake freshness) */
  receivedAt?: number;
  /** read from the cloud copy the puck saves once a minute, because the direct connection is blocked (website only) */
  saved?: boolean;
}

/** One Wi-Fi network saved on the puck. The puck never tells its password. */
export interface PuckNetwork {
  name: string;
  /** a home Wi-Fi; otherwise a phone's hotspot */
  home: boolean;
  inUse: boolean;
  wrongPassword: boolean;
  /** the family asked for it, but the puck does not see it (firmware 1.5.7+) */
  notSeen?: boolean;
}

/** What the app sends to `thanda/{deviceId}/cmd`. */
export interface PuckCommand {
  power: boolean;
  setTemp: number;
  fan: FanSpeed;
  mode: AcMode;
  override: number | null;
}

export interface Device {
  id: string;
  name: string;
  room: string;
  online: boolean;
  firmwareVersion: string;
  /** one puck, many rooms: the puck this room uses (missing = the room's own id) and its room number on the puck */
  puckId?: string;
  puckRoom?: number;
  /** what the family told about the AC of this room, if they wanted to */
  ac?: import('./ownSavings').AcInfo;
  /** Wi-Fi RSSI in dBm (e.g. -52). */
  wifiSignal?: number;
}

export interface DailyStat {
  /** yyyy-mm-dd */
  date: string;
  kWh: number;
  rupeesSaved: number;
}

export type GridEventStatus = 'pending' | 'accepted' | 'declined';

export interface GridEvent {
  id: string;
  title: string;
  message: string;
  createdAt: number;
  status: GridEventStatus;
  credits: number;
  durationMinutes?: number;
}

export interface ActiveGridHelp {
  eventId: string;
  startedAt: number;
  endsAt: number;
  untilLabel: string;
  credits: number;
}

export type ConnectionState = 'connecting' | 'online' | 'offline';
/** How the phone reaches the puck now: straight over the same Wi-Fi or hotspot, or through the cloud from anywhere. */
export type PuckLink = 'wifi' | 'cloud';

export interface AppSettings {
  language: 'english' | 'hindi' | 'tamil';
  /** how Saathi talks: the family's language mixed with English, in English letters, or only that language in its own letters */
  talkStyle?: 'mix' | 'pure';
  unit: 'celsius' | 'fahrenheit';
  notifications: boolean;
  mockMode: boolean;
  /** light or dark colours, chosen in Settings */
  theme: 'light' | 'dark';
  /** use the comfort profile the cloud learns from this family's history (on unless switched off) */
  cloudComfort?: boolean;
}

/** Minutes since midnight. The daily plan is deliberately simple and local to the device. */
export interface DayPlan {
  /** Start of the grid peak window. */
  peakStart: number;
  /** End of the grid peak window. */
  peakEnd: number;
}
