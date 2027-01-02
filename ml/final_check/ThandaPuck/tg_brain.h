// The comfort brain: the whole-day plan of one room. Pure C++, no Arduino calls, so it is tested on a laptop
// (firmware/test_brain.cpp, and firmware/test_homes.cpp runs this same code in simulated homes).
//
// It learns from what the family does, never from questions. Two things:
//   the temperature they like, and how humid air and late night move it
//   how much warmer than that they accept without touching the AC
// They change the AC: strong evidence. They leave it alone: weak evidence, they may be asleep.
// It keeps a belief over a small grid of possible families and sets the warmest temperature that is still likely to
// be comfortable. The limits hold always:
//   never above 27 C (26 C in a room with a baby or an older person), unless the family itself likes it warmer
//   at most 3 C above the family's usual setting, 4 C if that is 22 or 23, 5 C if it is 21 or colder
//   after they turn it cooler, it stays within 1 C of that for the rest of the night
//   1 C at a time: the first evenings start at their usual setting, and during a night it rises 1 C per part of the night
// It saves hardest where the grid is short (8 PM to 2 AM).
#pragma once
#include <math.h>
#include <stdint.h>
#include <string.h>

// On the puck: the chip's separate 8 KB memory. The main one is needed for the secure connections.
#ifdef RTC_DATA_ATTR
#define TG_SLOW_MEM RTC_DATA_ATTR
#else
#define TG_SLOW_MEM
#endif

static float TUNE[8] = {.18f,.12f,27,3,1,0,0,0};
namespace tg {

/** What all homes together taught the cloud ("the boss"): how likely each kind of family is before this one has shown anything.
 *  How much extra warmth people accept (for a family that sets 21 or colder, 22 to 24, 25 or warmer), and how humid air and
 *  late night move their wish. 100 = no opinion. Only numbers, sent by the cloud now and then; the program never changes. */
struct SharedStart {
  static const int GROUPS = 3, NU = 7, NH = 3, NL = 3, N = GROUPS * NU + NH + NL;
  uint16_t version;      // 0 = none yet
  uint16_t homes;        // from how many homes
  uint16_t w[N];
  void clear() { version = homes = 0; for (int i = 0; i < N; i++) w[i] = 100; }
  /** Checked before use: never more than 5 times up or down, so a wrong number can not take the plan over. */
  bool valid() const { if (!version || homes < 20) return false; for (int i = 0; i < N; i++) if (w[i] < 20 || w[i] > 500) return false; return true; }
  static int group(int usual) { return usual <= 21 ? 0 : usual <= 24 ? 1 : 2; }
  float u(int usual, int k) const { return w[group(usual) * NU + k] / 100.0f; }
  float h(int k) const { return w[GROUPS * NU + k] / 100.0f; }
  float l(int k) const { return w[GROUPS * NU + NH + k] / 100.0f; }
};

class Brain {
 public:
  static const int NM = 11, NU = 7, NH = 3, NL = 3, CELLS = NM * NU * NH * NL;
  static const int PARTS = 7, OFFS = 8;
  static const uint8_t VERSION = 1;

  static constexpr float DOUBT = .05f;      // how much of the belief a press sends back to the start
  static constexpr float DARE = .18f, DARE_MORE = .12f;   // accepted chance of "too warm": quiet hours, and how much more when the grid is short

  /** What is kept in flash for each room. */
  struct Saved {
    uint8_t  version;
    uint8_t  usual;          // the family's usual setting before the puck changed anything, 0 = not known yet
    uint8_t  nights;         // evenings with the AC on since then, stops at 250
    uint8_t  shown;          // the number their own remote showed last, 0 = not heard
    uint8_t  care;           // a baby or an older person sleeps here: never above 26 C
    uint8_t  offN;           // switch-off times kept below
    uint16_t choices;        // how many of their choices it has learned from
    uint16_t off[OFFS];      // the last switch-off times at night, minutes after midnight
    uint8_t  belief[CELLS];  // 0 = most likely, 8 steps = e times less likely
  } s;

  SharedStart shared;

