// TypeScript port of firmware/ThandaPuck/tg_logic.h. Behaviour must match the C++ exactly:
// firmware/ThandaPuck/tg_logic.h is the single source of the comfort rules, this file only mirrors it.
// tg-logic.test.ts replays a trace made by the real C++ code. The family app keeps an exact copy.
//
// Every home starts at 24 C and moves to the family's own temperature as the puck learns it. The rules only move
// around that temperature: 1 C warmer from 2 to 7 AM, 2 C warmer 7 to 11 PM (never above 26), 3 C warmer while they
// help the grid (never above 27). 16 to 20 C pressed in a warm room means "cool me fast".

export enum Mode {
  OFF = 0,
  NORMAL,
  PRE_COOL,
  PEAK,
  EVENT,
  COMFORT_GUARD,
  USER_HOLD,
  COOL_FAST,
}

export interface Config {
  startSet: number; // C, before anything is learned
  wishMin: number; // the learned temperature stays between these
  wishMax: number;
  humidDrop: number; // very humid air feels a little hotter, so go 1 C lower
  humidRH: number; // % from which the room counts as very humid ...
  humidOffRH: number; // ... until it is back below this
  peakRaise: number; // C above the family's temperature, 7 to 11 PM ...
  peakMax: number; // ... but never set above this for the peak
  helpRaise: number; // C above the family's temperature while they help the grid ...
  helpMax: number; // ... but never set above this for it
  lateRaise: number; // C warmer late at night, while they sleep
  lateStart: number; // minute of day
  lateEnd: number;
  preCoolDrop: number; // C cooler before the evening peak: 0 = off (it cost more energy than it saved)
  preCoolStart: number;
  peakStart: number;
  peakEnd: number;
  spreadMinutes: number; // homes leave the peak setting spread over this many minutes
  eventStart: number; // grid help counts from 6:30 PM
  eventEnd: number; // ... to midnight (minute 1440), each home ends within its spread slot
  guardAbove: number; // room this far above the setting: the AC is not keeping up, comfort wins
  guardMinutes: number;
  settleMinutes: number; // time an AC gets to cool a hot room before that counts
  coldBelow: number; // room this far below the setting ...
  coldMinutes: number; // ... for this long: 1 C warmer
  trimMax: number;
  fastMax: number; // C: a choice from 16 to this means "cool me fast"
  fastMinutes: number; // and ends after this at the latest
  userHoldMin: number; // respect a manual change for 2 hours
  minGapMin: number; // never send IR more often than this
}

export const DEFAULT_CONFIG: Readonly<Config> = Object.freeze({
  startSet: 24,
  wishMin: 18,
  wishMax: 30,
  humidDrop: 1,
  humidRH: 80,
  humidOffRH: 75,
  peakRaise: 2,
  peakMax: 26,
  helpRaise: 3,
  helpMax: 27,
  lateRaise: 1,
  lateStart: 2 * 60,
  lateEnd: 7 * 60,
  preCoolDrop: 0,
  preCoolStart: 17 * 60 + 30,
  peakStart: 19 * 60,
  peakEnd: 23 * 60,
  spreadMinutes: 45,
  eventStart: 18 * 60 + 30,
  eventEnd: 24 * 60,
  guardAbove: 1.5,
  guardMinutes: 10,
  settleMinutes: 45,
  coldBelow: 1.5,
  coldMinutes: 20,
  trimMax: 2,
  fastMax: 20,
  fastMinutes: 60,
  userHoldMin: 120,
  minGapMin: 5,
});

export interface Inputs {
  roomC: number;
  roomRH: number;
  acWanted: boolean; // family has the AC switched on
  userSet: number; // set temperature the family chose, -1 if none
  eventSignal: boolean; // DISCOM asked for help on this feeder
  minuteOfDay: number;
  /** learned: this family's temperature against the start, in C (minus = cooler); 0 or missing if none */
  prefOffset?: number;
  /** "Too cold" / "Too warm" taps not yet learned, in C on the setting itself */
  nudge?: number;
  /** the choice came from their own remote (which already told the AC) */
  fromRemote?: boolean;
}

export interface Outputs {
  acOn: boolean;
  setC: number;
  fanSpeed: number; // 0 off, 1 low, 2 medium (medium only for the comfort guard)
  sendIr: boolean; // true when the AC needs a new command
  mode: Mode;
}

