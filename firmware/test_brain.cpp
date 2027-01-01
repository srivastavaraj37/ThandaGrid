// Unit tests for tg_brain.h   build: g++ -std=c++17 firmware/test_brain.cpp -o t && ./t
#include <algorithm>
#include <cstdlib>
#include <cmath>
#include <cstdio>
#include <cstring>
#define private public
#include "ThandaPuck/tg_logic.h"
#include "ThandaPuck/tg_brain.h"
#undef private
using namespace tg;
static int fails = 0, total = 0;
#define CHECK(c, msg) do { total++; if (!(c)) { fails++; std::printf("FAIL  %s\n", msg); } else std::printf("ok    %s\n", msg); } while (0)
struct Room {
  Brain b; Controller k{1}; Outputs o{}; int top = 0, sends = 0;
  // one minute; num = a number from their own remote
  void min(int m, bool on = true, int num = -1, int rh = 60, bool help = false, float room = -1) {
    Inputs in{room > 0 ? room : (o.acOn ? (float)o.setC : 30.0f), (uint8_t)rh, on, (int8_t)num, help, (uint16_t)(m % 1440), 0, 0, num > 0};
    const int was = o.acOn ? o.setC : num; if (num > 0) in.oldNumber = b.shownBefore(num);
    in.brain = (int8_t)b.plan(m % 1440, rh, on); in.own = (int8_t)b.own(); in.top = (uint8_t)b.top(); b.moved();
    o = k.step(in); b.ran(o.setC, o.mode == NORMAL || o.mode == PEAK || o.mode == EVENT, o.mode == COOL_FAST);
    if (num > 0 && o.mode == COOL_FAST) b.lowHint(num);
    if (num > 0 && k.lessonC() >= 0) b.chose(k.lessonC(), was, m % 1440, rh);
    if (on && o.mode != USER_HOLD && o.mode != COOL_FAST && o.setC > top) top = o.setC; sends += o.sendIr;
  }
  // 10:30 PM to 6 AM, switched on with their remote showing num
  void night(int num, int rh = 60) { min(1350, true, num, rh); for (int m = 1351; m < 1800; m++) min(m, true, -1, rh); for (int m = 1800; m < 1990; m++) min(m, false, -1, rh); }
};
int main() {
  std::printf("-- limits --\n");
  { bool ok = true, own = true; for (int c = 21; c <= 30; c++) { Room r; for (int d = 0; d < 20; d++) r.night(c); if (r.top > (c > 27 ? c : 27)) ok = false; if (c > 27 && r.top != c) own = false; }
    CHECK(ok, "20 quiet nights, every usual setting 21 to 30: never above 27 C"); CHECK(own, "a family that likes 28 to 30 C keeps it"); }
  { bool ok = true; for (int c = 21; c <= 26; c++) { Room r; r.b.setCare(true); for (int d = 0; d < 20; d++) r.night(c); if (r.top > 26) ok = false; } CHECK(ok, "room with a baby or an older person: never above 26 C"); }
  { Room r; r.b.setCare(true); r.night(24); for (int m = 1200; m < 1230; m++) r.min(m, true, -1, 60, true); CHECK(r.o.mode == EVENT && r.o.setC <= 26, "the same room while helping the grid: never above 26 C"); }
  { Brain b; CHECK(b.s.care == 0 && b.top() == 27, "the 26 C limit is off until the family switches it on"); b.setCare(true); b.reset(); CHECK(b.s.care == 1, "clearing what was learned keeps the 26 C limit"); }
  { bool ok = true; for (int c = 21; c <= 26; c++) { Room r; for (int d = 0; d < 30; d++) r.night(c); if (r.top > c + (c <= 21 ? 5 : c <= 23 ? 4 : 3) + 1) ok = false; } CHECK(ok, "stays within its limit above their usual setting"); }
  std::printf("-- one degree at a time --\n");
  { Room r; r.min(1350, true, 22); int last = r.o.setC, jump = 0; for (int m = 1351; m < 1800; m++) { r.min(m); if (r.o.setC - last > jump) jump = r.o.setC - last; last = r.o.setC; } CHECK(jump <= 1, "first night: never more than 1 C warmer at once"); }
  { Room r; r.min(1350, true, 22); CHECK(r.o.setC == 22 && r.b.s.usual == 22, "first evening starts at their own number"); }
  { Room r; r.night(22); r.sends = 0; for (int d = 0; d < 10; d++) r.night(22); CHECK(r.sends <= 70, "a few signals a night, not one every hour"); }
  std::printf("-- learning --\n");
  { Room r; for (int d = 0; d < 20; d++) r.night(22); const int a = r.b.plan(1400, 60, true); CHECK(a >= 24, "nobody touches the AC for weeks: the plan saves more"); }
  { Room r; for (int d = 0; d < 6; d++) r.night(22); const int c = r.b.s.choices; r.min(1350, true, 22); CHECK(r.o.mode != USER_HOLD && r.b.s.choices == c, "switched on with the old number on the remote: not a new choice, nothing learned"); }
  { Room r; for (int d = 0; d < 6; d++) r.night(22); r.min(1350, true, 23); CHECK(r.o.mode == USER_HOLD && r.o.setC == 23, "switched on with another number: that is a choice, kept for 2 hours"); }
  { Room r, q; for (int d = 0; d < 15; d++) { r.night(23); q.night(23); } for (int d = 0; d < 4; d++) { q.min(1350, true, 23); for (int m = 1351; m < 1420; m++) q.min(m); if (q.o.setC > 23) q.min(1420, true, 23); for (int m = 1421; m < 1800; m++) q.min(m); for (int m = 1800; m < 1990; m++) q.min(m, false); r.night(23); }
    r.b.plan(1400, 60, true); q.b.plan(1400, 60, true); CHECK(q.b.plan(1400, 60, true) < r.b.plan(1400, 60, true), "they turned it back four times: the plan goes cooler"); }
  { Room r; for (int d = 0; d < 15; d++) r.night(23); r.min(1350, true, 23); for (int m = 1351; m < 1400; m++) r.min(m); const int was = r.o.setC; const float a = r.b.tooWarm(was, 3); r.b.tapped(-1, was, was - 1, 1400, 60); CHECK(r.b.tooWarm(was, 3) > a && r.b.plan(1400, 60, true, true) < was, "\"Too warm\": cooler at once, and remembered"); }
  { Room r; for (int d = 0; d < 15; d++) r.night(23); const int w = r.b.own(); r.b.plan(1400, 60, true); r.b.tapped(1, 23, 24, 1400, 60); CHECK(r.b.own() >= w, "\"Too cold\": their own temperature does not go down"); }
  { Room r; r.min(1350, true, 16); CHECK(r.o.mode == COOL_FAST && r.b.s.usual >= 18, "16 C in a hot room: cool fast, not taken as their own temperature"); }
  { Room r; for (int d = 0; d < 15; d++) r.night(23); r.min(1290, true, 23); int8_t day[7]; memcpy(day, r.b.day(), 7); bool same = true; for (int m = 1291; m < 1859; m++) { r.min(m); if (!r.b.coasting() && r.o.mode != COMFORT_GUARD && r.o.setC != day[Brain::partOf(m % 1440)] && m % 60 > 10) same = false; } CHECK(same, "the plan shown in the app is what the AC really gets that night"); }
  { Room r; for (int d = 0; d < 15; d++) r.night(23); bool ok = true; for (int i = 0; i < 7; i++) if (r.b.day()[i] < 18 || r.b.day()[i] > 27) ok = false; CHECK(ok, "the day plan is complete with the AC off too"); }
  std::printf("-- memory --\n");
  { Room r; for (int d = 0; d < 12; d++) r.night(23); r.b.dirty(); r.b.pack(); Brain c; c.s = r.b.s; CHECK(c.load() && c.plan(1400, 60, true) == r.b.plan(1400, 60, true), "after a power cut the plan is the same"); }
  { Brain b; b.s.version = 99; CHECK(!b.load() && !b.known() && b.s.care == 0, "unreadable memory: a fresh start, no crash"); }
  { Brain b; b.seed(22); CHECK(b.s.usual == 22, "an older puck: starts from what it had learned"); b.seed(25); CHECK(b.s.usual == 22, "and only once"); }
  std::printf("-- the start from all homes --\n");
  SharedStart boss; boss.clear(); boss.version = 3; boss.homes = 200; for (int g = 0; g < 3; g++) { boss.w[g * 7] = 30; boss.w[g * 7 + 4] = 300; } boss.w[21] = 50;
  CHECK(boss.valid(), "good numbers are accepted");
  { SharedStart x = boss; x.w[3] = 5000; SharedStart y = boss; y.homes = 5; SharedStart z; z.clear(); CHECK(!x.valid() && !y.valid() && !z.valid(), "wild numbers, too few homes and no numbers are refused"); }
  { Brain a, b; a.seed(23); b.setShared(boss); b.seed(23); CHECK(b.tooWarm(25, 3) < a.tooWarm(25, 3), "a new home starts with what other homes accept"); }
  { Room r; for (int d = 0; d < 12; d++) r.night(23); uint8_t a[Brain::VOTE], c[Brain::VOTE]; r.b.vote(a); r.b.setShared(boss); r.b.vote(c); int far = 0; for (int i = 0; i < Brain::VOTE; i++) far = std::max(far, abs(a[i] - c[i])); CHECK(far <= 1, "the summary a home sends never repeats the boss's own opinion"); }
  { Room r; for (int d = 0; d < 12; d++) r.night(23); r.b.dirty(); Brain c; c.s = r.b.s; c.shared = boss; c.load(); r.b.setShared(boss); bool same = true; for (int t = 20; t < 29; t++) if (fabsf(c.tooWarm(t, 3) - r.b.tooWarm(t, 3)) > .03f) same = false; CHECK(same, "a room that was not in use when the numbers changed gets them too"); }
  { Room r; r.b.setCare(true); r.b.setShared(boss); bool ok = true; for (int d = 0; d < 30; d++) { r.night(24); for (int i = 0; i < 7; i++) if (r.b.day()[i] > 26) ok = false; } CHECK(ok, "with a baby: never above 26 C, whatever the boss says"); }
  { SharedStart x; x.clear(); x.version = 1; x.homes = 99; for (int i = 0; i < SharedStart::N; i++) x.w[i] = i % 7 == 6 ? 500 : 20; Room r; r.b.setShared(x); bool ok = true; for (int d = 0; d < 30; d++) { r.night(24); for (int i = 0; i < 7; i++) if (r.b.day()[i] > 27) ok = false; } CHECK(ok, "the boss at its most extreme: still never above 27 C"); }
  CHECK(sizeof(Brain::Saved) < 760, "small enough to keep for 8 rooms");
  std::printf("\n%d of %d tests passed, %d bytes a room\n", total - fails, total, (int)sizeof(Brain::Saved));
  return fails != 0;
}
