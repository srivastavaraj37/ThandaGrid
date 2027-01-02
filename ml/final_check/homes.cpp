// The puck's real code (tg_logic.h, tg_learn.h, tg_brain.h) minute by minute in SIMULATED homes.
//   g++ -O2 -std=c++17 firmware/test_homes.cpp -o t && ./t [middle|picky|easy] [delhi|national] [homes] [seed]
// The homes are those of ml/whole_day.py: when bedroom ACs run (11 Hyderabad homes), what people set (907 Delhi homes, or the
// national survey), energy per degree (lab: inverter 8%, fixed speed 3.3%). Assumed by us: how much warmth people accept,
// how often they notice. Also in it: a remote sends its old number again with every switch-on.
#include <cstdio>
#include <cstdlib>
#include <random>
#include <string>
#include <vector>
#include <algorithm>
#include <cmath>
#include <cstring>
#define private public
#include "ThandaPuck/tg_logic.h"
#include "ThandaPuck/tg_learn.h"
#include "ThandaPuck/tg_brain.h"
#undef private
using namespace tg;
typedef std::mt19937 R;
static double U(R& r) { return std::uniform_real_distribution<double>(0, 1)(r); }
static double N(R& r) { return std::normal_distribution<double>(0, 1)(r); }
static double cl(double v, double a, double b) { return v < a ? a : v > b ? b : v; }
static const double NOTICE[7] = {.9, .85, .85, .5, .35, .35, .5}, KW[7] = {1.35, 1.15, 1.05, 1, .92, .85, .8};
static int HOLD_NIGHT = 0;
static SharedStart BOSS;      // "boss" in the 6th word: a file with the cloud's numbers
static FILE* VOTES = nullptr; static FILE* EVE = nullptr; // "votes" in the 6th word: every home's summary is written there, as the puck sends it
struct Home { double wish, u, uc, hum, late, hOn, hOff; int set0; };
struct Sum { double e[2] = {0, 0}, min = 0, hot = 0, cold = 0, press = 0, send = 0, grp[4] = {0, 0, 0, 0}, early[2] = {0, 0}; int top = 0; };
enum Kind { OWN, TODAY, NEW, NEWCARE, BOSSED, PERFECT, FREE };