  Brain() { shared.clear(); memset(&s, 0, sizeof s); reset(); }
  void reset() {
    const uint8_t keepCare = s.version == VERSION ? s.care : 0;
    memset(&s, 0, sizeof s);
    s.version = VERSION; s.care = keepCare;
    start(p, 0); pack(); clearDay();
  }
  /** After the saved part was read from flash. False (and a fresh start) if it was not usable. */
  bool load() {
    if (s.version != VERSION || s.care > 1 || s.offN > OFFS || (s.usual && (s.usual < 16 || s.usual > 30))) { s.version = 0; reset(); return false; }
    for (int i = 0; i < CELLS; i++) p[i] = expf(-s.belief[i] / 8.0f) * sharedAt(i, s.usual ? clampi(s.usual, 18, 28) : 0);
    norm(); clearDay();
    return true;
  }
  /** A start from what the puck or the cloud already knew about this family. Only before the first choice. */
  void seed(int c) { if (!s.usual) { setUsual(c); pack(); } }

  /** New numbers from the boss. What this home taught the puck itself stays; only the start under it changes. */
  void setShared(const SharedStart& n) {
    const int u = s.usual ? clampi(s.usual, 18, 28) : 0;
    for (int i = 0; i < CELLS; i++) p[i] /= sharedAt(i, u);
    shared = n;
    for (int i = 0; i < CELLS; i++) p[i] *= sharedAt(i, u);
    norm(); changed = true; think(part);
  }
  static const int VOTE = NU + NH + NL;
  /** What this home alone says about the same 13 things, without the boss's own opinion in it. This is all the puck tells the
   *  cloud's model: no times, no temperatures of the room, nothing about who lives here. Each part adds up to 100. */
  void vote(uint8_t v[VOTE]) const {
    float x[VOTE]; for (int i = 0; i < VOTE; i++) x[i] = 0;
    const int u = s.usual ? clampi(s.usual, 18, 28) : 0;
    for (int i = 0; i < CELLS; i++) { const float q = p[i] / sharedAt(i, u); x[i / (NH * NL) % NU] += q; x[NU + i / NL % NH] += q; x[NU + NH + i % NL] += q; }
    const int from[4] = {0, NU, NU + NH, VOTE};
    for (int g = 0; g < 3; g++) { float t = 0; for (int i = from[g]; i < from[g + 1]; i++) t += x[i]; for (int i = from[g]; i < from[g + 1]; i++) v[i] = (uint8_t)(100 * x[i] / t + .5f); }
  }

  bool known() const { return s.usual != 0; }
  int  top() const { return s.care ? 26 : (int)TUNE[2]; }
  /** Their own temperature right now, as learned. */
  int  own() const { return ownNow; }
  /** True once after the plan moved on to another part of the day. */
  bool moved() { const bool m = movedOn; movedOn = false; return m; }
  /** True once when something worth keeping in flash has changed. */
  bool dirty() { const bool d = changed; changed = false; if (d) pack(); return d; }
  bool coasting() const { return coast; }

  /** The setting the plan wants now. Call every minute, and after a press (`extra`, which counts no minute). */
  int plan(uint16_t minute, uint8_t rh, bool on, bool extra = false) {
    minuteNow = minute; rhNow = rhx(rh);
    const int k = partOf(minute);
    if (!on) {
      const bool ended = wasOn;
      if (wasOn) { endPart(); noteOff(minute); clearDay(); }
      if (ended || k != part || !dayReady) { part = k; think(k); }
      return want;
    }
    if (!wasOn) { wasOn = true; onMin = 0; part = k; fresh = true; think(k); }
    else if (k != part) { endPart(); part = k; fresh = k <= 1 && !chosen; think(k); movedOn = true; }
    if (!extra && onMin < 60000) { onMin++; if (onMin == 90 && s.usual && s.nights < 250) { s.nights++; changed = true; } }
    const bool c = coastNow(minute);
    if (c != coast) { coast = c; movedOn = true; }
    return coast ? coastSet : want;
  }
  /** After the rules ran: what the AC is really set to, and whether that was the plan (not their 2 hours, not "cool me fast").
   *  The number of a fast cooling (`fast`) says nothing about where the plan goes on from. */
  void ran(uint8_t setC, bool byPlan, bool fast = false, bool extra = false) {
    if (!wasOn) return;
    if (!fast) lastSet = setC;
    if (byPlan && !extra && planMin < 60000) planMin++;
    if (!byPlan) planMin = 0;
  }

