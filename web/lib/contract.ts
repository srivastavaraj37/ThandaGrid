// MQTT topics and payloads, shared with the firmware (brief section 4). Keep in sync with firmware/tg_config.h.

export const topics = {
  telemetry: (id: string) => `thandagrid/v1/${id}/telemetry`,
  event: (id: string) => `thandagrid/v1/${id}/event`,
  cmd: (id: string) => `thandagrid/v1/${id}/cmd`,
  status: (id: string) => `thandagrid/v1/${id}/status`,
  dr: (feederId: string) => `thandagrid/v1/feeder/${feederId}/dr`,
};

export type DeviceMode = "OFF" | "NORMAL" | "PRE_COOL" | "PEAK" | "EVENT" | "COMFORT_GUARD" | "USER_HOLD" | "COOL_FAST";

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
  test?: boolean; // TEST mode (firmware 0.7.0+): a fast day on the real AC; minute is the test clock, nothing is stored
  simC?: number; // TEST mode: SIMULATED room temperature used by the rules only; roomC is still the real reading
  held?: boolean; // a rule change is waiting: the device is not sure the AC is on
  learnN?: number; // personal comfort: choices the device learned from
  learnC?: number; // personal comfort: learned preference for now, C against the 24 C start (minus = cooler)
  wish?: number; // firmware 1.1.0+: the family's own temperature now, C; the plan moves around it
  nudge?: number; // a "Too cold" / "Too warm" tap in force, C
  timerAt?: number; // firmware 0.9.0+: the family's timer, unix seconds, with timerOn (AC on or off then)
  timerOn?: boolean;
  timers?: [number, 0 | 1][]; // firmware 1.7.3+: all of them, [unix seconds, 1 = on, 0 = off], in the order of time
  profAt?: number; // firmware 0.9.1+: the cloud comfort profile in use (made at, unix seconds), with profN choices
  profN?: number;
  lim?: number; // firmware 0.8.1+: a tap can change nothing now, 1 = no cooler, 2 = no warmer
  teach?: number[]; // taught remote: temperatures the rules use for this family, not taught yet
}

export type DeviceEventType = "IR_SENT" | "USER_OVERRIDE" | "COMFORT_GUARD" | "EVENT_START" | "EVENT_END" | "BOOT" | "FEEL_HOT" | "EVENT_REPLY" | "SENSOR_ERROR" | "SENSOR_OK"
  | "FEEDBACK" | "LEARNED" | "LEARN_RESET" | "BACK_TO_PLAN" | "TIMER" | "PROFILE" | "RULE_HELD" | "PAIRED" | "ROOM" | "COOL_FAST" | "COOL_DONE" | "ROOM_PACE" | "UPDATE";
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
  /** the family ends their 2-hour choice now: the device follows the plan again at once */
  | { type: "PLAN" }
  /** "Too cold" (dir 1) or "Too warm" (dir -1): 1 C now and the device learns this family's preference */
  | { type: "FEEDBACK"; dir: 1 | -1 }
  /** forget the learned preference */
  | { type: "LEARN_RESET" }
  | { type: "TIMER"; inMin: number; on: boolean } // firmware 0.9.0+: the family's timer, AC off or on in inMin minutes
  | { type: "TIMER"; list: [number, 0 | 1][] } // firmware 1.7.3+: added to the others, all or none
  | { type: "TIMER_CANCEL"; at?: number[] } // firmware 1.7.3+: only these; without "at" all of them
  | { type: "PROFILE"; at: number; n: number; w: [number, number, number]; band: number[] }
  | { type: "PROFILE_CLEAR" }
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
