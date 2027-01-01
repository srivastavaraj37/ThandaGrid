// ThandaGrid comfort controller. Pure C++, no Arduino calls, so it is tested on a laptop.
// It decides what the AC and fan should do. The sketch turns that into IR signals.
//
// There is no fixed temperature for everyone. Every home starts at 24 C (the most common setting in India, and in
// real comfort votes from India the start that a trained model could not beat, see ml/) and moves to the family's
// own temperature as the puck learns it (tg_learn.h). The rules then only move around that temperature:
//   normal hours       the family's own temperature (1 C cooler in very humid air)
//   2 AM to 7 AM       1 C warmer: people feel cold after hours of sleep, and nobody has to wake up for it
//   7 to 11 PM         2 C warmer, never above 26 C
//   grid help          3 C warmer, never above 27 C
//   16 to 20 C pressed "cool me fast": the AC gets that number at once, and when the room sensor says the room is
//                      at the family's temperature the puck goes back to it. Pressed again in a cool room, they
//                      really want it colder: obeyed for 2 hours, and learned.
#pragma once
#include <stdint.h>

namespace tg {

enum Mode : uint8_t { OFF = 0, NORMAL, PRE_COOL, PEAK, EVENT, COMFORT_GUARD, USER_HOLD, COOL_FAST };

struct Config {
  uint8_t  startSet      = 24;      // C, before anything is learned
  uint8_t  wishMin       = 18;      // the learned temperature stays between these
  uint8_t  wishMax       = 30;
  uint8_t  humidDrop     = 1;       // very humid air feels a little hotter, so go 1 C lower
  uint8_t  humidRH       = 80;      // % from which the room counts as very humid ...
  uint8_t  humidOffRH    = 75;      // ... until it is back below this
  uint8_t  peakRaise     = 2;       // C above the family's temperature, 7 to 11 PM ...
  uint8_t  peakMax       = 26;      // ... but never set above this for the peak
  uint8_t  helpRaise     = 3;       // C above the family's temperature while they help the grid ...
  uint8_t  helpMax       = 27;      // ... but never set above this for it
  uint8_t  lateRaise     = 1;       // C warmer late at night, while they sleep
  uint16_t lateStart     = 2 * 60;
  uint16_t lateEnd       = 7 * 60;
  uint8_t  preCoolDrop   = 0;       // C cooler before the evening peak: 0 = off (it cost more energy than it saved)
  uint16_t preCoolStart  = 17 * 60 + 30;
  uint16_t peakStart     = 19 * 60;
  uint16_t peakEnd       = 23 * 60;
  uint8_t  spreadMinutes = 45;      // homes leave the peak setting spread over this many minutes
  uint16_t eventStart    = 18 * 60 + 30;  // grid help counts from 6:30 PM
  uint16_t eventEnd      = 24 * 60;       // ... to midnight, each home ends within its spread slot
  float    guardAbove    = 1.5f;    // room this far above the setting: the AC is not keeping up, comfort wins
  uint8_t  guardMinutes  = 10;
  uint8_t  settleMinutes = 45;      // time an AC gets to cool a hot room before that counts
  float    coldBelow     = 1.5f;    // room this far below the setting (the AC's own sensor reads warmer than the bed)
  uint8_t  coldMinutes   = 20;      // ... for this long: 1 C warmer
  uint8_t  trimMax       = 2;
  uint8_t  fastMax       = 20;      // C: a choice from 16 to this means "cool me fast"
  uint8_t  fastMinutes   = 60;      // and ends after this at the latest
  uint16_t userHoldMin   = 120;     // respect a manual change for 2 hours
  uint8_t  minGapMin     = 5;       // never send IR more often than this
};

struct Inputs {
  float    roomC;         // room sensor
  uint8_t  roomRH;        // room sensor
  bool     acWanted;      // family has the AC switched on (app, schedule or their own remote)
  int8_t   userSet;       // set temperature the family chose, -1 if none
  bool     eventSignal;   // DISCOM asked for help on this feeder
  uint16_t minuteOfDay;
  int8_t   prefOffset;    // learned: this family's temperature against the start, in C (minus = cooler)
  int8_t   nudge;         // "Too cold" / "Too warm" taps not yet learned, in C on the setting itself
  bool     fromRemote;    // the choice came from their own remote (which already told the AC)
  // from the comfort brain (tg_brain.h); without it (-1) the fixed rules above count
  int8_t   brain;         // the setting its whole-day plan wants now
  int8_t   own;           // the family's own temperature as it knows it
  uint8_t  top;           // never set above this, unless the family likes it warmer
  bool     oldNumber;     // their remote shows the same number as before: a switch-on, not a new choice

