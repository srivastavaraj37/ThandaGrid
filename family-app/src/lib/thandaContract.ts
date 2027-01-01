/**
 * The MQTT contract shared with the ThandaPuck firmware (firmware/ThandaPuck) and the ThandaGrid website
 * (web/lib/contract.ts). Keep these three in sync.
 *
 *   thandagrid/v1/{id}/telemetry   puck -> app, every 5 s (firmware 0.3.1+)
 *   thandagrid/v1/{id}/event       puck -> app
 *   thandagrid/v1/{id}/status      retained "online" / last will "offline"
 *   thandagrid/v1/{id}/cmd         app -> puck
 *   thandagrid/v1/feeder/{f}/dr    DISCOM -> every puck on the feeder (retained)
 */
import { DAY_PARTS } from './dayPlan';
import { readTimers } from './timers';
import type { FanSpeed, Telemetry } from './types';

export const topics = {
  telemetry: (id: string) => `thandagrid/v1/${id}/telemetry`,
  event: (id: string) => `thandagrid/v1/${id}/event`,
  status: (id: string) => `thandagrid/v1/${id}/status`,
  cmd: (id: string) => `thandagrid/v1/${id}/cmd`,
  dr: (feederId: string) => `thandagrid/v1/feeder/${feederId}/dr`,
};

/** Feeder the family's puck is on. Single feeder in the pilot. */
export const FEEDER_ID = 'f1';

/** Device IDs from QR codes are upper case; topics use lower case, like the firmware's DEVICE_ID. */
export const topicId = (deviceId: string) => deviceId.toLowerCase();

/** Modes from the comfort rules (tg_logic.h). */
export type PuckMode = 'OFF' | 'NORMAL' | 'PRE_COOL' | 'PEAK' | 'EVENT' | 'COMFORT_GUARD' | 'USER_HOLD' | 'COOL_FAST';

/** Telemetry exactly as the firmware sends it. */
export interface PuckTelemetry {
  ts: number; // unix seconds
  roomC: number;
  roomRH: number;
  acOn: boolean;
  setC: number;
  fan: number; // ceiling fan: 0 off, 1 low, 2 medium
  mode: PuckMode;
  irSent?: boolean;
  slot?: number;
  fw?: string;
  sensor?: string;
  demo?: boolean;
  minute?: number;
  /** the puck's address on the home Wi-Fi (or phone hotspot), for the direct link */
  ip?: string;
  /** what the IR receiver just heard (sent once): the protocol name, and whether the AC brand is supported */
  irHeard?: string;
  irKnown?: boolean;
  /** TEST mode (firmware 0.7.0+): a fast day on the real AC. `minute` is then the test clock. */
  test?: boolean;
  /** TEST mode: a pretend DISCOM request is on */
  testEvent?: boolean;
  /** TEST mode: SIMULATED room temperature the rules use. `roomC` is still the real reading. */
  simC?: number;
  /** a rule change is waiting: the puck is not sure the AC is on, so it sent nothing */
  held?: boolean;
  /** taught remote: temperatures the rules use for this family that were not taught */
  teach?: number[];
  /** personal comfort (firmware 0.8.0+): how many of the family's choices the puck has learned from */
  learnN?: number;
  /** personal comfort: what it learned for the room right now, C against the 24 C start (minus = cooler) */
  learnC?: number;
  /** firmware 1.1.0+: the family's own temperature now, C; the plan moves around it */
  wish?: number;
  /** firmware 1.7.0+: the puck's own plan, one setting for each part of the day (lib/dayPlan.ts) */
  day?: number[];
  /** 1 = a baby or an older person sleeps in this room: the plan never goes above 26 C */
  care?: number;
  /** 1 = the last easy minutes before the family usually switches off */
  ease?: number;
  ota?: number;
  upd?: number;
  updWhy?: string;
  /** a "Too cold" / "Too warm" tap in force right now, C, until the plan changes mode */
  nudge?: number;
  /** firmware 0.8.1+: a tap can change nothing now, 1 = no cooler, 2 = no warmer */
  lim?: number;
  /** firmware 0.9.0+: the family's timer, unix seconds (puck clock), and whether the AC goes on or off then */
  timerAt?: number;
  timerOn?: boolean;
  /** firmware 1.7.3+: all of them, [unix seconds, 1 = on, 0 = off], in the order of time */
  timers?: [number, 0 | 1][];
  /** firmware 0.9.1+: the cloud comfort profile in use: when it was made (unix seconds) and from how many choices */
  profAt?: number;
  profN?: number;
  /** firmware 0.9.4+: the room whose remote and learning the puck uses now */
  room?: number;
  /** firmware 1.3.0+, the AC's own fan. fanCtl: 2 = any speed (known brand), 1 = with extra taught signals, 0 = no */
  fanCtl?: number;
  /** what the last signal really carried: 0 left to the AC, 1 low, 2 medium, 3 high */
  acFan?: number;
  /** the family's own choice on Home: 0 auto, 1 low, 2 medium, 3 high */
  fanSet?: number;
  /** temperatures a taught remote can also send with the fan on low / on high */
  fanL?: number[];
  fanH?: number[];
  /** firmware 1.5.4+: speeds of a taught remote taught once, and those usable with every temperature: bit n = speed n */
  fanS?: number;
  fanR?: number;
  /** only while the puck listens for a fan signal: presses heard since the last save */
  fanHeard?: number;
  /** the answer to the last FAN_SAVE, and a number that grows with each answer */
  fanSeq?: number;
  fanRes?: string;
  /** minutes this room needs for 1 C, measured by the puck: cooling with the AC on, warming after it goes off */
  coolMin?: number;
  warmMin?: number;
  /** firmware 1.4.0+: the ids of the last commands it carried out, newest last */
  ack?: string[];
  /** firmware 1.5.0+: saved Wi-Fi networks for 40 s after a WIFI_ command: name, home, in use, password refused */
  nets?: { s?: unknown; h?: unknown; on?: unknown; bad?: unknown; no?: unknown }[];
}

