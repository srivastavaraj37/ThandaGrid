// The AC's own fan, and how fast this room cools and warms. Pure C++, no Arduino calls, so it is tested on a laptop.
// The temperature rules (tg_logic.h) are not changed by anything here: the fan only follows them.
//   the room is hot, or "cool me fast"     fan high: the room cools sooner
//   damp air                               fan low: slower air over the cold coil takes more water out
//   evening peak or grid help, dry air     fan medium: moving air feels cooler while the setting is a little warmer
//   the family chose a setting themselves  the fan is left to the AC
// Nothing here is counted as an energy saving: there is no power meter on the puck.
#pragma once
#include <math.h>
#include <stdint.h>
#include "tg_logic.h"

namespace tg {

enum AcFan : uint8_t { AC_FAN_AUTO = 0, AC_FAN_LOW, AC_FAN_MEDIUM, AC_FAN_HIGH };

class AcFanRule {
 public:
  // Called with every rule step. Bands around each limit keep the fan from going up and down.
  AcFan step(bool acOn, Mode mode, float roomC, uint8_t setC, uint8_t rh) {
    if (!acOn || isnan(roomC)) { hot = false; damp = false; return AC_FAN_AUTO; }
    if (rh >= 70) damp = true; else if (rh < 65) damp = false;
    const float above = roomC - (float)setC;
    if (above >= 3.0f) hot = true; else if (above < 1.0f) hot = false;
    if (mode == USER_HOLD) return AC_FAN_AUTO;
    if (mode == COOL_FAST || mode == COMFORT_GUARD || hot) return AC_FAN_HIGH;
    if (damp) return AC_FAN_LOW;
    if (mode == PEAK || mode == EVENT) return AC_FAN_MEDIUM;
    return AC_FAN_AUTO;
  }
 private:
  bool hot = false, damp = false;
};

// Minutes this room needs for 1 C: cooler with the AC on, warmer after it is switched off. Measured by the puck's own
// sensor, so room size, sun, floor and the AC's power are all in it and nobody has to type them in.
struct RoomPace {
  float coolMin = 0, warmMin = 0;     // 0 = not measured yet
  uint16_t coolN = 0, warmN = 0;      // from how many runs
};

class PaceMeter {
 public:
  RoomPace pace;
  // One real minute. True when a new run was measured (time to save).
  bool minute(bool acOn, float roomC, uint8_t setC) {
    bool learned = false;
    if (isnan(roomC)) { stop(); wasOn = acOn; return false; }
    if (acOn) {
      if (run == WARM) stop();
      if (run == NONE && roomC >= setC + 1.0f) begin(COOL, roomC);
      else if (run == COOL) {
        mins++;
        if (roomC > from) { from = roomC; mins = 0; }                      // still getting warmer: counts from the top
        const bool there = roomC <= setC + 0.5f, enough = from - roomC >= 3.0f;
        if (there || enough || mins >= 90) { learned = take(from - roomC, pace.coolMin, pace.coolN); stop(); }
      }
    } else {
      if (run == COOL) { learned = take(from - roomC, pace.coolMin, pace.coolN); stop(); }
      if (run == NONE && wasOn) begin(WARM, roomC);
      else if (run == WARM) {
        mins++;
        if (roomC < from) { from = roomC; mins = 0; }
        if (roomC - from >= 1.0f || mins >= 180) { learned = take(roomC - from, pace.warmMin, pace.warmN) || learned; stop(); }
      }
    }
    wasOn = acOn;
    return learned;
  }
  void stop() { run = NONE; mins = 0; }
 private:
  enum Run : uint8_t { NONE, COOL, WARM } run = NONE;
  float from = 0;
  uint16_t mins = 0;
  bool wasOn = false;
  void begin(Run r, float c) { run = r; from = c; mins = 0; }
  bool take(float change, float& avg, uint16_t& n) {
    if (change < 0.95f || mins < 2) return false;                          // less than about 1 C says nothing
    const float m = (float)mins / change;
    if (m < 1.0f || m > 180.0f) return false;
    avg = n ? avg * 0.7f + m * 0.3f : m;                                   // the newest runs count most
    if (n < 60000) n++;
    return true;
  }
};

}  // namespace tg