  Inputs(float room = 0, uint8_t rh = 0, bool on = false, int8_t set = -1, bool event = false, uint16_t minute = 0, int8_t pref = 0,
         int8_t tap = 0, bool remote = false, int8_t brain_ = -1, int8_t own_ = -1, uint8_t top_ = 27, bool old = false)
    : roomC(room), roomRH(rh), acWanted(on), userSet(set), eventSignal(event), minuteOfDay(minute), prefOffset(pref), nudge(tap),
      fromRemote(remote), brain(brain_), own(own_), top(top_), oldNumber(old) {}
};

struct Outputs {
  bool    acOn;
  uint8_t setC;
  uint8_t fanSpeed;       // 0 off, 1 low, 2 medium (medium only for the comfort guard)
  bool    sendIr;         // true when the AC needs a new command
  Mode    mode;
};

class Controller {
 public:
  explicit Controller(uint32_t deviceId, Config c = Config()) : cfg(c) {
    uint32_t s = deviceId * 2654435761u + 7;
    s = s * 1664525u + 1013904223u;
    slot = (s >> 16) % (cfg.spreadMinutes + 1);
    lastSet = heldSet = planNow = wishNow = baseNow = cfg.startSet;
  }

  /** One minute of the rules. `extra`: the family pressed something between two minutes, so no minute is counted. */
  Outputs step(const Inputs& in, bool extra = false) {
    Outputs o{false, lastSet, 0, false, OFF};
    const uint8_t aMinute = extra ? 0 : 1;
    tick += aMinute;

    userActed = false;
    lesson = -1;
    nudgeDone = false;
    now = in;
    if (!in.acWanted) {                                   // AC off: nothing to do
      hotMinutes = coldCount = trim = 0;
      onMinutes = 0; settled = cameDown = false; fastUntil = 0; lastLow = 0;
      o.acOn = false; o.mode = planMode = OFF;
      return finish(o);
    }
    if (onMinutes < 60000) onMinutes += aMinute;
    if (in.roomRH >= cfg.humidRH) humidNow = true;
    else if (in.roomRH < cfg.humidOffRH) humidNow = false;
    baseNow = (uint8_t)(cfg.startSet - (humidNow ? cfg.humidDrop : 0));
    wishNow = in.brain >= 0 && in.own >= 0 ? (uint8_t)clampi(in.own, cfg.wishMin, cfg.wishMax) : wishFor(in.prefOffset);

    if (in.userSet >= 16 && in.userSet <= 30) takeChoice(in);
    o.acOn = true;

    if (tick < fastUntil) {                               // "cool me fast"
      // a switch-on with the same low number as always: cool fast, but only down to where the plan goes on
      const float until = fastOld && in.brain > wishNow ? in.brain + 0.3f : wishNow + 0.3f;
      if (in.roomC > until) {
        planNow = wishNow;
        planMode = COOL_FAST;
        o.setC = heldSet; o.mode = COOL_FAST; o.fanSpeed = 1;
        return finish(o);
      }
      fastUntil = 0; settled = true; forceSend = true;    // the room is cool now: back to their temperature at once
    }
    if (tick < holdUntil) {                               // their choice wins for 2 hours
      const Outputs p = plan(in.prefOffset);
      planNow = p.setC; planMode = p.mode;
      o.setC = heldSet; o.mode = USER_HOLD; o.fanSpeed = 0;
      return finish(o);
    }

    // How the room follows the setting. Counted against the plan without its own correction (trim).
    const int goal = plan(in.prefOffset, false).setC;
    if (in.roomC <= goal + 0.5f || onMinutes >= cfg.settleMinutes) settled = true;
    if (settled && in.roomC > goal + cfg.guardAbove) hotMinutes += hotMinutes < 60000 ? aMinute : 0;
    else if (hotMinutes < cfg.guardMinutes || in.roomC <= goal + 0.5f) hotMinutes = 0;   // helped until it is clearly cooler
    if (in.roomC > goal) cameDown = true;                 // a room that is cold by itself is not the AC's doing
    if (cameDown && in.roomC < goal - cfg.coldBelow) {
      if ((coldCount += aMinute) >= cfg.coldMinutes) { coldCount = 0; if (trim < cfg.trimMax) trim++; }
    } else {
      coldCount = 0;
      if (in.roomC > goal) trim = 0;
    }

    const Outputs p = plan(in.prefOffset);
    // a tap lasts until the plan itself moves on, for example from normal hours to the peak
    nudgeDone = in.nudge && p.mode != planMode && planMode != COOL_FAST && planMode != OFF;
    if (nudgeDone) forceSend = true;
    planNow = p.setC; planMode = p.mode;
    o.mode = p.mode;
    o.fanSpeed = p.fanSpeed;
    o.setC = (uint8_t)clampi((int)p.setC + (nudgeDone ? 0 : in.nudge), 16, 30);
    return finish(o);
  }

