// g++ -std=c++17 -Wall -Wextra firmware/test_timer.cpp -o test_timer && ./test_timer
#include "ThandaPuck/tg_timer.h"
#include <cstdio>

static int fails = 0;
#define CHECK(x) do { if (!(x)) { fails++; printf("FAIL line %d: %s\n", __LINE__, #x); } } while (0)
typedef tg::Timers::One One;

int main() {
  const uint32_t now = 1798800000UL, H = 3600;
  bool on = false, late = false;
  tg::Timers a;
  CHECK(a.count() == 0 && !a.due(now, on, late));
  { One r[] = {{now + 5 * H, 1}, {now + 7 * H, 0}}; CHECK(a.add(r, 2, now) && a.count() == 2); }      // on from 5 to 7
  { One r[] = {{now + 2 * H, 1}, {now + 3 * H, 0}}; CHECK(a.add(r, 2, now) && a.count() == 4); }      // and an earlier one
  CHECK(a.t[0].at == now + 2 * H && a.t[3].at == now + 7 * H);                                        // in the order of time
  CHECK(!a.due(now + 2 * H - 1, on, late));
  CHECK(a.due(now + 2 * H, on, late) && on && !late && !a.due(now + 2 * H, on, late));                // each one once
  CHECK(a.due(now + 3 * H + 5, on, late) && !on && !late);
  CHECK(a.due(now + 5 * H, on, late) && on);
  CHECK(a.due(now + 7 * H, on, late) && !on && a.count() == 0);
  // the puck was off from before 5 until 6: "on" is too late and not done, "off" at 7 still is
  { One r[] = {{now + 5 * H, 1}, {now + 7 * H, 0}}; a.add(r, 2, now); }
  CHECK(a.due(now + 6 * H, on, late) && on && late && !a.due(now + 6 * H, on, late));
  CHECK(a.due(now + 7 * H, on, late) && !on && !late);
  // the same time twice: the newer choice
  { One r{now + H, 1}; a.add(&r, 1, now); r.on = 0; CHECK(a.add(&r, 1, now) && a.count() == 1 && a.t[0].on == 0); }
  CHECK(!a.cancel(now + 2 * H) && !a.cancel(0) && a.cancel(now + H) && a.count() == 0);
  // not in the past, not too far ahead, not without a clock, and a pair goes in whole or not at all
  { One r{now, 1}; CHECK(!a.add(&r, 1, now)); }
  { One r{now + 49 * H, 1}; CHECK(!a.add(&r, 1, now)); }
  { One r{now + H, 1}; CHECK(!a.add(&r, 1, 0)); }
  { One r[] = {{now + H, 1}, {now - H, 0}}; CHECK(!a.add(r, 2, now) && a.count() == 0); }
  for (uint32_t i = 1; i <= 7; i++) { One r{now + i * 60, i % 2}; CHECK(a.add(&r, 1, now)); }
  { One r[] = {{now + H, 1}, {now + 2 * H, 0}}; CHECK(!a.add(r, 2, now) && a.count() == 7); }         // room for one only
  { One r{now + 30, 1}; CHECK(a.add(&r, 1, now) && a.count() == 8 && a.t[0].at == now + 30); }
  { One r{now + 31, 1}; CHECK(!a.add(&r, 1, now) && a.count() == 8); }                                // full
  a.check(); CHECK(a.count() == 8);
  a.t[3].on = 77; a.check(); CHECK(a.count() == 3 && a.t[7].at == 0);                                 // damaged flash
  CHECK(sizeof(a) == 64);
  printf(fails ? "%d FAILED\n" : "all ok\n", fails);
  return fails != 0;
}