/** App -> puck. SET is the family choosing a temperature: held for 2 hours, like their own remote. */
export type PuckCmd =
  | { type: 'FEEL_HOT' }
  | { type: 'AC'; on: boolean }
  | { type: 'SET'; setC: number }
  /** End the family's 2-hour choice now: the puck follows the plan again at once */
  | { type: 'PLAN' }
  /** "Too cold" (dir 1: warmer) or "Too warm" (dir -1: cooler): 1 C now, no 2-hour hold, and the puck learns it */
  | { type: 'FEEDBACK'; dir: 1 | -1 }
  /** forget what the puck learned about this family */
  | { type: 'LEARN_RESET' }
  /** firmware 0.9.0+: the family's timer (from the app or Saathi): AC off or on in inMin minutes */
  | { type: 'TIMER'; inMin: number; on: boolean }
  /** firmware 1.7.3+: added to the others, all of them or none */
  | { type: 'TIMER'; list: [number, 0 | 1][] }
  /** firmware 1.7.3+: only these (unix seconds); without "at" all of them */
  | { type: 'TIMER_CANCEL'; at?: number[] }
  /** firmware 0.9.1+: the comfort profile the cloud learned from the family's history (or switch it off) */
  | { type: 'PROFILE'; v: 2; at: number; n: number; w: [number, number, number]; band: number[] }
  | { type: 'PROFILE_CLEAR' }
  /** firmware 1.8.0+: share this home's summary with the model of all homes, and take its start numbers when there are any */
  | { type: 'START'; v?: number; n?: number; w?: number[] }
  /** firmware 1.8.0+: download this version, check its signature and change over */
  | { type: 'UPDATE'; v: string }
  /** firmware 0.9.4+: use this room's remote signals and comfort learning */
  | { type: 'ROOM'; room: number }
  /** firmware 0.9.7+: nothing but the signed time, for a puck that has no clock */
  | { type: 'TIME' }
  /** firmware 1.4.0+: an app is open. The puck answers and keeps its radio awake for quick commands */
  | { type: 'HI'; now?: boolean }
  /** firmware 1.5.1+: restart with Bluetooth setup on */
  | { type: 'BLUETOOTH' }
  /** firmware 1.3.0+: listen for extra fan signals of a taught remote; presses are not commands meanwhile */
  | { type: 'FAN_TEACH'; on: boolean }
  /** the family's own AC fan speed: 0 auto, 1 low, 2 medium, 3 high */
  | { type: 'FAN'; f: 0 | 1 | 2 | 3 }
  /** firmware 1.7.0+: a baby or an older person sleeps in this room */
  | { type: 'CARE'; on: boolean }
  /** firmware 1.5.4+: keep the last press heard as this fan speed; the puck uses it with every temperature */
  | { type: 'FAN_SAVE'; f: 0 | 1 | 2 | 3 }
  /** firmware 1.5.0+: the Wi-Fi networks the puck knows. p is the password, locked with the pairing key (lib/lockText) */
  | { type: 'WIFI_LIST' }
  | { type: 'WIFI_ADD'; ssid: string; home: boolean; n: string; p: string }
  | { type: 'WIFI_FORGET'; ssid: string }
  | { type: 'WIFI_KIND'; ssid: string; home: boolean }
  /** firmware 1.5.7+: go to this saved network now, if it is around */
  | { type: 'WIFI_USE'; ssid: string }
  | { type: 'EVENT_REPLY'; accept: boolean }
  /** firmware 1.0.1+: the DISCOM request passed on by the app when MQTT is blocked */
  | { type: 'DR'; active: boolean; start: number; end: number }
  | { type: 'DEMO_TIME'; minuteOfDay: number }
  /** TEST mode: start, change or end a fast day. roomC 0 = use the real sensor again. */
  | { type: 'TEST'; on: boolean; minute?: number; speed?: number; roomC?: number; event?: boolean };