static void run(Kind kind, const Home& h, uint32_t seed, int g, Sum& S) {
  R day(seed), act(seed + 1); Controller k(seed); ComfortLearner L; Brain B; CloudProfile none; none.clear();
  if (kind == NEWCARE) B.setCare(true);
  if (kind == BOSSED) B.setShared(BOSS);
  double room = 31; int shown = h.set0, tp = -1;
  for (int d = 0; d < 60; d++) {
    const double rx = cl(.6 * N(day), -1.5, 1.75), dd = .4 * N(day), q0 = U(day), q1 = U(day), zo = .5 * erfc(-(.7 * h.hOn + .714 * N(day)) / 1.41421), zf = .5 * erfc(-(.7 * h.hOff + .714 * N(day)) / 1.41421), jit = U(day) * 40;
    const int rh = (int)lround(60 + 20 * rx);
    // the day from noon to noon: sessions [from, to) in minutes after noon
    std::vector<std::pair<int, int>> ses;
    if (q0 < .0875) ses.push_back({120, 360});
    if (q1 < .04) ses.push_back({420, 590});
    if (zo < .83) { const int a = (zo < .64 ? 600 : zo < .81 ? 660 : 780) + (int)jit;
      const double X[4] = {0, .43, .83, 1}, Y[4] = {18.75, 17, 15, 13.5}; double off = 15; for (int i = 0; i < 3; i++) if (zf >= X[i]) off = Y[i] + (Y[i + 1] - Y[i]) * (zf - X[i]) / (X[i + 1] - X[i]);
      if (off * 60 > a + 40) ses.push_back({a, (int)(off * 60)}); }
    for (auto& se : ses) {
      int cur = h.set0, userAt = -1, userSet = 0, lastCur = -99, lastPart = -1, pend = -1, pWant = 0, pWas = 0, pBase = 0; bool first = true, byUser = false;
      for (int t = se.first; t < se.second; t++) {
        if (kind == PERFECT || kind == FREE) { const int pp = Brain::partOf((t + 720) % 1440); const double w0 = h.wish + h.hum * rx + h.late * (pp >= 5) + dd; int c0 = (int)floor(w0 + h.u);
          if (kind == PERFECT) { const int mo = h.set0 <= 21 ? 5 : h.set0 <= 23 ? 4 : 3; c0 = std::min(c0, std::max(h.set0, std::min(27, h.set0 + mo))); }
          c0 = (int)cl(c0, 16, 30); const double e0 = pow(.92, c0 - 24), e1 = pow(.967, c0 - 24); if (d >= 21) { S.e[0] += KW[pp] * e0; S.e[1] += KW[pp] * e1; S.grp[g] += KW[pp] * e0; S.min++; S.hot += c0 - w0 > h.u; S.cold += w0 - c0 > h.uc; S.top = std::max(S.top, c0); } else S.early[0] += KW[pp] * e0; continue; }
        const int m = (t + 720) % 1440, p = Brain::partOf(m); int choice = -1; bool remote = false, old = false;
        if (first) { room = 31; if (kind == OWN) cur = h.set0; else { choice = shown; remote = true; } }
        else if (t == userAt) { choice = userSet; remote = true; userAt = -1; if (d >= 21) S.press++; if (kind == OWN) cur = userSet; shown = userSet; byUser = true; }
        bool fast = false, coast = false;
        if (kind != OWN) {
          const int pref = blendOffset(L, none, room, rh, m); const int was = cur; int plan = -1;
          if (kind >= NEW) { if (remote) old = B.shownBefore(choice); plan = B.plan(m, rh, true); B.moved(); coast = B.coasting(); }
          Inputs in{(float)room, (uint8_t)rh, true, (int8_t)choice, false, (uint16_t)m, (int8_t)pref, 0, remote, (int8_t)plan, (int8_t)(kind >= NEW ? B.own() : -1), (uint8_t)B.top(), old};
          const Outputs o = k.step(in); cur = o.setC; fast = o.mode == COOL_FAST;
          if (o.sendIr && d >= 21) S.send++;
          if (kind >= NEW) { B.ran(o.setC, o.mode == NORMAL || o.mode == PEAK || o.mode == EVENT, o.mode == COOL_FAST); if (choice > 0 && o.mode == COOL_FAST) B.lowHint(choice); }
          if (choice > 0 && k.lessonC() >= 0) { pend = t; pWant = k.lessonC(); pWas = first ? pWant : was; pBase = k.baseSet(); }
          if (pend == t) { L.learn(room, rh, m, pWant - pBase); if (kind >= NEW) B.chose(pWant, pWas, m, rh); pend = -1; }
          if (HOLD_NIGHT && kind >= NEW && o.mode == USER_HOLD && !first && p >= 2) k.holdUntil = std::max(k.holdUntil, k.tick + 30);
        }
        // the family: looks at it once in every part of the night, and after every change they did not make
        const int feel = fast ? std::max(cur, (int)lround(h.wish)) : cur;
        const double w = h.wish + h.hum * rx + h.late * (p >= 5) + dd, gap = (coast ? std::min((double)feel, feel - .3) : feel) - w; const bool hot = gap > h.u && !fast, cold = -gap > h.uc && !fast;
        if ((p != lastPart || (cur != lastCur && !byUser)) && userAt < 0 && !fast) {
          const bool there = U(act) < NOTICE[p], any = U(act) < .02; double y = lround(w + .5 * N(act));
          if (((hot || cold) && there) || any) { if (hot) y = std::min(y, cur - 1.0); if (cold) y = std::max(y, cur + 1.0); y = cl(y, 16, 30); if ((int)y != cur) { userAt = t + 15 + (int)(U(act) * 15); userSet = (int)y; } }
          lastPart = p; lastCur = cur;
        }
        if (getenv("TRACE") && kind == NEW && (d % 6 == 0 || d < 4) && p != tp) { tp = p; printf("d%d %02d:%02d part %d usual %d own %d want %d set %d mode %s | truth wish %.1f accepts %.1f now %.1f, press %d, tooWarm+1 %.2f nights %d\n", d, m / 60, m % 60, p, B.s.usual, B.own(), B.want, cur, modeName(k.planMode), h.wish, h.u, w, userAt > 0 ? userSet : 0, B.tooWarm(B.want + 1, p), B.s.nights); }
        byUser = false;
        room += (cur - room) / 25; first = false;
        const double e0 = pow(.92, feel - 24), e1 = pow(.967, feel - 24), f = coast ? .5 : 1;
        if (d >= 21) { S.e[0] += KW[p] * e0 * f; S.e[1] += KW[p] * e1 * f; S.grp[g] += KW[p] * e0 * f; S.min++; S.hot += hot; S.cold += cold; S.top = std::max(S.top, fast ? 0 : cur); }
        else { S.early[0] += KW[p] * e0 * f; }
      }
      if (kind != OWN) { const int m = (se.second + 720) % 1440; if (kind >= NEW) { B.plan(m, rh, false); if (B.dirty()) B.load(); }
        k.step(Inputs{(float)room, (uint8_t)rh, false, -1, false, (uint16_t)m, 0, 0, false}); for (int i = 0; i < 180; i++) k.step(Inputs{(float)room, (uint8_t)rh, false, -1, false, (uint16_t)m, 0, 0, false}); }
    }
  }
  // one ordinary hot evening after the 60 days, AC on from 7 PM to 7 AM: what the puck sets in each part, and who turns it back
  if (EVE && kind == NEW && B.s.usual) { B.plan(600, 60, false); const double dd = .4 * N(day); int held = -1; fprintf(EVE, "%d", h.set0); int last = -1;
    for (int t = 1140; t < 1140 + 720; t++) { const int m = t % 1440, p = Brain::partOf(m); int c = B.plan(m, 60, true); B.ran(c, true);
      if (p != last && p != 0) { const double w = h.wish + h.late * (p >= 5) + dd; if (held < 0 && c - w > h.u && U(act) < NOTICE[p]) held = std::min((int)lround(w), c - 1); fprintf(EVE, " %d", held >= 0 ? held : c); last = p; } }
    fprintf(EVE, "\n"); }
  if (VOTES && kind == NEW && B.s.usual) { uint8_t v[Brain::VOTE]; B.vote(v); fprintf(VOTES, "%d %d", B.s.usual, B.s.nights); for (int i = 0; i < Brain::VOTE; i++) fprintf(VOTES, " %d", v[i]); fprintf(VOTES, "\n"); }
}
int main(int c, char** v) {
  const std::string who = c > 1 ? v[1] : "middle", where = c > 2 ? v[2] : "delhi"; const int n = c > 3 ? atoi(v[3]) : 600, sd = c > 4 ? atoi(v[4]) : 9001; HOLD_NIGHT = c > 5 ? atoi(v[5]) : 0;
  const double med = who == "easy" ? 4.16 : who == "picky" ? 1.0 : 2.0, sp = who == "easy" ? 2.14 : who == "picky" ? .6 : .7;
  const double W0[15] = {1.2, 1.2, 1.2, 5.2, 5.2, 9, 9.1, 9.1, 18, 15.5, 15.9, 5, 3, 1, .4};
  const char* file = getenv("BOSS"); const char* votes = getenv("VOTES"); int kinds = 7; if (getenv("TUNE")) sscanf(getenv("TUNE"), "%f,%f,%f,%f,%f,%f,%f", TUNE, TUNE + 1, TUNE + 2, TUNE + 3, TUNE + 4, TUNE + 5, TUNE + 6);
  if (file) { FILE* f = fopen(file, "r"); int x; BOSS.clear(); if (fscanf(f, "%d", &x) == 1) BOSS.homes = x; for (int i = 0; i < SharedStart::N; i++) if (fscanf(f, "%d", &x) == 1) BOSS.w[i] = x; BOSS.version = 1; fclose(f); if (!BOSS.valid()) { puts("the boss's numbers are not valid"); return 1; } }
  if (votes) VOTES = fopen(votes, "w");
  if (getenv("EVE")) EVE = fopen(getenv("EVE"), "w");
  const double A0[15] = {1, 1, 6, 1, 7, 4, 16, 10, 20, 12, 10, 8, 2, 1, 1};
  Sum S[7]; R r(sd); const char* name[7] = {"own remote", "today's puck", "new puck", "new, 26 C room", "new + boss", "perfect, limits", "perfect, free"};
  for (int i = 0; i < n; i++) {
    Home h; std::discrete_distribution<int> D(where == "survey" ? A0 : W0, (where == "survey" ? A0 : W0) + 15);
    h.wish = cl(where == "national" ? 21.7 + 2.5 * N(r) : 16 + D(r) + U(r) - .5, 16, 30); h.set0 = (int)lround(h.wish);
    h.u = cl(med * exp(sp * N(r)), .1, 12); h.uc = cl(1.5 * exp(.35 * N(r)), .5, 4); h.hum = -.3 + .4 * N(r); h.late = .4 + .6 * N(r); h.hOn = N(r); h.hOff = N(r);
    const int g = h.set0 <= 20 ? 0 : h.set0 <= 22 ? 1 : h.set0 <= 24 ? 2 : 3; const uint32_t s = r();
    for (int q = 0; q < kinds; q++) if (votes ? q == NEW : !getenv("K") || strchr(getenv("K"), 48 + q)) run((Kind)q, h, s, g, S[q]);
  }
  if (votes) { fclose(VOTES); return 0; }
  printf("%s people, %s settings, %d homes, hold all night %d | less energy inverter, fixed | too warm %%, too cold %% | presses, signals per 10 nights | first 3 weeks less | by usual setting 16-20, 21-22, 23-24, 25+ | highest\n", who.c_str(), where.c_str(), n, HOLD_NIGHT);
  for (int q = 0; q < kinds; q++) { const Sum &a = S[q], &o = S[0]; printf("  %-15s %5.1f %5.1f | %4.1f %4.1f | %4.1f %5.1f | %5.1f |", name[q], 100 * (1 - a.e[0] / o.e[0]), 100 * (1 - a.e[1] / o.e[1]), 100 * a.hot / a.min, 100 * a.cold / a.min, a.press / n / 3.9, a.send / n / 3.9, 100 * (1 - a.early[0] / o.early[0]));
    for (int j = 0; j < 4; j++) printf(" %5.1f", 100 * (1 - a.grp[j] / o.grp[j])); printf(" | %d\n", a.top); }
}
