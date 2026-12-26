// ThandaGrid comfort controller. Pure C++, no Arduino calls, so it is tested on a laptop.
// It decides what the AC and fan should do. The sketch turns that into IR signals.
#pragma once
#include <stdint.h>

namespace tg {

enum Mode : uint8_t { OFF = 0, NORMAL, PRE_COOL, PEAK, EVENT, COMFORT_GUARD, USER_HOLD };

struct Config {
  uint8_t  normalSet     = 27;      // C, with ceiling fan
  uint8_t  peakSet       = 28;      // C, 7 to 11 PM, still comfortable with fan
  uint8_t  preCoolSet    = 25;      // C, short pre cool before the evening
  uint8_t  humidDrop     = 1;       // humid air feels hotter, so go 1 C lower
  uint8_t  humidRH       = 70;      // % above which the room counts as humid
  float    guardTemp     = 28.5f;   // if room stays above this, comfort wins
  uint8_t  guardMinutes  = 10;
  uint16_t preCoolStart  = 17 * 60 + 30;
  uint16_t peakStart     = 19 * 60;
  uint16_t peakEnd       = 23 * 60;
  uint8_t  spreadMinutes = 45;      // homes leave the peak setting spread over this many minutes
  uint16_t eventStart    = 18 * 60 + 30;  // DISCOM event: 28 C from 6:30 PM (before pre cool)
  uint16_t eventEnd      = 24 * 60;       // ... to midnight, each home ends within its spread slot
  uint16_t userHoldMin   = 120;     // respect a manual remote change for 2 hours
  uint8_t  minGapMin     = 5;       // never send IR more often than this
  // Personal comfort, learned from this family (tg_learn.h): how far the plan may move for them, in C.
  int8_t   prefMaxCooler = 4;       // normal hours: the family's learned preference may go 4 C cooler ...
  int8_t   prefMaxWarmer = 3;       // ... or 3 C warmer than the plan (never above 30 C)
  int8_t   peakMaxCooler = 1;       // 7 to 11 PM and DISCOM events: at most 1 C cooler (each degree costs power) ...
  int8_t   peakMaxWarmer = 2;       // ... and up to 2 C warmer, which saves even more
};

struct Inputs {
  float    roomC;         // room sensor
  uint8_t  roomRH;        // room sensor
  bool     acWanted;      // family has the AC switched on (app, schedule or their own remote)
  int8_t   userSet;       // set temperature the family pressed on their own remote, -1 if none
  bool     eventSignal;   // DISCOM asked for help on this feeder
  uint16_t minuteOfDay;
  int8_t   prefOffset;    // this family's learned preference in C against the plan (minus = cooler), 0 if none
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
  }

  Outputs step(const Inputs& in) {
    Outputs o{false, lastSet, 0, false, OFF};
    tick++;

    userActed = false;
    if (!in.acWanted) {                                   // AC off: nothing to do
      hotMinutes = 0;
      o.acOn = false; o.mode = OFF;
      return finish(o);
    }
    if (in.userSet >= 16 && in.userSet <= 30) {   // the family chose a setting (app or their own remote)
      holdUntil = tick + cfg.userHoldMin;         // every new choice starts its 2 hours again
      heldSet = (uint8_t)in.userSet;
      userActed = true;                            // ... and reaches the AC at once, never after the 5-minute gap
    }
    o.acOn = true;
    const uint8_t humid = in.roomRH >= cfg.humidRH ? cfg.humidDrop : 0;

    if (tick < holdUntil) {                               // their choice wins for 2 hours
      planNow = choose(in, humid).setC;                   // what the plan would set: their choice is learned against it
      o.setC = heldSet; o.mode = USER_HOLD; o.fanSpeed = 0;
      return finish(o);
    }
    hotMinutes = in.roomC > cfg.guardTemp ? hotMinutes + 1 : 0;

    const Outputs plan = choose(in, humid);
    planNow = plan.setC;
    o.mode = plan.mode;
    o.fanSpeed = plan.fanSpeed;
    int set = plan.setC + allowedOffset(plan.mode, in.prefOffset);   // the family's learned preference, within limits
    o.setC = (uint8_t)(set < 16 ? 16 : set > 30 ? 30 : set);
    return finish(o);
  }