/** DISCOM help request, retained on the feeder topic. Times are unix seconds. */
export interface DrMessage {
  active: boolean;
  start: number;
  end: number;
  reason: string;
}

export const FAN_FROM_PUCK: Record<number, FanSpeed> = { 0: 'off', 1: 'low', 2: 'medium' };

const num = (x: unknown) => (typeof x === 'number' ? x : undefined);
const nums = (x: unknown) => (Array.isArray(x) ? x.filter((c): c is number => typeof c === 'number') : undefined);

export function isPuckTelemetry(x: unknown): x is PuckTelemetry {
  const t = x as PuckTelemetry;
  return !!t && typeof t.roomC === 'number' && typeof t.roomRH === 'number' && typeof t.mode === 'string';
}

/**
 * Maps firmware telemetry to the app's Telemetry. Readings are copied as they are; nothing is smoothed or invented.
 * `overrideUntil` is kept from the app's own record of when the family's 2-hour choice ends.
 */
export function fromPuckTelemetry(raw: PuckTelemetry, previousOverrideUntil: number | null): Telemetry {
  const ms = raw.ts > 1e12 ? raw.ts : raw.ts * 1000;
  return {
    temp: raw.roomC,
    humidity: raw.roomRH,
    acOn: raw.acOn,
    setTemp: raw.setC,
    fan: FAN_FROM_PUCK[raw.fan] ?? 'low',
    mode: 'cool',
    overrideUntil: raw.mode === 'USER_HOLD' ? previousOverrideUntil : null,
    ts: ms || Date.now(),
    puckMode: raw.mode,
    slot: raw.slot,
    sensor: raw.sensor,
    firmware: raw.fw,
    demo: raw.demo,
    minute: raw.minute,
    ip: typeof raw.ip === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(raw.ip) && raw.ip !== '0.0.0.0' ? raw.ip : undefined,
    irHeard: typeof raw.irHeard === 'string' && raw.irHeard ? { proto: raw.irHeard, known: !!raw.irKnown } : undefined,
    test: raw.test === true,
    testEvent: raw.testEvent === true,
    simC: typeof raw.simC === 'number' ? raw.simC : undefined,
    held: raw.held === true,
    teach: Array.isArray(raw.teach) ? raw.teach.filter((c): c is number => typeof c === 'number') : undefined,
    learnN: typeof raw.learnN === 'number' ? raw.learnN : undefined,
    learnC: typeof raw.learnC === 'number' ? raw.learnC : undefined,
    wish: typeof raw.wish === 'number' ? raw.wish : undefined,
    day: nums(raw.day)?.length === DAY_PARTS.length ? nums(raw.day) : undefined,
    care: raw.care === 1,
    ease: raw.ease === 1,
    ota: raw.ota === 1,
    upd: typeof raw.upd === 'number' ? raw.upd : undefined,
    updWhy: typeof raw.updWhy === 'string' ? raw.updWhy : undefined,
    nudge: typeof raw.nudge === 'number' ? raw.nudge : undefined,
    lim: typeof raw.lim === 'number' ? raw.lim : undefined,
    timerAt: typeof raw.timerAt === 'number' && raw.timerAt > 0 ? raw.timerAt * 1000 : undefined,
    timerOn: typeof raw.timerOn === 'boolean' ? raw.timerOn : undefined,
    timers: readTimers(raw.timers),
    profAt: typeof raw.profAt === 'number' && raw.profAt > 0 ? raw.profAt : undefined,
    profN: typeof raw.profN === 'number' ? raw.profN : undefined,
    room: typeof raw.room === 'number' ? raw.room : undefined,
    fanCtl: num(raw.fanCtl),
    acFan: num(raw.acFan),
    fanSet: num(raw.fanSet),
    fanLow: nums(raw.fanL),
    fanHigh: nums(raw.fanH),
    fanSaved: num(raw.fanS),
    fanReady: num(raw.fanR),
    fanHeard: num(raw.fanHeard),
    fanSeq: num(raw.fanSeq),
    fanRes: typeof raw.fanRes === 'string' ? raw.fanRes : undefined,
    coolMin: num(raw.coolMin),
    warmMin: num(raw.warmMin),
    nets: Array.isArray(raw.nets)
      ? raw.nets
          .filter((n) => !!n && typeof n.s === 'string' && n.s !== '')
          .map((n) => ({ name: n.s as string, home: !!n.h, inUse: !!n.on, wrongPassword: !!n.bad, notSeen: !!n.no }))
      : undefined,
    puckClock: raw.ts > 0,
    live: true,
  };
}