  /** They chose `c` while the AC was at `was`. A clear number: their own temperature. */
  void chose(int c, int was, uint16_t minute, uint8_t rh) {
    const int k = partOf(minute); const float h = rhx(rh);
    if (!s.usual) setUsual(c);
    else if (c != was) doubt();
    if (c < s.usual && s.usual > 27) s.usual = (uint8_t)clampi(c, 16, 30);      // they no longer like it that warm
    if (c < was) roof = c + 1;
    if (c != was) for (int i = 0; i < CELLS; i++) { const float q = centre(i, h, k); p[i] *= ((c < was ? hot(i, was, q) : cold(was, q)) * seen(k) + .02f) * near(c, q, .8f); }
    after(c);
  }
  /** "Too warm" (-1) or "Too cold" (+1) at setting `was`, now `c`: it says this was too much, not what they like best. */
  void tapped(int dir, int was, int c, uint16_t minute, uint8_t rh) {
    const int k = partOf(minute); const float h = rhx(rh);
    if (!s.usual) s.usual = (uint8_t)clampi(was, 16, 30);
    doubt();
    if (dir < 0) roof = c;
    for (int i = 0; i < CELLS; i++) { const float q = centre(i, h, k); p[i] *= (dir < 0 ? hot(i, was, q) : cold(was, q)) + .03f; }
    after(c);
  }
  /** Their remote showed 16 to 20 in a hot room ("cool me fast"). In a new home it is a hint that they like it cool. */
  void lowHint(int c) { if (!s.usual) { start(p, 0); for (int i = 0; i < CELLS; i++) p[i] *= near(c < 18 ? 20 : c, centre(i, 0, 1), 2.0f); norm(); s.usual = (uint8_t)clampi(lroundf(mean(0, 1)), 18, 24); changed = true; think(part); } }
  /** The number their remote just showed. True if it is the one it showed before (a switch-on sends the old number again). */
  bool shownBefore(int c) { const bool same = s.shown == c; if (!same) { s.shown = (uint8_t)c; changed = true; } return same; }
  /** "Back to the plan": the limit for the rest of this night is lifted. */
  void again() { roof = 30; if (wasOn) think(part); }
  void setCare(bool on) { if (s.care != (on ? 1 : 0)) { s.care = on ? 1 : 0; changed = true; think(part); } }

  /** The plan for the next 24 hours, one setting for each part of the day, if nobody touches the AC. For the app: it shows
   *  exactly this and works nothing out itself. */
  const int8_t* day() {
    if (!dayReady) {
      int last = want;
      dayPlan[part] = (int8_t)want;
      for (int n = 1; n < PARTS; n++) {
        const int k = (part + n) % PARTS; const bool morning = k < part;     // from 7 AM on it is a new day
        last = target(k, k <= 1, last, morning ? 30 : roof);
        dayPlan[k] = (int8_t)last;
      }
      dayReady = true;
    }
    return dayPlan;
  }

  /** How likely `c` is too warm for them in this part of the day (0 to 1). */
  float tooWarm(int c, int k) const { float y = 0; for (int i = 0; i < CELLS; i++) y += p[i] * hot(i, c, centre(i, rhNow, k)); return y; }

  // 7 AM to 7 PM, 7-10 PM, 10-11, 11-1, 1-2, 2-4, 4-7 AM
  static int partOf(uint16_t m) { return m >= 1380 ? 3 : m >= 1320 ? 2 : m >= 1140 ? 1 : m >= 420 ? 0 : m >= 240 ? 6 : m >= 120 ? 5 : m >= 60 ? 4 : 3; }

 private:
  float p[CELLS];
  float rhNow = 0;
  uint16_t minuteNow = 0, onMin = 0, planMin = 0;
  int part = 0, want = 24, ownNow = 24, lastSet = 0, coastSet = 24, roof = 30;
  int8_t dayPlan[PARTS];
  bool dayReady = false;
  bool wasOn = false, fresh = true, chosen = false, movedOn = false, changed = false, coast = false;

