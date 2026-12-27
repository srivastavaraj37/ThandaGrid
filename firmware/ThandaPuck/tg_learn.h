// Personal comfort learning. Pure C++, no Arduino calls, so it is tested on a laptop (firmware/test_learn.cpp).
//
// Every time the family chooses a temperature (their remote, the app, "I feel hot") or taps "Too cold" /
// "Too warm", the puck notes how far their choice was from the start (24 C, tg_logic.h), together with the room
// temperature, the humidity and the time of day. A small model learns from those examples their own temperature:
//
//   preference (C against the start) = w0 + w1 * room + w2 * humidity + w3 * evening
//
// It is fitted by ridge regression with fading memory (linear regression where older examples count less), one
// example at a time, so it runs on the puck itself with no cloud and no stored history: only a 4 x 4 summary of
// the examples is kept. The model starts at "no preference" and moves only as far as the examples show: one
// choice moves it a little, the same choice again moves it further. An example from about 10 choices ago counts
// half, so it follows a family whose taste changes with the season.
// How fast it learns was set before it reaches a home: on simulated families whose temperatures follow a survey of
// 975 Indian AC homes, 95% were comfortable after two choices or fewer (ml/tune_learning.py).
// The comfort rules (tg_logic.h) then move around the learned temperature.
#pragma once
#include <math.h>
#include <stdint.h>
#include <string.h>

namespace tg {

class ComfortLearner {
 public:
  static const int N = 4;

  ComfortLearner() { reset(); }

  void reset() {
    memset(A, 0, sizeof A);
    memset(b, 0, sizeof b);
    memset(w, 0, sizeof w);
    count = 0;
  }

  /** The features of a moment: always 1, room and humidity around the usual, and evening (5 PM to 2 AM). */
  static void features(float roomC, uint8_t rh, uint16_t minute, float x[N]) {
    x[0] = 1.0f;
    x[1] = clampf((roomC - 25.0f) / 3.0f, -2.0f, 2.0f);
    x[2] = clampf(((float)rh - 60.0f) / 20.0f, -2.0f, 2.0f);
    x[3] = (minute >= 17 * 60 || minute < 2 * 60) ? 1.0f : 0.0f;
  }

  /** The learned preference for this moment, in C against the start (minus = cooler). 0 before any example. */
  float predict(float roomC, uint8_t rh, uint16_t minute) const {
    if (!count) return 0.0f;
    float x[N];
    features(roomC, rh, minute, x);
    float y = 0;
    for (int i = 0; i < N; i++) y += w[i] * x[i];
    return clampf(y, MIN_PREF, MAX_PREF);
  }

  /** The preference rounded to whole degrees, as the AC takes it. */
  int8_t offset(float roomC, uint8_t rh, uint16_t minute) const {
    return (int8_t)lroundf(predict(roomC, rh, minute));
  }

  /** One example: at this moment the family wanted `wanted` C against the start. */
  void learn(float roomC, uint8_t rh, uint16_t minute, float wanted) {
    if (isnan(roomC)) return;
    float x[N];
    features(roomC, rh, minute, x);
    wanted = clampf(wanted, MIN_PREF, MAX_PREF);
    for (int i = 0; i < N; i++) {                 // older examples fade, the new one is added
      b[i] = b[i] * FORGET + x[i] * wanted;
      for (int j = 0; j < N; j++) A[i][j] = A[i][j] * FORGET + x[i] * x[j];
    }
    if (count < 65535) count++;
    solve();
  }

  uint16_t examples() const { return count; }

  // stored as it is in the puck's flash; w is worked out again from A and b
  float A[N][N];
  float b[N];
  float w[N];
  uint16_t count;

  static constexpr float MIN_PREF = -6.0f, MAX_PREF = 4.0f;   // 18 to 28 C around the 24 C start

 private:
  // Pulls toward "no preference". Light on the overall preference, so one choice counts for most and the family
  // feels it learn at once; heavier on room, humidity and evening, which need a few examples to tell apart.
  static float ridge(int i) { return i == 0 ? 0.1f : 1.0f; }
  static constexpr float FORGET = 0.93f;   // an example from about 10 choices ago counts half
  static float clampf(float v, float lo, float hi) { return v < lo ? lo : v > hi ? hi : v; }

