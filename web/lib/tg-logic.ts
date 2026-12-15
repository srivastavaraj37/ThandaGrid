// TypeScript port of firmware/ThandaPuck/tg_logic.h. Behaviour must match the C++ exactly:
// firmware/ThandaPuck/tg_logic.h is the single source of the comfort rules, this file only mirrors it.
// Tests in tg-logic.test.ts mirror the 14 tests in firmware/test_logic.cpp.

export enum Mode {
  OFF = 0,
  NORMAL,
  PRE_COOL,
  PEAK,
  EVENT,
  COMFORT_GUARD,
  USER_HOLD,
}

export interface Config {
  normalSet: number; // C, with ceiling fan
  peakSet: number; // C, 7 to 11 PM
  preCoolSet: number; // C, short pre cool before the evening
  humidDrop: number; // humid air feels hotter, so go 1 C lower
  humidRH: number; // % above which the room counts as humid
  guardTemp: number; // if room stays above this, comfort wins
  guardMinutes: number;
  preCoolStart: number; // minute of day
  peakStart: number;
  peakEnd: number;
  spreadMinutes: number; // homes leave the peak setting spread over this many minutes
  eventStart: number; // DISCOM event: 28 C from 6:30 PM (before pre cool)
  eventEnd: number; // ... to midnight (minute 1440), each home ends within its spread slot
  userHoldMin: number; // respect a manual remote change for 2 hours
  minGapMin: number; // never send IR more often than this
}

export const DEFAULT_CONFIG: Readonly<Config> = Object.freeze({
  normalSet: 27,
  peakSet: 28,
  preCoolSet: 25,
  humidDrop: 1,
  humidRH: 70,
  guardTemp: 28.5,
  guardMinutes: 10,
  preCoolStart: 17 * 60 + 30,
  peakStart: 19 * 60,
  peakEnd: 23 * 60,
  spreadMinutes: 45,
  eventStart: 18 * 60 + 30,
  eventEnd: 24 * 60,
  userHoldMin: 120,
  minGapMin: 5,
});

export interface Inputs {
  roomC: number;
  roomRH: number;
  acWanted: boolean; // family has the AC switched on
  userSet: number; // set temperature pressed on their own remote, -1 if none
  eventSignal: boolean; // DISCOM asked for help on this feeder
  minuteOfDay: number;
}

export interface Outputs {
  acOn: boolean;
  setC: number;
  fanSpeed: number; // 0 off, 1 low, 2 medium (medium only for the comfort guard)
  sendIr: boolean; // true when the AC needs a new command
  mode: Mode;
}

/** Same hash as the C++ constructor, using 32-bit unsigned arithmetic. */
export function spreadSlotFor(deviceId: number, spreadMinutes = DEFAULT_CONFIG.spreadMinutes): number {
  let s = (Math.imul(deviceId >>> 0, 2654435761) + 7) >>> 0;
  s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
  return (s >>> 16) % (spreadMinutes + 1);
}

export class Controller {
  private readonly cfg: Config;
  private readonly slot: number;
  private lastSet = 27;
  private heldSet = 27;
  private lastFan = 0;
  private lastOn = false;
  private userActed = false;
  private tick = 0;
  private lastSend = 0;
  private holdUntil = 0;
  private hotMinutes = 0;

  constructor(deviceId: number, cfg: Partial<Config> = {}) {
    this.cfg = { ...DEFAULT_CONFIG, ...cfg };
    this.slot = spreadSlotFor(deviceId, this.cfg.spreadMinutes);
  }

  spreadSlot(): number {
    return this.slot;
  }

  step(input: Inputs): Outputs {
    const c = this.cfg;
    const o: Outputs = { acOn: false, setC: this.lastSet, fanSpeed: 0, sendIr: false, mode: Mode.OFF };
    const t = input.minuteOfDay;
    this.tick++;

    this.userActed = false;
    if (!input.acWanted) {
      this.hotMinutes = 0;
      o.acOn = false;
      o.mode = Mode.OFF;
      return this.finish(o);
    }
    if (input.userSet >= 16 && input.userSet <= 30) {
      // the family chose a setting (app or their own remote): every new choice starts its 2 hours again
      // and reaches the AC at once, never after the 5-minute gap
      this.holdUntil = this.tick + c.userHoldMin;
      this.heldSet = input.userSet;
      this.userActed = true;
    }
    o.acOn = true;
    o.fanSpeed = 1;
    const humid = input.roomRH >= c.humidRH ? c.humidDrop : 0;

    if (this.tick < this.holdUntil) {
      o.setC = this.heldSet;
      o.mode = Mode.USER_HOLD;
      o.fanSpeed = 0;
      return this.finish(o);
    }
    this.hotMinutes = input.roomC > c.guardTemp ? this.hotMinutes + 1 : 0;

    const inPeak = t >= c.peakStart && t < c.peakEnd + this.slot;
    const te = t < 6 * 60 ? t + 24 * 60 : t; // after midnight still counts as the same evening
    const inEvent = input.eventSignal && te >= c.eventStart && te < c.eventEnd + this.slot;
    if (inEvent && this.hotMinutes < c.guardMinutes) {
      // DISCOM event: 28 C held longer, wins over pre cool; fan stays low
      o.setC = c.peakSet - humid;
      o.mode = Mode.EVENT;
    } else if (t >= c.preCoolStart && t < c.peakStart && input.roomC > c.normalSet) {
      o.setC = c.preCoolSet;
      o.mode = Mode.PRE_COOL;
    } else if (this.hotMinutes >= c.guardMinutes) {
      o.setC = c.normalSet - 1 - humid;
      o.mode = Mode.COMFORT_GUARD;
      o.fanSpeed = 2;
    } else if (inPeak) {
      o.setC = c.peakSet - humid;
      o.mode = Mode.PEAK;
    } else {
      o.setC = c.normalSet - humid;
      o.mode = Mode.NORMAL;
    }
    return this.finish(o);
  }

  private finish(o: Outputs): Outputs {
    const changed =
      o.acOn !== this.lastOn || (o.acOn && (o.setC !== this.lastSet || o.fanSpeed !== this.lastFan));
    const gapOk =
      this.tick - this.lastSend >= this.cfg.minGapMin ||
      o.acOn !== this.lastOn ||
      o.mode === Mode.COMFORT_GUARD ||
      this.userActed;
    if (changed && gapOk) {
      o.sendIr = true;
      this.lastSend = this.tick;
      this.lastOn = o.acOn;
      this.lastSet = o.setC;
      this.lastFan = o.fanSpeed;
    } else {
      o.setC = this.lastSet;
      o.fanSpeed = this.lastFan;
    }
    return o;
  }
}

/** Firmware display names (tg::modeName). */
export function modeName(m: Mode): string {
  switch (m) {
    case Mode.OFF:
      return "AC OFF";
    case Mode.NORMAL:
      return "NORMAL";
    case Mode.PRE_COOL:
      return "PRE COOL";
    case Mode.PEAK:
      return "PEAK SAVE";
    case Mode.EVENT:
      return "GRID HELP";
    case Mode.COMFORT_GUARD:
      return "COMFORT";
    case Mode.USER_HOLD:
      return "YOUR SETTING";
  }
}
