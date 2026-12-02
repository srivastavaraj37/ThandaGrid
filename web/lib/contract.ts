// MQTT topics and payloads, shared with the firmware (brief section 4). Keep in sync with firmware/tg_config.h.

export const topics = {
  telemetry: (id: string) => `thandagrid/v1/${id}/telemetry`,
  event: (id: string) => `thandagrid/v1/${id}/event`,
  cmd: (id: string) => `thandagrid/v1/${id}/cmd`,
  status: (id: string) => `thandagrid/v1/${id}/status`,
  dr: (feederId: string) => `thandagrid/v1/feeder/${feederId}/dr`,
};

export type DeviceMode = "OFF" | "NORMAL" | "PRE_COOL" | "PEAK" | "EVENT" | "COMFORT_GUARD" | "USER_HOLD";

/** device -> cloud every 5 s (firmware 0.3.1+; every 60 s before). `demo` and `minute` are sent only by firmware 0.3.0+. */
export interface Telemetry {
  ts: number; // unix seconds
  roomC: number;
  roomRH: number;
  acOn: boolean;
  setC: number;
  fan: number; // 0 off, 1 low, 2 medium
  mode: DeviceMode;
  irSent: boolean;
  slot: number; // minutes after 11 PM this device leaves peak mode
  fw: string;
  sensor: string; // "DHT11" | "SHT31"
  demo?: boolean; // device runs DEMO_MODE (simulated clock)
  minute?: number; // device clock, minute of day
}

export type DeviceEventType = "IR_SENT" | "USER_OVERRIDE" | "COMFORT_GUARD" | "EVENT_START" | "EVENT_END" | "BOOT" | "FEEL_HOT" | "EVENT_REPLY" | "SENSOR_ERROR" | "SENSOR_OK";
export interface DeviceEvent {
  ts: number;
  type: DeviceEventType;
  detail: string;
}

/** cloud -> device. EVENT_REPLY lets a family say "not today" to a DISCOM request (device ignores that event). */
export type Command =
  | { type: "FEEL_HOT" }
  | { type: "AC"; on: boolean }
  | { type: "DEMO_TIME"; minuteOfDay: number }
  | { type: "EVENT_REPLY"; accept: boolean }
  | { type: "SET"; setC: number };

/** DISCOM -> all devices on a feeder, retained. */
export interface DrMessage {
  active: boolean;
  start: number; // unix seconds
  end: number;
  reason: string;
}

export function isTelemetry(x: unknown): x is Telemetry {
  const t = x as Telemetry;
  return !!t && typeof t.roomC === "number" && typeof t.roomRH === "number" && typeof t.mode === "string";
}