  static int clampi(int v, int lo, int hi) { return v < lo ? lo : v > hi ? hi : v; }
  static float rhx(uint8_t rh) { const float x = ((float)rh - 60.0f) / 20.0f; return x < -1.5f ? -1.5f : x > 1.75f ? 1.75f : x; }
  /** The normal curve from a small table made once: an exact one is slow on the puck. */
  static float phi(float x) {
    TG_SLOW_MEM static float T[129]; static bool made = false;
    if (!made) { for (int i = 0; i < 129; i++) T[i] = 0.5f * erfcf(-0.70711f * (i - 64) / 16.0f); made = true; }
    const float y = x * 16.0f + 64.5f;
    return y < 0 ? 0.0f : y >= 129 ? 1.0f : T[(int)y];
  }
  static float near(int c, float centre, float w) { const float d = ((float)c - centre) / w; return expf(-0.5f * d * d); }
  static float like(int i) { return 18.0f + i / (NU * NH * NL); }
  static float extra_(int i) { static const float U[NU] = {.25f, .75f, 1.5f, 2.5f, 3.5f, 5, 7}; return U[i / (NH * NL) % NU]; }
  static float centre(int i, float h, int k) {
    static const float HU[NH] = {-.9f, -.3f, .3f}, LA[NL] = {-.4f, .4f, 1.2f};
    return like(i) + HU[i / NL % NH] * h + (k >= 5 ? LA[i % NL] : 0.0f);
  }
  static float hot(int i, int c, float q) { return phi(((float)c - q - extra_(i)) * 2); }
  static float cold(int c, float q) { return phi((q - 1.5f - (float)c) * 2); }
  static float seen(int k) { return k < 3 ? .7f : .4f; }
  /** How sure it must be: it dares more in the hours the grid is short. */
  static float dare(int k) { static const float G[PARTS] = {4, 9, 10, 9.5f, 9, 6, 6}; return (k == 1 || k == 2) && TUNE[5] > 0 ? TUNE[5] : k == 3 && TUNE[6] > 0 ? TUNE[6] : TUNE[0] + TUNE[1] * (G[k] - 4) / 6; }

  void norm() { float t = 0; for (int i = 0; i < CELLS; i++) t += (p[i] += 1e-10f); for (int i = 0; i < CELLS; i++) p[i] /= t; }
  /** Kept without the boss's numbers: they can change while this room is not in use. */
  void pack() {
    const int u = s.usual ? clampi(s.usual, 18, 28) : 0; float m = 0;
    for (int i = 0; i < CELLS; i++) { const float q = p[i] / sharedAt(i, u); if (q > m) m = q; }
    for (int i = 0; i < CELLS; i++) { const float v = -8.0f * logf(p[i] / sharedAt(i, u) / m + 1e-20f); s.belief[i] = (uint8_t)(v > 255 ? 255 : v + .5f); }
  }
  /** Before any choice: what 975 Indian AC homes set (AEEE survey), and on how much warmer they accept only what the
   *  boss has learned from other homes (nothing while there are few). */
  float sharedAt(int i, int usual) const { return (usual ? shared.u(usual, i / (NH * NL) % NU) : 1.0f) * shared.h(i / NL % NH) * shared.l(i % NL); }
  float prior(int i, int usual) const {
    static const float SURVEY[NM] = {6, 1, 7, 4, 16, 10, 20, 12, 10, 8, 2};
    const float v = (SURVEY[i / (NU * NH * NL)] + 1) * sharedAt(i, usual);
    return usual ? v * near(usual, centre(i, 0, 0), .8f) : v;
  }
  float priorSum(int usual) const { float t = 0; for (int i = 0; i < CELLS; i++) t += prior(i, usual); return t; }
  void start(float* q, int usual) const { const float t = priorSum(usual); for (int i = 0; i < CELLS; i++) q[i] = prior(i, usual) / t; }
  void setUsual(int c) { s.usual = (uint8_t)clampi(c, 16, 30); s.nights = 0; start(p, clampi(c, 18, 28)); changed = true; }
  /** Weeks of quiet nights make it very sure. A press says "maybe not": part of the belief goes back to the start, so the
   *  press always counts. */
  void doubt() {
    const int u = clampi(s.usual, 18, 28); const float t = priorSum(u);
    for (int i = 0; i < CELLS; i++) p[i] = (1 - DOUBT) * p[i] + DOUBT * prior(i, u) / t;
  }
  void clearDay() {
    roof = 30; wasOn = false; fresh = true; chosen = false; coast = false; onMin = planMin = 0; lastSet = 0; }
  void after(int c) { norm(); if (s.choices < 65535) s.choices++; chosen = true; fresh = false; planMin = 0; changed = true; lastSet = clampi(c, 16, 30); think(part); }