  uint8_t spreadSlot() const { return slot; }

  /** The plan's setting at the last step, before any tap not yet learned. */
  uint8_t planSet() const { return planNow; }
  /** The family's own temperature as the puck knows it now, and the start it is measured against. */
  uint8_t wishSet() const { return wishNow; }
  uint8_t baseSet() const { return baseNow; }
  /** The plan's setting right now if the learned preference were `pref`. */
  uint8_t planFor(int8_t pref) const { return plan(pref).setC; }
  /** The brain changed its plan between two steps (it just learned something). */
  void newPlan(int8_t brain, int8_t own) { if (now.brain >= 0) { now.brain = brain; now.own = own; } }
  /** What the last choice says about their own temperature in C, or -1 if it says nothing ("cool me fast"). */
  int8_t lessonC() const { return lesson; }
  /** The last step dropped the tap (nudge): the plan has moved on, so the caller forgets it too. */
  bool nudgeOver() const { return nudgeDone; }
  /** Is this minute inside the evening window in which grid help counts? */
  bool helpWindow(uint16_t minute) const {
    const uint16_t te = minute < 6 * 60 ? minute + 24 * 60 : minute;   // after midnight still counts as the same evening
    return te >= cfg.eventStart && te < cfg.eventEnd + slot;
  }

  /** "Too cold" (dir +1) or "Too warm" (dir -1): 1 C now. Returns the nudge to use from the next step. `wanted` is
   *  their own temperature it speaks for: it comes in as the taps just before said (-1 = none), and goes out as -1
   *  when there is nothing to learn. A tap also ends a 2-hour choice. */
  int8_t tap(int dir, int8_t pref, int8_t nudgeNow, int8_t& wanted) {
    const bool fast = tick < fastUntil, held = tick < holdUntil;
    if (fast && dir < 0) { wanted = -1; return nudgeNow; }              // already cooling as fast as it can
    int target = lastSet + dir;
    if ((fast || held) && dir > 0 && heldSet < wishNow) {              // cold after "cool me fast": back to their temperature
      wanted = -1;
      target = plan(pref).setC;
    } else {
      wanted = (int8_t)clampi(held ? heldSet + dir : (wanted >= 0 ? wanted : wishNow) + dir, cfg.wishMin, cfg.wishMax);
    }
    endHold();
    sendNow();
    return (int8_t)(clampi(target, 16, 30) - plan(pref).setC);
  }

  /** The family asked for a change ("Too cold", "Too warm", back to plan): the next step reaches the AC at once,
   *  also in the first minutes after a restart (the 5-minute gap counts from the last send). */
  void sendNow() { forceSend = true; }
  /** Back to the plan now: a 2-hour choice or a fast cooling ends. True if there was one. */
  bool endHold() {
    const bool had = holdUntil > tick || fastUntil > tick;
    holdUntil = fastUntil = 0;
    return had;
  }

