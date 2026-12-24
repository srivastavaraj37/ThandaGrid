// Unit tests for tg_logic.h   build: g++ -std=c++17 test_logic.cpp -o t && ./t
#include "ThandaPuck/tg_logic.h"
#include <cstdio>
using namespace tg;
static int fails = 0, total = 0;
#define CHECK(c, msg) do { total++; if (!(c)) { fails++; std::printf("FAIL  %s\n", msg); } else std::printf("ok    %s\n", msg); } while (0)

Inputs in(float c, int rh, int minute, bool event = false, bool on = true, int userSet = -1) {
  return Inputs{c, (uint8_t)rh, on, (int8_t)userSet, event, (uint16_t)minute};
}
// run the controller minute by minute and return the last output
Outputs runTo(Controller& k, int from, int to, float c, int rh, bool event = false) {
  Outputs o{};
  for (int m = from; m < to; m++) o = k.step(in(c, rh, m, event));
  return o;
}

int main() {
  { Controller k(1); auto o = runTo(k, 22 * 60, 22 * 60 + 10, 27.2f, 50);
    CHECK(o.acOn && o.setC == 28 && o.fanSpeed >= 1, "10 PM, dry room: 28 C with fan"); }
  { Controller k(1); auto o = runTo(k, 1 * 60, 1 * 60 + 10, 26.8f, 50);
    CHECK(o.setC == 27 && o.mode == NORMAL, "1 AM: back to 27 C with fan"); }
  { Controller k(1); auto o = runTo(k, 1 * 60, 1 * 60 + 10, 26.8f, 80);
    CHECK(o.setC == 26, "humid room (80%): goes 1 C lower"); }
  { Controller k(1); auto o = runTo(k, 17 * 60 + 35, 17 * 60 + 45, 31.0f, 50);
    CHECK(o.mode == PRE_COOL && o.setC == 25, "5:40 PM hot room: pre cool to 25 C"); }
  { Controller k(1); auto o = runTo(k, 20 * 60, 20 * 60 + 10, 27.5f, 50, true);
    CHECK(o.mode == EVENT && o.setC == 28 && o.fanSpeed == 2, "DISCOM event: 28 C, only the fan goes up, AC never above 28 C"); }
  { Controller k(1); auto o = runTo(k, 18 * 60 + 30, 18 * 60 + 45, 28.0f, 50, true);
    CHECK(o.mode == EVENT && o.setC == 28, "DISCOM event 6:45 PM, room 28 C: 28 C wins over pre cool"); }
  { Controller k(1); auto o = runTo(k, 18 * 60 + 30, 18 * 60 + 45, 31.0f, 50, true);
    CHECK(o.mode != EVENT && o.setC <= 26, "DISCOM event 6:45 PM, room stuck at 31 C: comfort still wins"); }
  { Controller k(1); auto o = runTo(k, 18 * 60, 18 * 60 + 25, 31.0f, 50, true);
    CHECK(o.mode == PRE_COOL, "DISCOM event before 6:30 PM: normal pre cool"); }
  { Controller k(1); auto o = runTo(k, 23 * 60, 23 * 60 + 50, 27.0f, 50, true);
    CHECK(o.mode == EVENT && o.setC == 28, "DISCOM event 11:50 PM: still 28 C (window to midnight)"); }
  { Controller k(1); Outputs o{};
    for (int m = 23 * 60; m < 24 * 60 + 50; m++) o = k.step(in(27.0f, 50, m % 1440, true));
    CHECK(o.mode == NORMAL && o.setC == 27, "DISCOM event: every home back to 27 C by 12:50 AM"); }
  { bool ok = true;
    for (uint32_t id = 1; id <= 200; id++) {
      Controller k(id); int end = -1;
      for (int m = 23 * 60; m < 24 * 60 + 60; m++) { Outputs o = k.step(in(27.0f, 50, m % 1440, true)); if (o.mode == EVENT) end = m; }
      if (end != 24 * 60 + k.spreadSlot() - 1) ok = false;
    }
    CHECK(ok, "DISCOM event ends at midnight plus each home's own spread slot"); }
  { Controller k(1); auto o = runTo(k, 14 * 60, 14 * 60 + 10, 27.0f, 50, true);
    CHECK(o.mode == NORMAL, "DISCOM signal at 2 PM: outside the window, no effect"); }
  { Controller k(1); auto o = runTo(k, 21 * 60, 21 * 60 + 15, 29.2f, 50, true);
    CHECK(o.mode == COMFORT_GUARD && o.setC == 26, "DISCOM event, room stuck at 29 C: comfort guard still wins"); }
  { Controller k(1); runTo(k, 20 * 60, 20 * 60 + 10, 27.5f, 50, true);
    auto o = k.step(in(27.5f, 50, 20 * 60 + 10, true, true, 23));
    CHECK(o.mode == USER_HOLD && o.setC == 23, "DISCOM event, family presses 23 C: their choice still wins"); }
  { Controller k(1); auto o = runTo(k, 21 * 60, 21 * 60 + 15, 29.2f, 50);
    CHECK(o.mode == COMFORT_GUARD && o.setC == 26, "room stuck at 29 C for 10+ min: comfort wins over grid"); }
  { Controller k(1); runTo(k, 20 * 60, 20 * 60 + 10, 27.5f, 50);
    auto o = k.step(in(27.5f, 50, 20 * 60 + 10, false, true, 22));
    CHECK(o.mode == USER_HOLD && o.setC == 22, "family presses 22 C on their remote: respected");
    o = runTo(k, 20 * 60 + 11, 21 * 60 + 50, 24.0f, 50);
    CHECK(o.mode == USER_HOLD, "their setting still held after 1.5 hours");
    o = runTo(k, 21 * 60 + 50, 22 * 60 + 30, 24.0f, 50);
    CHECK(o.mode != USER_HOLD, "after 2 hours ThandaGrid takes over again"); }
  { Controller k(1); runTo(k, 20 * 60, 20 * 60 + 10, 27.5f, 50);
    auto o = k.step(in(27.5f, 50, 20 * 60 + 10, false, true, 22));
    o = k.step(in(27.5f, 50, 20 * 60 + 11, false, true, 24));
    CHECK(o.sendIr && o.setC == 24, "family changes their mind a minute later: sent to the AC at once");
    o = k.step(in(27.5f, 50, 20 * 60 + 12, false, true, 22));
    CHECK(o.sendIr && o.setC == 22 && o.mode == USER_HOLD, "and back again: the newest choice always wins"); }
  { Controller k(1); auto o = runTo(k, 20 * 60, 20 * 60 + 5, 27.0f, 50);
    o = k.step(in(27.0f, 50, 20 * 60 + 5, false, false));
    CHECK(!o.acOn && o.sendIr, "family switches AC off: device obeys at once"); }
  { Controller k(1); int sends = 0;
    for (int m = 0; m < 60; m++) { float c = (m % 2) ? 28.6f : 28.4f; if (k.step(in(c, 50, 20 * 60 + m)).sendIr) sends++; }
    CHECK(sends <= 13, "no IR spam: at most one command every 5 minutes"); }
  { int distinct = 0, last = -1;
    for (uint32_t id = 1; id <= 50; id++) { Controller k(id); int s = k.spreadSlot(); if (s != last) distinct++; last = s; }
    CHECK(distinct >= 30, "50 homes get different 11 PM step down times (no rebound)"); }
  { int maxSlot = 0; for (uint32_t id = 1; id <= 500; id++) { Controller k(id); if (k.spreadSlot() > maxSlot) maxSlot = k.spreadSlot(); }
    CHECK(maxSlot <= 45, "every home leaves peak setting within 45 minutes"); }
  { Controller k(1); auto o = runTo(k, 20 * 60, 20 * 60 + 10, 27.0f, 50);
    o = k.step(in(27.0f, 50, 20 * 60 + 10, false, false)); o = k.step(in(27.0f, 50, 20 * 60 + 11, false, false));
    CHECK(!o.acOn && !o.sendIr, "AC off stays off, no repeated commands"); }

  { // one puck, many rooms: room A at 20 C (family choice), room B at the plan, then back to A
    Controller k(1);
    Outputs a = k.step(in(27.0f, 50, 22 * 60, false, true, 20));
    for (int m = 1; m < 10; m++) a = k.step(in(27.0f, 50, 22 * 60 + m));
    Controller::Saved roomA = k.save();
    k.restore(Controller::Saved{});                       // room B, never used: AC off, nothing held
    Outputs b{};
    for (int m = 10; m < 20; m++) b = k.step(in(27.0f, 50, 22 * 60 + m, false, false));
    k.restore(roomA);
    Outputs back = k.step(in(27.0f, 50, 22 * 60 + 20));
    CHECK(a.setC == 20 && !b.acOn && back.setC == 20 && back.mode == USER_HOLD && !back.sendIr,
          "rooms: room A keeps its 20 C, room B its own state, back to A shows 20 C again with nothing sent");
  }
  std::printf("\n%d of %d tests passed\n", total - fails, total);
  return fails ? 1 : 0;
}
