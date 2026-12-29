// g++ -std=c++17 test_wifi.cpp -o test_wifi && ./test_wifi
#include <cstdio>
#include "ThandaPuck/tg_wifi.h"
static int failed = 0, n = 0;
static void check(bool ok, const char* what) { n++; if (!ok) { failed++; printf("FAIL %s\n", what); } }
using W = tg::WifiKeeper;
static const int8_t U = W::UNSEEN;
// runs from `from` until the keeper wants a search; returns how long that took, 0 = never
static uint32_t until(W& k, uint32_t from, uint32_t forMs, bool up, bool missing, int count, bool online, bool idle) {
  for (uint32_t d = 0; d <= forMs; d += 100) if (k.tick(up, missing, count, online, idle, from + d) == W::SEARCH) return d ? d : 1;
  return 0;
}
int main() {
  { W k; check(!until(k, 0, 3600000, true, false, 3, true, true), "a working connection is never touched"); }
  { W k; k.home = 1; check(!until(k, 0, 3600000, true, false, 3, true, true), "on the home Wi-Fi: no search"); }
  { W k; k.tick(true, false, 3, true, true, 1000);
    const uint32_t d = until(k, 1100, 20000, false, true, 3, false, true); check(d >= 300 && d <= 500, "gone: search at once");
    const int8_t s[] = {U, -70, -50}; check(k.found(s, 3, 4000) == 2 && k.use == 2, "the strongest hotspot"); }
  { W k; k.home = 2; k.tick(true, false, 3, true, true, 1000); until(k, 1100, 20000, false, true, 3, false, true);
    const int8_t s[] = {U, -80, -40}; check(k.found(s, 3, 4000) == 1, "home Wi-Fi before a stronger hotspot"); }
  { W k; k.tick(true, false, 3, true, true, 1000); const uint32_t d = until(k, 1100, 20000, false, false, 3, false, true);
    check(d >= 12000 && d <= 12200, "there but refusing: search after 12 s");
    const int8_t s[] = {-40, -70, U}; check(k.found(s, 3, 20000) == 1, "the refusing one is not taken again at once");
    check(until(k, 20100, 20000, false, false, 3, false, true) > 0, "the next one refuses too");
    check(k.found(s, 3, 40000) == 0, "all tried: from the start"); }
  { W k; k.tick(true, false, 2, true, true, 1000); k.tick(false, false, 2, false, true, 1100);
    const int r = k.tick(false, false, 2, false, true, 2900); k.tick(true, false, 2, true, true, 3500);
    check(r == W::NOTHING && k.use == 0, "a short drop stays on the same network"); }
  { W k; check(!until(k, 0, 600000, false, true, 1, false, true), "one saved network: nothing to change"); }
  { W k; bool seen[3] = {}; uint32_t t = 0; const int8_t s[] = {U, U, U};
    for (int i = 0; i < 6; i++) { t += until(k, t, 20000, false, true, 3, false, true); seen[k.found(s, 3, t)] = true; }
    check(seen[0] && seen[1] && seen[2], "hidden names: takes turns through all"); }
  { W k; k.home = 1; k.use = 1; const uint32_t d = until(k, 5000, 1200000, true, false, 2, true, true);
    check(d == 120000, "on a hotspot: looks for home every 2 minutes");
    const int8_t weak[] = {-85, -40}, good[] = {-60, -40};
    check(k.found(weak, 2, 700000) == W::NOTHING && k.use == 1, "home too weak: stays");
    check(until(k, 700100, 1200000, true, false, 2, true, true) > 0 && k.found(good, 2, 1400000) == 0, "home is back: goes home"); }
  { W k; k.home = 1; k.use = 1; check(!until(k, 0, 3600000, true, false, 2, true, false), "never while the family is using the app"); }
  { W k; const uint32_t d = until(k, 5000, 300000, true, false, 2, false, true); check(d == 45000, "no internet for 45 s: looks around");
    const int8_t none[] = {-40, U}, other[] = {-40, -60};
    check(k.found(none, 2, 100000) == W::NOTHING && k.use == 0, "nothing else there: stays");
    check(until(k, 100100, 300000, true, false, 2, false, true) > 0 && k.found(other, 2, 200000) == 1, "another one is there: takes it"); }
  { W k; const uint32_t start = 0xFFFFF000u; k.tick(true, false, 2, true, true, start);
    const uint32_t d = until(k, start + 100, 20000, false, true, 2, false, true); check(d >= 300 && d < 600, "works when the millisecond counter starts again"); }
  { W k; k.home = 1; k.tick(true, false, 3, true, true, 1000); until(k, 1100, 20000, false, true, 3, false, true);
    const int8_t s[] = {-60, -40, U}; check(k.found(s, 3, 4000) == 0, "home was only restarting: back to it, not to a hotspot");
    check(until(k, 4100, 20000, false, true, 3, false, true) > 0 && k.found(s, 3, 7000) == 1, "seen but not joined: the next one, no endless loop"); }
  { W k; k.tick(true, false, 3, true, true, 1000); k.tick(false, false, 3, false, true, 1100); k.refused = true;
    const uint32_t d = until(k, 1200, 20000, false, false, 3, false, true); check(d >= 4900 && d <= 5100, "says no: another one after 5 s"); }
  { W k; k.home = 1; k.tick(true, false, 3, true, false, 1000); k.want = 2;
    check(k.tick(true, false, 3, true, false, 1100) == W::SEARCH, "picked in the app: looks at once, also while the app is open");
    const int8_t s[] = {-40, -40, -80}; check(k.found(s, 3, 3000) == 2 && k.use == 2, "goes to the picked one, also when others are stronger");
    k.tick(true, false, 3, true, true, 5000); check(!until(k, 5100, 3600000, true, false, 3, true, true), "and stays there, also when home is around");
    k.tick(false, false, 3, false, true, 4000000); check(k.tick(false, true, 3, false, true, 4000500) == W::SEARCH && k.found(s, 3, 4002000) == 0, "it is gone: home first again"); }
  { W k; k.tick(true, false, 2, true, false, 1000); k.want = 1; k.tick(true, false, 2, true, false, 1100);
    const int8_t s[] = {-40, U}; check(k.found(s, 2, 3000) == W::NOTHING && k.use == 0 && k.want == W::NOTHING, "picked one is not around: stays where it works"); }
  { W k; k.home = 1; k.tick(true, false, 2, true, false, 1000); k.want = 1; k.tick(true, false, 2, true, false, 1100);
    const int8_t s[] = {-40, -50}; k.found(s, 2, 3000); k.refused = true; const uint32_t d = until(k, 3000, 20000, false, false, 2, false, false);
    check(d >= 4900 && d <= 5200 && k.found(s, 2, 9000) == 0, "picked one refuses: back to the old one"); }
  printf("%d checks, %d failed\n", n, failed);
  return failed != 0;
}