  uint8_t spreadSlot() const { return slot; }

  /** The plan's own setting at the last step, before this family's preference. */
  uint8_t planSet() const { return planNow; }

  /** The family asked for a change ("Too cold", "Too warm", back to plan): the next step reaches the AC at once,
   *  also in the first minutes after a restart (the 5-minute gap counts from the last send). */
  void sendNow() { forceSend = true; }

  /** One puck, many rooms: what this room's AC was doing, kept while another room is in use. */
  struct Saved {
    uint8_t lastSet = 27, heldSet = 27, lastFan = 0;
    bool lastOn = false;
    uint16_t holdLeftMin = 0;   // minutes left of the family's 2-hour choice
  };
  Saved save() const {
    Saved s;
    s.lastSet = lastSet; s.heldSet = heldSet; s.lastFan = lastFan; s.lastOn = lastOn;
    const uint32_t left = holdUntil > tick ? holdUntil - tick : 0;
    s.holdLeftMin = (uint16_t)(left > 65535u ? 65535u : left);
    return s;
  }
  /** Back to a room: its AC is assumed to be as it was left, so nothing is sent for the switch itself. */
  void restore(const Saved& s) {
    lastSet = s.lastSet; heldSet = s.heldSet; lastFan = s.lastFan; lastOn = s.lastOn;
    holdUntil = s.holdLeftMin ? tick + s.holdLeftMin : 0;
    hotMinutes = 0; forceSend = false;
  }

  /** How much of the family's preference a mode allows. Peak and DISCOM: at most 1 C cooler, 2 C warmer.
   *  Comfort guard and pre cool only ever cool more. */
  int8_t allowedOffset(Mode m, int8_t pref) const {
    int8_t lo = (int8_t)-cfg.prefMaxCooler, hi = cfg.prefMaxWarmer;
    if (m == PEAK || m == EVENT) { lo = (int8_t)-cfg.peakMaxCooler; hi = cfg.peakMaxWarmer; }
    else if (m == COMFORT_GUARD || m == PRE_COOL) hi = 0;
    return pref < lo ? lo : pref > hi ? hi : pref;
  }

 private:
  Config cfg;
  uint8_t slot = 0, lastSet = 27, heldSet = 27, lastFan = 0, planNow = 27;
  bool lastOn = false, userActed = false, forceSend = false;
  uint32_t tick = 0, lastSend = 0, holdUntil = 0;
  uint16_t hotMinutes = 0;

  // The plan for this minute, before the family's preference. Reads hotMinutes, changes nothing.
  Outputs choose(const Inputs& in, uint8_t humid) const {
    Outputs o{true, 27, 1, false, NORMAL};
    const uint16_t t = in.minuteOfDay;
    const bool inPeak = t >= cfg.peakStart && t < cfg.peakEnd + slot;
    const uint16_t te = t < 6 * 60 ? t + 24 * 60 : t;    // after midnight still counts as the same evening
    const bool inEvent = in.eventSignal && te >= cfg.eventStart && te < cfg.eventEnd + slot;
    if (inEvent && hotMinutes < cfg.guardMinutes) {      // DISCOM event: 28 C held longer, wins over pre cool
      o.setC = (uint8_t)(cfg.peakSet - humid); o.mode = EVENT;
      // the fan stays on low: a faster fan would add load in the peak and did not add comfort hours in our simulation
    } else if (t >= cfg.preCoolStart && t < cfg.peakStart && in.roomC > cfg.normalSet) {
      o.setC = cfg.preCoolSet; o.mode = PRE_COOL;           // already the coolest setting
    } else if (hotMinutes >= cfg.guardMinutes) {          // comfort first, always
      o.setC = (uint8_t)(cfg.normalSet - 1 - humid); o.mode = COMFORT_GUARD; o.fanSpeed = 2;
    } else if (inPeak) {
      o.setC = (uint8_t)(cfg.peakSet - humid); o.mode = PEAK;
    } else {
      o.setC = (uint8_t)(cfg.normalSet - humid); o.mode = NORMAL;
    }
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
  }
  return "?";
}

}  // namespace tg