const clampi = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** `raise` C above the family's temperature, never set above `most`; a family already warmer than that stays. */
export const raised = (wish: number, raise: number, most: number) => (wish >= most ? wish : Math.min(wish + raise, most));
/** The evening peak and the grid help setting for a family whose own temperature is `wish`. */
export const peakSetFor = (wish: number) => raised(wish, DEFAULT_CONFIG.peakRaise, DEFAULT_CONFIG.peakMax);
export const helpSetFor = (wish: number) => raised(wish, DEFAULT_CONFIG.helpRaise, DEFAULT_CONFIG.helpMax);

/** Same hash as the C++ constructor, using 32-bit unsigned arithmetic. */
export function spreadSlotFor(deviceId: number, spreadMinutes = DEFAULT_CONFIG.spreadMinutes): number {
  let s = (Math.imul(deviceId >>> 0, 2654435761) + 7) >>> 0;
  s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
  return (s >>> 16) % (spreadMinutes + 1);
}

export class Controller {
  private readonly cfg: Config;
  private readonly slot: number;
  private now: Inputs = { roomC: 0, roomRH: 0, acWanted: false, userSet: 0, eventSignal: false, minuteOfDay: 0 };
  private lastSet: number;
  private heldSet: number;
  private planNow: number;
  private wishNow: number;
  private baseNow: number;
  private lastFan = 0;
  private lastLow = 0;
  private coldCount = 0;
  private trim = 0;
  private lesson = -1;
  private planMode = Mode.OFF;
  private nudgeDone = false;
  private lastOn = false;
  private userActed = false;
  private forceSend = false;
  private humidNow = false;
  private settled = false;
  private cameDown = false;
  private tick = 0;
  private lastSend = 0;
  private holdUntil = 0;
  private fastUntil = 0;
  private hotMinutes = 0;
  private onMinutes = 0;

  constructor(deviceId: number, cfg: Partial<Config> = {}) {
    this.cfg = { ...DEFAULT_CONFIG, ...cfg };
    this.slot = spreadSlotFor(deviceId, this.cfg.spreadMinutes);
    this.lastSet = this.heldSet = this.planNow = this.wishNow = this.baseNow = this.cfg.startSet;
  }

  /** One minute of the rules. `extra`: the family pressed something between two minutes, so no minute is counted. */
  step(input: Inputs, extra = false): Outputs {
    const c = this.cfg;
    const o: Outputs = { acOn: false, setC: this.lastSet, fanSpeed: 0, sendIr: false, mode: Mode.OFF };
    const aMinute = extra ? 0 : 1;
    this.tick += aMinute;

    this.userActed = false;
    this.lesson = -1;
    this.nudgeDone = false;
    this.now = input;
    if (!input.acWanted) {
      this.hotMinutes = this.coldCount = this.trim = 0;
      this.onMinutes = 0;
      this.settled = this.cameDown = false;
      this.fastUntil = 0;
      this.lastLow = 0;
      this.planMode = Mode.OFF;
      return this.finish(o);
    }
    this.onMinutes += aMinute;
    if (input.roomRH >= c.humidRH) this.humidNow = true;
    else if (input.roomRH < c.humidOffRH) this.humidNow = false;
    this.baseNow = c.startSet - (this.humidNow ? c.humidDrop : 0);
    const pref = input.prefOffset ?? 0;
    const nudge = input.nudge ?? 0;
    this.wishNow = this.wishFor(pref);

    if (input.userSet >= 16 && input.userSet <= 30) this.takeChoice(input);
    o.acOn = true;

    if (this.tick < this.fastUntil) {
      // "cool me fast"
      if (input.roomC > this.wishNow + 0.3) {
        this.planNow = this.wishNow;
        this.planMode = Mode.COOL_FAST;
        o.setC = this.heldSet;
        o.mode = Mode.COOL_FAST;
        o.fanSpeed = 1;
        return this.finish(o);
      }
      this.fastUntil = 0; // the room is cool now: back to their temperature at once
      this.settled = true;
      this.forceSend = true;
    }
    if (this.tick < this.holdUntil) {
      // their choice wins for 2 hours
      const p = this.plan(pref);
      this.planNow = p.setC;
      this.planMode = p.mode;
      o.setC = this.heldSet;
      o.mode = Mode.USER_HOLD;
      o.fanSpeed = 0;
      return this.finish(o);
    }

    // How the room follows the setting. Counted against the plan without its own correction (trim).
    const goal = this.plan(pref, false).setC;
    if (input.roomC <= goal + 0.5 || this.onMinutes >= c.settleMinutes) this.settled = true;
    if (this.settled && input.roomC > goal + c.guardAbove) this.hotMinutes += aMinute;
    else if (this.hotMinutes < c.guardMinutes || input.roomC <= goal + 0.5) this.hotMinutes = 0; // helped until it is clearly cooler
    if (input.roomC > goal) this.cameDown = true; // a room that is cold by itself is not the AC's doing
    if (this.cameDown && input.roomC < goal - c.coldBelow) {
      this.coldCount += aMinute;
      if (this.coldCount >= c.coldMinutes) {
        this.coldCount = 0;
        if (this.trim < c.trimMax) this.trim++;
      }
    } else {
      this.coldCount = 0;
      if (input.roomC > goal) this.trim = 0;
    }

    const p = this.plan(pref);
    // a tap lasts until the plan itself moves on, for example from normal hours to the peak
    this.nudgeDone = nudge !== 0 && p.mode !== this.planMode && this.planMode !== Mode.COOL_FAST && this.planMode !== Mode.OFF;
    if (this.nudgeDone) this.forceSend = true;
    this.planNow = p.setC;
    this.planMode = p.mode;
    o.mode = p.mode;
    o.fanSpeed = p.fanSpeed;
    o.setC = clampi(p.setC + (this.nudgeDone ? 0 : nudge), 16, 30);
    return this.finish(o);
  }

