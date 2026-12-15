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
export type PuckMode = 'OFF' | 'NORMAL' | 'PRE_COOL' | 'PEAK' | 'EVENT' | 'COMFORT_GUARD' | 'USER_HOLD';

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
}

/** App -> puck. SET is the family choosing a temperature: held for 2 hours, like their own remote. */
export type PuckCmd =
  | { type: 'FEEL_HOT' }
  | { type: 'AC'; on: boolean }
  | { type: 'SET'; setC: number }
  | { type: 'EVENT_REPLY'; accept: boolean }
  | { type: 'DEMO_TIME'; minuteOfDay: number };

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
    live: true,
  };
}