  /** One puck, many rooms: what this room's AC was doing, kept while another room is in use. */
  struct Saved {
    uint8_t lastSet = 24, heldSet = 24, lastFan = 0, lastLow = 0;
    bool lastOn = false;
    uint16_t holdLeftMin = 0;   // minutes left of the family's 2-hour choice
    uint16_t fastLeftMin = 0;   // minutes left of a fast cooling
  };
  Saved save() const {
    Saved s;
    s.lastSet = lastSet; s.heldSet = heldSet; s.lastFan = lastFan; s.lastOn = lastOn; s.lastLow = lastLow;
    const uint32_t left = holdUntil > tick ? holdUntil - tick : 0;
    s.holdLeftMin = (uint16_t)(left > 65535u ? 65535u : left);
    s.fastLeftMin = (uint16_t)(fastUntil > tick ? fastUntil - tick : 0);
    return s;
  }
  /** Back to a room: its AC is assumed to be as it was left, so nothing is sent for the switch itself. */
  void restore(const Saved& s) {
    lastSet = s.lastSet; heldSet = s.heldSet; lastFan = s.lastFan; lastOn = s.lastOn; lastLow = s.lastLow;
    holdUntil = s.holdLeftMin ? tick + s.holdLeftMin : 0;
    fastUntil = s.fastLeftMin ? tick + s.fastLeftMin : 0;
    hotMinutes = coldCount = trim = 0; onMinutes = 0; settled = cameDown = false; forceSend = false; planMode = OFF;
  }

 private:
  Config cfg;
  Inputs now{};
  uint8_t slot = 0, lastSet = 24, heldSet = 24, lastFan = 0, planNow = 24, wishNow = 24, baseNow = 24, lastLow = 0;
  uint8_t coldCount = 0, trim = 0;
  int8_t lesson = -1;
  Mode planMode = OFF;
  bool nudgeDone = false;
  bool lastOn = false, userActed = false, forceSend = false, humidNow = false, settled = false, cameDown = false, fastOld = false;
  uint32_t tick = 0, lastSend = 0, holdUntil = 0, fastUntil = 0;
  uint16_t hotMinutes = 0, onMinutes = 0;

  static int clampi(int v, int lo, int hi) { return v < lo ? lo : v > hi ? hi : v; }
  uint8_t wishFor(int8_t pref) const { return (uint8_t)clampi((int)baseNow + pref, cfg.wishMin, cfg.wishMax); }
  /** `raise` C above the family's temperature, never set above `most`; a family already warmer than that stays. */
  static uint8_t raised(uint8_t wish, uint8_t raise, uint8_t most) {
    const int s = wish + raise;
    return (uint8_t)(wish >= most ? wish : s > most ? most : s);
  }

  // The family chose a temperature (app or their own remote). It reaches the AC at once, never after the 5-minute gap.
  void takeChoice(const Inputs& in) {
    const uint8_t c = (uint8_t)in.userSet;
    userActed = true;
    const bool low = c <= cfg.fastMax && c < wishNow;
    // Their remote still shows the low number while the puck holds a comfortable one. "+" on it sends 17 after 16:
    // that means warmer than now, not 17 C.
    const bool plusPressed = in.fromRemote && low && lastLow && c > lastLow && tick >= fastUntil && lastSet > c;
    hotMinutes = coldCount = trim = 0;
    // With the brain the setting is often above their own temperature on purpose: the room is "still warm" only if it
    // has not even reached that setting yet. A low number in a room that has is a clear choice.
    const float cool = in.brain >= 0 && lastOn && lastSet > wishNow ? lastSet + 0.5f : wishNow + 0.3f;
    if (in.fromRemote && !lastOn && ((low && in.roomC <= wishNow + 0.3f) || (in.brain >= 0 && !low && in.oldNumber))) {
      // switched on with a remote that still shows 16, in a room that is cool already: that is "on", not "colder".
      // The same for any number it already showed last time: a remote sends its old number with every "on".
      lastLow = c; lastSet = c; lastOn = true; forceSend = true;
      return;
    }
    if (plusPressed) {
      heldSet = (uint8_t)clampi(lastSet + 1, 16, cfg.wishMax);
      holdUntil = tick + cfg.userHoldMin;
      lesson = (int8_t)heldSet;
    } else if (low && in.roomC > cool) {         // the room is still warm: cool it fast, nothing to learn yet
      heldSet = c;
      fastUntil = tick + cfg.fastMinutes;
      fastOld = in.brain >= 0 && in.fromRemote && !lastOn && in.oldNumber;
      holdUntil = 0;
    } else {                                               // a clear choice: kept for 2 hours and learned
      const bool fineTuning = low && tick < holdUntil && heldSet <= cfg.fastMax;   // 16, then 17: the same wish
      holdUntil = tick + cfg.userHoldMin;                  // every new choice starts its 2 hours again
      heldSet = c;
      fastUntil = 0;
      // low in a cool room: they want it colder than the puck thought, but nobody lives at 16 C: 2 C at a time
      lesson = fineTuning ? -1 : (int8_t)clampi(low ? wishNow - 2 : c, cfg.wishMin, cfg.wishMax);
    }
    lastLow = c <= cfg.fastMax ? c : 0;
    if (in.fromRemote && heldSet != c) forceSend = true, lastSet = c;   // the remote told the AC another number
  }