  spreadSlot(): number {
    return this.slot;
  }
  /** The plan's setting at the last step, before any tap not yet learned. */
  planSet(): number {
    return this.planNow;
  }
  /** The family's own temperature as the puck knows it now, and the start it is measured against. */
  wishSet(): number {
    return this.wishNow;
  }
  baseSet(): number {
    return this.baseNow;
  }
  /** The plan's setting right now if the learned preference were `pref`. */
  planFor(pref: number): number {
    return this.plan(pref).setC;
  }
  /** What the last choice says about their own temperature in C, or -1 if it says nothing ("cool me fast"). */
  lessonC(): number {
    return this.lesson;
  }
  /** The last step dropped the tap (nudge): the plan has moved on, so the caller forgets it too. */
  nudgeOver(): boolean {
    return this.nudgeDone;
  }
  /** Is this minute inside the evening window in which grid help counts? */
  helpWindow(minute: number): boolean {
    const te = minute < 6 * 60 ? minute + 24 * 60 : minute; // after midnight still counts as the same evening
    return te >= this.cfg.eventStart && te < this.cfg.eventEnd + this.slot;
  }

  /**
   * "Too cold" (dir +1) or "Too warm" (dir -1): 1 C now. `nudge` is for the next step. `wanted` is their own
   * temperature the taps speak for: pass what the taps just before said (-1 = none); it comes back as -1 when there
   * is nothing to learn. A tap also ends a 2-hour choice.
   */
  tap(dir: number, pref: number, nudgeNow: number, wanted: number): { nudge: number; wanted: number } {
    const fast = this.tick < this.fastUntil;
    const held = this.tick < this.holdUntil;
    if (fast && dir < 0) return { nudge: nudgeNow, wanted: -1 }; // already cooling as fast as it can
    let target = this.lastSet + dir;
    let want = -1;
    if ((fast || held) && dir > 0 && this.heldSet < this.wishNow) {
      target = this.plan(pref).setC; // cold after "cool me fast": back to their temperature
    } else {
      want = clampi(held ? this.heldSet + dir : (wanted >= 0 ? wanted : this.wishNow) + dir, this.cfg.wishMin, this.cfg.wishMax);
    }
    this.endHold();
    this.sendNow();
    return { nudge: clampi(target, 16, 30) - this.plan(pref).setC, wanted: want };
  }

  /** The family asked for a change: the next step reaches the AC at once. */
  sendNow(): void {
    this.forceSend = true;
  }
  /** Back to the plan now: a 2-hour choice or a fast cooling ends. True if there was one. */
  endHold(): boolean {
    const had = this.holdUntil > this.tick || this.fastUntil > this.tick;
    this.holdUntil = this.fastUntil = 0;
    return had;
  }

  private wishFor(pref: number): number {
    return clampi(this.baseNow + pref, this.cfg.wishMin, this.cfg.wishMax);
  }

