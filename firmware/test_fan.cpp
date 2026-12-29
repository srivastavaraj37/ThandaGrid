// Tests for the AC fan and room pace rules: g++ -std=c++11 -o test_fan test_fan.cpp && ./test_fan
#include <cstdio>
#include "ThandaPuck/tg_fan.h"
using namespace tg;
static int n = 0, failed = 0;
static void check(bool ok, const char* what) { n++; if (!ok) failed++; printf("%s  %s\n", ok ? "ok  " : "FAIL", what); }
int main() {
  { AcFanRule f; check(f.step(false, OFF, 30, 24, 80) == AC_FAN_AUTO, "AC off: the fan is left alone"); }
  { AcFanRule f; check(f.step(true, COOL_FAST, 26, 16, 80) == AC_FAN_HIGH, "cool me fast: high, also in damp air"); }
  { AcFanRule f; check(f.step(true, NORMAL, 29, 24, 50) == AC_FAN_HIGH, "hot room: high");
    check(f.step(true, NORMAL, 26, 24, 50) == AC_FAN_HIGH, "stays high until the room is close");
    check(f.step(true, NORMAL, 24.8f, 24, 50) == AC_FAN_AUTO, "room close to the setting: back to the AC's own choice"); }
  { AcFanRule f; check(f.step(true, NORMAL, 24, 24, 71) == AC_FAN_LOW, "damp: low");
    check(f.step(true, NORMAL, 24, 24, 67) == AC_FAN_LOW, "67 %: still low, no going up and down");
    check(f.step(true, NORMAL, 24, 24, 64) == AC_FAN_AUTO, "dry again"); }
  { AcFanRule f; check(f.step(true, PEAK, 25, 26, 50) == AC_FAN_MEDIUM, "dry peak: medium");
    check(f.step(true, EVENT, 25, 27, 50) == AC_FAN_MEDIUM, "dry grid help: medium");
    check(f.step(true, PEAK, 25, 26, 75) == AC_FAN_LOW, "damp peak: low"); }
  { AcFanRule f; check(f.step(true, USER_HOLD, 30, 22, 80) == AC_FAN_AUTO, "the family's own choice: fan not touched"); }
  { AcFanRule f; check(f.step(true, COMFORT_GUARD, 28, 26, 80) == AC_FAN_HIGH, "comfort first: high"); }
  { AcFanRule f; check(f.step(true, NORMAL, NAN, 24, 80) == AC_FAN_AUTO, "no room reading: nothing decided"); }

  { PaceMeter p; float c = 30; bool got = false; int m = 0;
    for (; m < 60 && !got; m++) { got = p.minute(true, c, 24); c -= 0.2f; }
    check(got && p.pace.coolN == 1 && fabsf(p.pace.coolMin - 5) < 0.3f, "0.2 C a minute is 5 minutes for 1 C"); }
  { PaceMeter p; float c = 28; bool got = false;
    for (int m = 0; m < 20; m++) { got |= p.minute(true, c, 24); c += 0.1f; }        // the AC has not started to cool yet
    for (int m = 0; m < 60 && !got; m++) { got = p.minute(true, c, 24); c -= 0.1f; }
    check(got && fabsf(p.pace.coolMin - 10) < 0.7f, "counts from the hottest moment, not from the button"); }
  { PaceMeter p; bool got = false; for (int m = 0; m < 300; m++) got |= p.minute(true, 24.3f + (m % 2) * 0.2f, 24);
    check(!got, "a room already cool teaches nothing"); }
  { PaceMeter p; bool got = false; for (int m = 0; m < 300; m++) got |= p.minute(true, 29.0f + (m % 3) * 0.1f, 24);
    check(!got && !p.pace.coolN, "an AC that does not cool gives no number"); }
  { PaceMeter p; float c = 24; bool got = false; for (int m = 0; m < 5; m++) p.minute(true, c, 24);
    for (int m = 0; m < 60 && !got; m++) { got = p.minute(false, c, 24); c += 0.05f; }
    check(got && p.pace.warmN == 1 && fabsf(p.pace.warmMin - 20) < 1.5f, "after switching off: 20 minutes for 1 C"); }
  { PaceMeter p; float c = 24; bool got = false; for (int m = 0; m < 200; m++) { got |= p.minute(false, c, 24); c += 0.05f; }
    check(!got, "AC never on: warming is only the weather, not counted"); }
  { PaceMeter p; p.pace.coolMin = 10; p.pace.coolN = 1; float c = 30; bool got = false;
    for (int m = 0; m < 60 && !got; m++) { got = p.minute(true, c, 24); c -= 0.2f; }
    check(got && p.pace.coolMin > 8 && p.pace.coolMin < 9 && p.pace.coolN == 2, "a new run moves the average, it does not replace it"); }
  printf("%d checks, %d failed\n", n, failed);
  return failed != 0;
}
