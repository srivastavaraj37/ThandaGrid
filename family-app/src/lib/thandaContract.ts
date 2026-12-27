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
  /** a "Too cold" / "Too warm" tap in force right now, C, until the plan changes mode */
  nudge?: number;
  /** firmware 0.8.1+: a tap can change nothing now, 1 = no cooler, 2 = no warmer */
  lim?: number;
  /** firmware 0.9.0+: the family's timer, unix seconds (puck clock), and whether the AC goes on or off then */
  timerAt?: number;
  timerOn?: boolean;
  /** firmware 0.9.1+: the cloud comfort profile in use: when it was made (unix seconds) and from how many choices */
  profAt?: number;
  profN?: number;
  /** firmware 0.9.4+: the room whose remote and learning the puck uses now */
  room?: number;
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
  | { type: 'TIMER_CANCEL' }
  /** firmware 0.9.1+: the comfort profile the cloud learned from the family's history (or switch it off) */
  | { type: 'PROFILE'; v: 2; at: number; n: number; w: [number, number, number]; band: number[] }
  | { type: 'PROFILE_CLEAR' }
  /** firmware 0.9.4+: use this room's remote signals and comfort learning */
  | { type: 'ROOM'; room: number }
  /** firmware 0.9.7+: nothing but the signed time, for a puck that has no clock */
  | { type: 'TIME' }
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
    nudge: typeof raw.nudge === 'number' ? raw.nudge : undefined,
    lim: typeof raw.lim === 'number' ? raw.lim : undefined,
    timerAt: typeof raw.timerAt === 'number' && raw.timerAt > 0 ? raw.timerAt * 1000 : undefined,
    timerOn: typeof raw.timerOn === 'boolean' ? raw.timerOn : undefined,
    profAt: typeof raw.profAt === 'number' && raw.profAt > 0 ? raw.profAt : undefined,
    profN: typeof raw.profN === 'number' ? raw.profN : undefined,
    room: typeof raw.room === 'number' ? raw.room : undefined,
    puckClock: raw.ts > 0,
    live: true,
  };
}