  // The plan for this minute with a learned preference, before taps not yet learned. Changes nothing.
  Outputs plan(int8_t pref, bool corrected = true) const {
    Outputs o{true, 24, 1, false, NORMAL};
    const bool smart = now.brain >= 0;
    const uint8_t wish = smart && now.own >= 0 ? (uint8_t)clampi(now.own, cfg.wishMin, cfg.wishMax) : wishFor(pref);
    const uint8_t helpTop = smart && now.top < cfg.helpMax ? now.top : cfg.helpMax;
    const uint16_t t = now.minuteOfDay;
    const bool inPeak = t >= cfg.peakStart && t < cfg.peakEnd + slot;
    const bool inEvent = now.eventSignal && helpWindow(t);
    int set = wish;
    if (corrected && hotMinutes >= cfg.guardMinutes) {   // comfort first, always
      set = wish - (inEvent || inPeak ? 0 : 1); o.mode = COMFORT_GUARD; o.fanSpeed = 2;
    } else if (inEvent) {
      set = raised(wish, cfg.helpRaise, helpTop); o.mode = EVENT;
      if (smart && now.brain > set) set = now.brain;
    } else if (smart) {
      set = now.brain; o.mode = inPeak ? PEAK : NORMAL;
    } else if (inPeak) {
      set = raised(wish, cfg.peakRaise, cfg.peakMax); o.mode = PEAK;
    } else if (cfg.preCoolDrop && t >= cfg.preCoolStart && t < cfg.peakStart && now.roomC > wish) {
      set = wish - cfg.preCoolDrop; o.mode = PRE_COOL;
    } else if (t >= cfg.lateStart + slot && t < cfg.lateEnd + slot) {
      set = raised(wish, cfg.lateRaise, cfg.wishMax);
    }
    if (corrected && o.mode != COMFORT_GUARD) {
      set += trim;
      // the promise of the peak and of grid help holds for this correction too; a family already warmer than that stays
      const uint8_t most = smart ? now.top : o.mode == PEAK ? cfg.peakMax : o.mode == EVENT ? cfg.helpMax : 30;
      const int floor_ = smart && now.brain > wish ? now.brain : wish;
      if (set > most) set = floor_ > most ? floor_ : most;
    }
    o.setC = (uint8_t)clampi(set, 16, 30);
    return o;
  }

  Outputs finish(Outputs o) {
    const bool changed = o.acOn != lastOn || (o.acOn && (o.setC != lastSet || o.fanSpeed != lastFan));
    const bool gapOk = tick - lastSend >= cfg.minGapMin || o.acOn != lastOn || o.mode == COMFORT_GUARD || userActed || forceSend;
    forceSend = false;
    if (changed && gapOk) {
      o.sendIr = true; lastSend = tick;
      lastOn = o.acOn; lastSet = o.setC; lastFan = o.fanSpeed;
    } else {
      o.setC = lastSet; o.fanSpeed = lastFan;            // keep what the AC is really doing
    }
    return o;
  }
};

inline const char* modeName(Mode m) {
  switch (m) {
    case OFF: return "AC OFF";
    case NORMAL: return "NORMAL";
    case PRE_COOL: return "PRE COOL";
    case PEAK: return "PEAK SAVE";
    case EVENT: return "GRID HELP";
    case COMFORT_GUARD: return "COMFORT";
    case USER_HOLD: return "YOUR SETTING";
    case COOL_FAST: return "COOL FAST";
  }
  return "?";
}

}  // namespace tg
