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
};

struct Inputs {
  float    roomC;         // SHT31
  uint8_t  roomRH;        // SHT31
  bool     acWanted;      // family has the AC switched on (app, schedule or their own remote)
  int8_t   userSet;       // set temperature the family pressed on their own remote, -1 if none
  bool     eventSignal;   // DISCOM asked for help on this feeder
  uint16_t minuteOfDay;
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
    const uint16_t t = in.minuteOfDay;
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
    o.fanSpeed = 1;
    const uint8_t humid = in.roomRH >= cfg.humidRH ? cfg.humidDrop : 0;

    if (tick < holdUntil) {                               // their choice wins for 2 hours
      o.setC = heldSet; o.mode = USER_HOLD; o.fanSpeed = 0;
      return finish(o);
    }
    hotMinutes = in.roomC > cfg.guardTemp ? hotMinutes + 1 : 0;

    const bool inPeak = t >= cfg.peakStart && t < cfg.peakEnd + slot;
    const uint16_t te = t < 6 * 60 ? t + 24 * 60 : t;    // after midnight still counts as the same evening
    const bool inEvent = in.eventSignal && te >= cfg.eventStart && te < cfg.eventEnd + slot;
    if (inEvent && hotMinutes < cfg.guardMinutes) {      // DISCOM event: 28 C held longer, wins over pre cool
      o.setC = (uint8_t)(cfg.peakSet - humid); o.mode = EVENT;                   // fan stays low
    } else if (t >= cfg.preCoolStart && t < cfg.peakStart && in.roomC > cfg.normalSet) {
      o.setC = cfg.preCoolSet; o.mode = PRE_COOL;           // already the coolest setting
    } else if (hotMinutes >= cfg.guardMinutes) {          // comfort first, always
      o.setC = (uint8_t)(cfg.normalSet - 1 - humid); o.mode = COMFORT_GUARD; o.fanSpeed = 2;
    } else if (inPeak) {
      o.setC = (uint8_t)(cfg.peakSet - humid); o.mode = PEAK;
    } else {
      o.setC = (uint8_t)(cfg.normalSet - humid); o.mode = NORMAL;
    }
    return finish(o);
  }

  uint8_t spreadSlot() const { return slot; }

 private:
  Config cfg;
  uint8_t slot = 0, lastSet = 27, heldSet = 27, lastFan = 0;
  bool lastOn = false, userActed = false;
  uint32_t tick = 0, lastSend = 0, holdUntil = 0;
  uint16_t hotMinutes = 0;

  Outputs finish(Outputs o) {
    const bool changed = o.acOn != lastOn || (o.acOn && (o.setC != lastSet || o.fanSpeed != lastFan));
    const bool gapOk = tick - lastSend >= cfg.minGapMin || o.acOn != lastOn || o.mode == COMFORT_GUARD || userActed;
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