  /** A part of the day is over. Nobody touched the AC while the plan was running: this setting is probably fine. */
  void endPart() {
    if (planMin >= 30 && lastSet) {
      for (int i = 0; i < CELLS; i++) { const float q = centre(i, rhNow, part), v = seen(part) * (hot(i, lastSet, q) + cold(lastSet, q)); p[i] *= 1 - .98f * (v > 1 ? 1 : v); }
      norm(); changed = true;
    }
    planMin = 0;
  }
  void noteOff(uint16_t m) {
    // tastes change with the season: once a day the belief moves 1% back to the start
    if (onMin >= 120 && s.usual) {
      const int u = clampi(s.usual, 18, 28); const float t = priorSum(u);
      for (int i = 0; i < CELLS; i++) p[i] = expf(.99f * logf(p[i]) + .01f * logf(prior(i, u) / t + 1e-10f));
      norm(); changed = true;
    }
    if (onMin < 120 || m < 60 || m > 600) return;      // only a night that ends between 1 and 10 AM
    if (s.offN == OFFS) { memmove(s.off, s.off + 1, sizeof s.off - sizeof s.off[0]); s.offN--; }
    s.off[s.offN++] = m; changed = true;
  }
  /** The last 45 minutes before they usually switch off: the room stays cool by itself. Only if their habit is clear
   *  and this is probably still comfortable. Never in a room with a baby or an older person. */
  bool coastNow(uint16_t m) {
    if (s.care || s.offN < 5 || partOf(m) < 4 || chosen) return false;
    uint16_t v[OFFS]; memcpy(v, s.off, sizeof v);
    for (int i = 1; i < s.offN; i++) for (int j = i; j && v[j] < v[j - 1]; j--) { const uint16_t t = v[j]; v[j] = v[j - 1]; v[j - 1] = t; }
    const int mid = v[s.offN / 2];
    if (v[s.offN - 2] - v[1] > 120 || (int)m < mid - 45 || (int)m >= mid + 15) return false;
    if (coast) return true;
    const int c = clampi(want + 2, 16, ownNow >= top() ? want : top());
    if (c <= want || tooWarm(c, part) >= .25f) return false;
    coastSet = c;
    return true;
  }
  float mean(float h, int k) const { float y = 0; for (int i = 0; i < CELLS; i++) y += p[i] * centre(i, h, k); return y; }
  int ownAt(int k) const {
    if (!s.usual) return 24;
    const int o = clampi((int)lroundf(mean(rhNow, k)), 18, 30);
    return s.usual > 27 && o < s.usual ? s.usual : o;         // who likes it that warm is never pulled cooler
  }
  void think(int k) { dayReady = false; ownNow = ownAt(k); want = target(k); }

  int target(int k) const { return target(k, fresh || !lastSet, lastSet, roof); }
  int target(int k, bool first, int last, int most_) const {
    const int usual = s.usual ? s.usual : 24, o = ownAt(k);
    const int most = (usual <= 21 ? 5 : usual <= 23 ? 4 : 3) + (int)TUNE[3] - 3, up = o >= top() ? 0 : clampi(most, 0, top() - o);
    int best = -1, least = o; float bad = 9;
    for (int c = clampi(o - 1, 16, 30); c <= clampi(o + up, 16, 30); c++) {
      float h = 0, d = 0;
      for (int i = 0; i < CELLS; i++) { const float q = centre(i, rhNow, k); h += p[i] * hot(i, c, q); d += p[i] * cold(c, q); }
      if (h <= dare(k)) best = c;
      if (h + d < bad) { bad = h + d; least = c; }
    }
    int t = best >= 0 ? best : least;
    const int step = first ? usual + (s.nights < most ? s.nights : most) : last + (int)TUNE[4];
    if (t > step) t = step;
    if (t > most_) t = most_;
    if (s.usual > 27 && t < o && most_ == 30) t = o;
    return clampi(t, 16, 30);
  }
};

}  // namespace tg
