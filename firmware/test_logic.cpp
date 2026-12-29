// Unit tests for tg_logic.h   build: g++ -std=c++17 test_logic.cpp -o t && ./t
#include "ThandaPuck/tg_logic.h"
#include <cstdio>
using namespace tg;
static int fails = 0, total = 0;
#define CHECK(c, msg) do { total++; if (!(c)) { fails++; std::printf("FAIL  %s\n", msg); } else std::printf("ok    %s\n", msg); } while (0)

// room C, humidity, minute, DISCOM event, AC on, number the family chose, learned preference, tap, from the remote
Inputs in(float c, int rh, int minute, bool event = false, bool on = true, int userSet = -1, int pref = 0, int nudge = 0, bool remote = false) {
  return Inputs{c, (uint8_t)rh, on, (int8_t)userSet, event, (uint16_t)(minute % 1440), (int8_t)pref, (int8_t)nudge, remote};
}
// run the controller minute by minute and return the last output
Outputs runTo(Controller& k, int from, int to, float c, int rh, bool event = false, int pref = 0) {
  Outputs o{};
  for (int m = from; m < to; m++) o = k.step(in(c, rh, m, event, true, -1, pref));
  return o;
}
const int H = 60;

int main() {
  std::printf("-- the family's own temperature --\n");
  { Controller k(1); auto o = runTo(k, 14 * H, 14 * H + 10, 24.5f, 50);
    CHECK(o.acOn && o.setC == 24 && o.mode == NORMAL, "new home, normal hours: starts at 24 C"); }
  { Controller k(1); auto o = runTo(k, 14 * H, 14 * H + 10, 22.5f, 50, false, -2);
    CHECK(o.setC == 22, "family that likes 22 C: 22 C"); }
  { Controller k(1); auto o = runTo(k, 14 * H, 14 * H + 10, 24.0f, 85);
    CHECK(o.setC == 23, "very humid room (85%): 1 C cooler"); }
  { Controller k(1); auto o = runTo(k, 14 * H, 14 * H + 10, 24.0f, 70);
    CHECK(o.setC == 24, "70% humidity: no change"); }
  { Controller k(1); int sends = 0;
    for (int m = 0; m < 60; m++) sends += k.step(in(24.0f, m % 2 ? 79 : 81, 14 * H + m)).sendIr;
    CHECK(sends <= 2, "humidity hovering around 80%: the AC is not told again and again"); }
  { Controller k(1); auto o = runTo(k, 14 * H, 14 * H + 10, 24.0f, 50, false, -9);
    Controller j(1); auto p = runTo(j, 14 * H, 14 * H + 10, 28.0f, 50, false, 9);
    CHECK(o.setC == 18 && p.setC == 30, "the learned temperature stays between 18 and 30 C"); }

  std::printf("-- evening peak and grid help --\n");
  { Controller k(1); auto o = runTo(k, 20 * H, 20 * H + 10, 25.5f, 50);
    CHECK(o.setC == 26 && o.mode == PEAK, "8 PM, likes 24 C: 26 C"); }
  { Controller k(1); auto o = runTo(k, 20 * H, 20 * H + 10, 24.0f, 50, false, -2);
    CHECK(o.setC == 24, "8 PM, likes 22 C: 24 C"); }
  { Controller k(1); auto o = runTo(k, 20 * H, 20 * H + 10, 25.5f, 50, false, 1);
    CHECK(o.setC == 26, "8 PM, likes 25 C: 26 C, never above it"); }
  { Controller k(1); auto o = runTo(k, 20 * H, 20 * H + 10, 27.0f, 50, false, 3);
    CHECK(o.setC == 27 && o.mode == PEAK, "8 PM, likes 27 C already: left alone"); }
  { Controller k(1); runTo(k, 19 * H, 19 * H + 5, 27.0f, 50); uint8_t top = 0;   // the room comes down and stays too cold
    for (int m = 6; m < 200; m++) { auto o = k.step(in(24.0f, 50, 19 * H + m)); if (o.setC > top) top = o.setC; }
    CHECK(top == 26, "8 PM, the room is colder than the setting for hours: warmer, but never above 26 C"); }
  { Controller k(1); auto o = runTo(k, 20 * H, 20 * H + 10, 29.0f, 50, true, 5);
    CHECK(o.setC == 29, "a family that likes 29 C is never pulled cooler"); }
  { Controller k(1); auto o = runTo(k, 20 * H, 20 * H + 10, 25.5f, 50, true);
    CHECK(o.mode == EVENT && o.setC == 27 && o.fanSpeed == 1, "grid help, likes 24 C: 27 C, fan stays low"); }
  { Controller k(1); auto o = runTo(k, 20 * H, 20 * H + 10, 24.5f, 50, true, -2);
    CHECK(o.setC == 25, "grid help, likes 22 C: 25 C"); }
  { bool ok = true;
    for (int pref = -6; pref <= 2; pref++) {             // every family that likes 18 to 26 C
      Controller k(1); auto a = runTo(k, 20 * H, 20 * H + 10, 22.0f, 50, false, pref);
      auto b = runTo(k, 20 * H + 10, 20 * H + 20, 22.0f, 50, true, pref);
      if (b.setC <= a.setC) ok = false;
    }
    CHECK(ok, "tapping Help always moves the AC, for every family that likes 18 to 26 C"); }
  { Controller k(1); runTo(k, 20 * H, 20 * H + 2, 25.0f, 50);
    k.sendNow(); auto o = k.step(in(25.0f, 50, 20 * H + 2, true));
    CHECK(o.sendIr && o.setC == 27, "Help reaches the AC at once, not after the 5-minute gap"); }
  { Controller k(1); auto o = runTo(k, 18 * H, 18 * H + 25, 25.0f, 50, true);
    CHECK(o.mode == NORMAL && o.setC == 24, "grid help before 6:30 PM: no effect yet"); }
  { Controller k(1); auto o = runTo(k, 23 * H, 23 * H + 50, 25.0f, 50, true);
    CHECK(o.mode == EVENT && o.setC == 27, "grid help at 11:50 PM: still on (window to midnight)"); }
  { Controller k(1); auto o = runTo(k, 23 * H, 24 * H + 50, 25.0f, 50, true);
    CHECK(o.mode == NORMAL && o.setC == 24, "grid help: every home back to its own temperature by 12:50 AM"); }
  { bool ok = true;
    for (uint32_t id = 1; id <= 200; id++) {
      Controller k(id); int end = -1;
      for (int m = 23 * H; m < 25 * H; m++) if (k.step(in(25.0f, 50, m, true)).mode == EVENT) end = m;
      if (end != 24 * H + k.spreadSlot() - 1) ok = false;
    }
    CHECK(ok, "grid help ends at midnight plus each home's own spread slot"); }
  { Controller k(1); auto o = runTo(k, 14 * H, 14 * H + 10, 24.0f, 50, true);
    CHECK(o.mode == NORMAL, "grid help signal at 2 PM: outside the window, no effect"); }

  std::printf("-- night --\n");
  { Controller k(1); auto o = runTo(k, 25 * H, 26 * H + k.spreadSlot() - 1, 24.0f, 50);
    auto p = runTo(k, 26 * H + k.spreadSlot(), 26 * H + k.spreadSlot() + 10, 24.0f, 50);
    CHECK(o.setC == 24 && p.setC == 25 && p.acOn, "after 2 AM, each home in its turn: 1 C warmer while they sleep, the AC stays on"); }
  { Controller k(1); runTo(k, 26 * H + 50, 27 * H, 25.0f, 50);
    Outputs o{}; for (int m = 60; m < 70; m++) o = k.step(in(25.0f, 50, 26 * H + m, false, true, -1, 0, -1));
    CHECK(o.setC == 24, "one \"Too warm\" tap at night takes that 1 C back"); }
  { Controller k(1); auto o = runTo(k, 30 * H + 50, 31 * H + 50, 24.0f, 50);
    CHECK(o.setC == 24, "7 AM: back to their own temperature"); }

  std::printf("-- 16 C means cool me fast --\n");
  { Controller k(1); auto a = k.step(in(31.0f, 50, 25 * H, false, true, 16));
    CHECK(a.sendIr && a.setC == 16 && a.mode == COOL_FAST && k.lessonC() == -1, "hot room, family sets 16 C: 16 C at once, nothing learned from it");
    float room = 31.0f; int m = 1; Outputs o = a;
    for (; m < 50 && o.mode == COOL_FAST; m++) { room -= 0.4f; o = k.step(in(room, 50, 25 * H + m)); }
    CHECK(o.sendIr && o.setC == 24 && o.mode == NORMAL && room > 23.6f && room < 24.4f, "room reaches 24 C: the AC goes to 24 C at once");
    CHECK(m < 25, "... long before their 2 hours are over");
    auto p = k.step(in(24.0f, 50, 25 * H + 40, false, true, 16));
    CHECK(p.setC == 16 && p.mode == USER_HOLD && k.lessonC() == 22, "16 C again in the cool room: obeyed, and learned as 2 C cooler");
    auto q = k.step(in(22.0f, 50, 25 * H + 41, false, true, 17, 0, 0, true));
    CHECK(q.setC == 17 && k.lessonC() == -1, "then 17 C: obeyed, the same wish is not learned twice"); }
  { Controller k(1); k.step(in(30.0f, 50, 21 * H, false, true, 18));
    Outputs o{}; for (int m = 1; m < 90; m++) o = k.step(in(28.0f, 50, 21 * H + m));
    CHECK(o.mode != COOL_FAST && o.setC < 26, "an AC that cannot cool the room: fast cooling ends after an hour, comfort wins"); }
  { Controller k(1); k.step(in(30.0f, 50, 24 * H + 50, false, true, 16, 0, 0, true));
    runTo(k, 24 * H + 51, 25 * H + 10, 24.0f, 50);
    auto o = k.step(in(23.5f, 50, 25 * H + 10, false, true, 17, 0, 0, true));
    CHECK(o.setC == 25 && o.sendIr && k.lessonC() == 25, "feels cold, presses + on the remote (it sends 17): 1 C warmer, not 17 C");
    o = k.step(in(23.5f, 50, 25 * H + 11, false, true, 18, 0, 0, true));
    CHECK(o.setC == 26, "presses + again (18): another 1 C warmer"); }
  { Controller k(1); k.step(in(30.0f, 50, 25 * H, false, true, 16));
    runTo(k, 25 * H + 1, 25 * H + 10, 24.0f, 50);
    auto o = k.step(in(24.0f, 50, 25 * H + 10, false, true, 17));
    CHECK(o.setC == 17, "17 C chosen in the app, where they see 24 C: that is colder, obeyed"); }
  { Controller k(1); auto o = k.step(in(30.0f, 50, 21 * H, false, true, 19, -5));
    CHECK(o.mode == USER_HOLD && o.setC == 19 && k.lessonC() == 19, "family that lives at 19 C sets 19 C: a normal choice"); }

  std::printf("-- comfort wins, the family wins --\n");
  { Controller k(1); auto o = runTo(k, 21 * H, 21 * H + 12, 31.0f, 50);
    CHECK(o.mode == PEAK, "hot room just after switching on: the AC first gets time to cool it"); }
  { Controller k(1); runTo(k, 21 * H, 21 * H + 5, 26.0f, 50); auto o = runTo(k, 21 * H + 5, 21 * H + 20, 28.2f, 50);
    CHECK(o.mode == COMFORT_GUARD && o.setC == 24, "peak, room 2 C above the setting for 10 minutes: their own temperature again"); }
  { Controller k(1); runTo(k, 21 * H, 21 * H + 5, 27.0f, 50, true); auto o = runTo(k, 21 * H + 5, 21 * H + 20, 29.2f, 50, true);
    CHECK(o.mode == COMFORT_GUARD && o.setC == 24, "grid help, room 2 C above the setting: comfort still wins"); }
  { Controller k(1); runTo(k, 14 * H, 14 * H + 30, 24.5f, 50); auto o = runTo(k, 14 * H + 30, 14 * H + 55, 22.0f, 50);
    CHECK(o.setC == 25, "the bed is 2 C colder than the setting for 20 minutes: 1 C warmer");
    o = runTo(k, 14 * H + 55, 15 * H + 5, 24.5f, 50);
    CHECK(o.setC == 24, "... and back once the room is at their temperature"); }
  { Controller k(1); auto o = runTo(k, 14 * H, 15 * H, 20.0f, 50);
    CHECK(o.setC == 24, "a room that is cold by itself (winter): no change"); }
  { Controller k(1); runTo(k, 20 * H, 20 * H + 10, 25.5f, 50, true);
    auto o = k.step(in(25.5f, 50, 20 * H + 10, true, true, 23));
    CHECK(o.mode == USER_HOLD && o.setC == 23, "grid help, family then sets 23 C: their newest choice wins");
    CHECK(k.endHold(), "tapping Help after that ends the 2 hours ...");
    k.sendNow(); o = k.step(in(25.5f, 50, 20 * H + 11, true));
    CHECK(o.sendIr && o.mode == EVENT && o.setC == 27, "... and the AC helps at once"); }
  { Controller k(1); runTo(k, 20 * H, 20 * H + 10, 25.5f, 50);
    auto o = k.step(in(25.5f, 50, 20 * H + 10, false, true, 22));
    CHECK(o.mode == USER_HOLD && o.setC == 22 && k.lessonC() == 22, "family sets 22 C: respected, and learned as their temperature");
    o = runTo(k, 20 * H + 11, 21 * H + 50, 23.0f, 50, false, -2);
    CHECK(o.mode == USER_HOLD, "their setting still held after 1.5 hours");
    o = runTo(k, 21 * H + 50, 22 * H + 30, 23.0f, 50, false, -2);
    CHECK(o.mode == PEAK && o.setC == 24, "after 2 hours: 2 C above their own 22 C for the peak"); }
  { Controller k(1); runTo(k, 20 * H, 20 * H + 10, 25.5f, 50);
    auto o = k.step(in(25.5f, 50, 20 * H + 10, false, true, 22));
    o = k.step(in(25.5f, 50, 20 * H + 11, false, true, 24));
    CHECK(o.sendIr && o.setC == 24, "family changes their mind a minute later: sent to the AC at once"); }
  { Controller k(1); runTo(k, 20 * H, 20 * H + 5, 25.0f, 50); auto o = k.step(in(25.0f, 50, 20 * H + 5, false, false));
    CHECK(!o.acOn && o.sendIr, "family switches the AC off: obeyed at once");
    o = k.step(in(25.0f, 50, 20 * H + 6, false, false));
    CHECK(!o.acOn && !o.sendIr, "AC off stays off, no repeated commands"); }

  std::printf("-- Too cold / Too warm --\n");
  { Controller k(1); runTo(k, 14 * H, 14 * H + 10, 24.0f, 50);
    int8_t want = -1; int8_t n = k.tap(+1, 0, 0, want);
    auto o = k.step(in(24.0f, 50, 14 * H + 10, false, true, -1, 0, n), true);
    CHECK(o.sendIr && o.setC == 25 && want == 25, "Too cold: 1 C warmer at once, learned as their temperature");
    n = k.tap(+1, 0, n, want); o = k.step(in(24.0f, 50, 14 * H + 10, false, true, -1, 0, n), true);
    CHECK(o.setC == 26 && want == 26, "a second tap right after: another 1 C, one lesson"); }
  { Controller k(1); runTo(k, 20 * H, 20 * H + 10, 25.5f, 50);
    int8_t want = -1; int8_t n = k.tap(-1, 0, 0, want);
    auto o = k.step(in(25.5f, 50, 20 * H + 10, false, true, -1, 0, n), true);
    CHECK(o.setC == 25 && want == 23 && k.planFor(-1) == 25, "Too warm in the peak: 25 C now, and tomorrow's peak starts at 25 C");
    o = k.step(in(25.5f, 50, 24 * H, false, true, -1, 0, n));
    CHECK(k.nudgeOver() && o.setC == 24, "the tap ends when the peak ends"); }
  { Controller k(1); k.step(in(30.0f, 50, 24 * H + 30, false, true, 16));
    int8_t want = -1; int8_t n = k.tap(-1, 0, 0, want);
    CHECK(k.step(in(28.0f, 50, 24 * H + 31, false, true, -1, 0, n)).setC == 16 && want == -1, "Too warm while cooling fast: keeps cooling");
    n = k.tap(+1, 0, 0, want); auto o = k.step(in(27.0f, 50, 24 * H + 32, false, true, -1, 0, n));
    CHECK(o.setC == 24 && o.mode == NORMAL && want == -1, "Too cold while cooling fast: their own temperature at once"); }
  { Controller k(1); runTo(k, 14 * H, 14 * H + 10, 24.0f, 50); Outputs o{};
    for (int i = 0; i < 300; i++) o = k.step(in(28.0f, 50, 14 * H + 10), true);
    CHECK(o.mode == NORMAL, "extra steps after presses never count as minutes"); }
  { Controller k(1); auto o = k.step(in(23.0f, 50, 23 * H + 50, false, true, 16, 0, 0, true));
    CHECK(o.setC == 24 && o.sendIr && k.lessonC() == -1, "AC switched on by a remote still showing 16, cool room: 24 C, nothing learned"); }

  std::printf("-- the grid and the AC --\n");
  { Controller k(1); int sends = 0;
    for (int m = 0; m < 60; m++) sends += k.step(in(m % 2 ? 27.6f : 27.4f, 50, 20 * H + m)).sendIr;
    CHECK(sends <= 13, "no IR spam: at most one command every 5 minutes"); }
  { int distinct = 0, last = -1, most = 0;
    for (uint32_t id = 1; id <= 500; id++) { Controller k(id); int s = k.spreadSlot(); if (id <= 50 && s != last) distinct++; last = s; if (s > most) most = s; }
    CHECK(distinct >= 30, "50 homes get different 11 PM times (no rebound)");
    CHECK(most <= 45, "every home leaves the peak setting within 45 minutes"); }
  { // one puck, many rooms: room A at 21 C (family choice), room B at the plan, then back to A
    Controller k(1);
    Outputs a = k.step(in(25.0f, 50, 22 * H, false, true, 21));
    for (int m = 1; m < 10; m++) a = k.step(in(25.0f, 50, 22 * H + m));
    Controller::Saved roomA = k.save();
    k.restore(Controller::Saved{});                       // room B, never used: AC off, nothing held
    Outputs b{};
    for (int m = 10; m < 20; m++) b = k.step(in(25.0f, 50, 22 * H + m, false, false));
    k.restore(roomA);
    Outputs back = k.step(in(25.0f, 50, 22 * H + 20));
    CHECK(a.setC == 21 && !b.acOn && back.setC == 21 && back.mode == USER_HOLD && !back.sendIr,
          "rooms: room A keeps its 21 C, room B its own state, back to A shows 21 C again with nothing sent"); }
  std::printf("\n%d of %d tests passed\n", total - fails, total);
  return fails ? 1 : 0;
}