  // The family chose a temperature (app or their own remote). It reaches the AC at once, never after the 5-minute gap.
  private takeChoice(input: Inputs): void {
    const cfg = this.cfg;
    const c = input.userSet;
    this.userActed = true;
    const low = c <= cfg.fastMax && c < this.wishNow;
    // Their remote still shows the low number while the puck holds a comfortable one. "+" on it sends 17 after 16:
    // that means warmer than now, not 17 C.
    const plusPressed =
      !!input.fromRemote && low && this.lastLow > 0 && c > this.lastLow && this.tick >= this.fastUntil && this.lastSet > c;
    this.hotMinutes = this.coldCount = this.trim = 0;
    if (low && input.fromRemote && !this.lastOn && input.roomC <= this.wishNow + 0.3) {
      // switched on with a remote that still shows 16, in a room that is cool already: that is "on", not "colder"
      this.lastLow = c;
      this.lastSet = c;
      this.lastOn = true;
      this.forceSend = true;
      return;
    }
    if (plusPressed) {
      this.heldSet = clampi(this.lastSet + 1, 16, cfg.wishMax);
      this.holdUntil = this.tick + cfg.userHoldMin;
      this.lesson = this.heldSet;
    } else if (low && input.roomC > this.wishNow + 0.3) {
      // the room is still warm: cool it fast, nothing to learn yet
      this.heldSet = c;
      this.fastUntil = this.tick + cfg.fastMinutes;
      this.holdUntil = 0;
    } else {
      // a clear choice: kept for 2 hours and learned
      const fineTuning = low && this.tick < this.holdUntil && this.heldSet <= cfg.fastMax; // 16, then 17: the same wish
      this.holdUntil = this.tick + cfg.userHoldMin; // every new choice starts its 2 hours again
      this.heldSet = c;
      this.fastUntil = 0;
      // low in a cool room: they want it colder than the puck thought, but nobody lives at 16 C: 2 C at a time
      this.lesson = fineTuning ? -1 : clampi(low ? this.wishNow - 2 : c, cfg.wishMin, cfg.wishMax);
    }
    this.lastLow = c <= cfg.fastMax ? c : 0;
    if (input.fromRemote && this.heldSet !== c) {
      this.forceSend = true; // the remote told the AC another number
      this.lastSet = c;
    }
  }

  // The plan for this minute with a learned preference, before taps not yet learned. Changes nothing.
  private plan(pref: number, corrected = true): Outputs {
    const c = this.cfg;
    const o: Outputs = { acOn: true, setC: 24, fanSpeed: 1, sendIr: false, mode: Mode.NORMAL };
    const wish = this.wishFor(pref);
    const t = this.now.minuteOfDay;
    const inPeak = t >= c.peakStart && t < c.peakEnd + this.slot;
    const inEvent = this.now.eventSignal && this.helpWindow(t);
    let set = wish;
    if (corrected && this.hotMinutes >= c.guardMinutes) {
      set = wish - (inEvent || inPeak ? 0 : 1); // comfort first, always
      o.mode = Mode.COMFORT_GUARD;
      o.fanSpeed = 2;
    } else if (inEvent) {
      set = raised(wish, c.helpRaise, c.helpMax);
      o.mode = Mode.EVENT;
    } else if (inPeak) {
      set = raised(wish, c.peakRaise, c.peakMax);
      o.mode = Mode.PEAK;
    } else if (c.preCoolDrop && t >= c.preCoolStart && t < c.peakStart && this.now.roomC > wish) {
      set = wish - c.preCoolDrop;
      o.mode = Mode.PRE_COOL;
    } else if (t >= c.lateStart + this.slot && t < c.lateEnd + this.slot) {
      set = raised(wish, c.lateRaise, c.wishMax);
    }
    if (corrected && o.mode !== Mode.COMFORT_GUARD) {
      set += this.trim;
      // the promise of the peak and of grid help holds for this correction too; a family already warmer than that stays
      const most = o.mode === Mode.PEAK ? c.peakMax : o.mode === Mode.EVENT ? c.helpMax : 30;
      if (set > most) set = Math.max(wish, most);
    }
    o.setC = clampi(set, 16, 30);
    return o;
  }

  private finish(o: Outputs): Outputs {
    const changed = o.acOn !== this.lastOn || (o.acOn && (o.setC !== this.lastSet || o.fanSpeed !== this.lastFan));
    const gapOk =
      this.tick - this.lastSend >= this.cfg.minGapMin ||
      o.acOn !== this.lastOn ||
      o.mode === Mode.COMFORT_GUARD ||
      this.userActed ||
      this.forceSend;
    this.forceSend = false;
    if (changed && gapOk) {
      o.sendIr = true;
      this.lastSend = this.tick;
      this.lastOn = o.acOn;
      this.lastSet = o.setC;
      this.lastFan = o.fanSpeed;
    } else {
      o.setC = this.lastSet; // keep what the AC is really doing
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
    case Mode.COOL_FAST:
      return "COOL FAST";
  }
}