  // w = (A + RIDGE * I)^-1 b, by Gaussian elimination on a 4 x 4 system
  void solve() {
    float m[N][N + 1];
    for (int i = 0; i < N; i++) {
      for (int j = 0; j < N; j++) m[i][j] = A[i][j] + (i == j ? ridge(i) : 0.0f);
      m[i][N] = b[i];
    }
    for (int c = 0; c < N; c++) {
      int piv = c;
      for (int r = c + 1; r < N; r++) if (fabsf(m[r][c]) > fabsf(m[piv][c])) piv = r;
      if (fabsf(m[piv][c]) < 1e-6f) { memset(w, 0, sizeof w); return; }
      if (piv != c) for (int j = 0; j <= N; j++) { const float t = m[c][j]; m[c][j] = m[piv][j]; m[piv][j] = t; }
      for (int r = 0; r < N; r++) {
        if (r == c) continue;
        const float f = m[r][c] / m[c][c];
        for (int j = c; j <= N; j++) m[r][j] -= f * m[c][j];
      }
    }
    for (int i = 0; i < N; i++) w[i] = m[i][N] / m[i][i];
  }
};

/**
 * The comfort profile the cloud works out each day from this family's whole history (every choice since the
 * last reset, not only the last ten): the same room and humidity response, plus how the wish changes through
 * the day in eight 3-hour parts (for example warmer in the early morning while sleeping). It comes to the puck
 * as a PROFILE command and is kept in flash. Without it the puck works exactly as before.
 */
struct CloudProfile {
  static const int BANDS = 8;
  uint32_t at;        // when the cloud made it (epoch seconds), 0 = none
  uint16_t n;         // how many choices it was learned from
  float w[3];         // overall, room, humidity (C against the start)
  float band[BANDS];  // added for each 3-hour part of the day, 0-3 h first

  void clear() { memset(this, 0, sizeof *this); }
  bool valid() const { return at != 0 && n != 0; }

  static int bandOf(uint16_t minute) { int b = minute / 180; return b < 0 ? 0 : b >= BANDS ? BANDS - 1 : b; }

  float predict(float roomC, uint8_t rh, uint16_t minute) const {
    if (!valid()) return 0.0f;
    float x[ComfortLearner::N];
    ComfortLearner::features(roomC, rh, minute, x);
    const float y = w[0] + w[1] * x[1] + w[2] * x[2] + band[bandOf(minute)];
    return y < ComfortLearner::MIN_PREF ? ComfortLearner::MIN_PREF : y > ComfortLearner::MAX_PREF ? ComfortLearner::MAX_PREF : y;
  }

  /** How much it counts next to the puck's own learning: 8 cloud choices count like 1 recent tap, at most 3, so
   *  fresh taps still lead and the profile matters most after a reset or on a new puck. */
  float weight() const { return valid() ? (n > 24 ? 24 : n) * 0.125f : 0.0f; }
};

/**
 * The preference the puck uses: its own recent learning and the cloud profile, each weighted by how much it has
 * seen. A fresh tap moves the puck's own part at once; the cloud part keeps the family's longer habits.
 */
inline float blendPref(const ComfortLearner& own, const CloudProfile& cloud, float roomC, uint8_t rh, uint16_t minute) {
  const float ownW = own.examples() ? own.A[0][0] : 0.0f;   // examples with older ones faded
  const float cloudW = cloud.weight();
  if (ownW + cloudW <= 0.0f) return 0.0f;
  const float y = (ownW * own.predict(roomC, rh, minute) + cloudW * cloud.predict(roomC, rh, minute)) / (ownW + cloudW);
  return y < ComfortLearner::MIN_PREF ? ComfortLearner::MIN_PREF : y > ComfortLearner::MAX_PREF ? ComfortLearner::MAX_PREF : y;
}

inline int8_t blendOffset(const ComfortLearner& own, const CloudProfile& cloud, float roomC, uint8_t rh, uint16_t minute) {
  return (int8_t)lroundf(blendPref(own, cloud, roomC, rh, minute));
}

}  // namespace tg
