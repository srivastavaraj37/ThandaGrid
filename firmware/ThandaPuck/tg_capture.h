// Cleaning up a remote's signal as the IR receiver heard it, before it is stored or compared.
// Plain C++ with no Arduino calls, so the same code is tested on a laptop (firmware/test_capture.cpp).
//
// Timings are: pulse, gap, pulse, gap ... in microseconds. AC remotes send one fixed pulse length and put the
// data in the gaps. A cheap receiver makes each pulse longer and the gap after it shorter by the same amount,
// differently for every pulse, so pulse + gap stays right. Sometimes it also cuts one pulse in two, or misses a
// gap so two pulses arrive as one long pulse.
#pragma once
#include <stdint.h>
#include <string.h>
#include <algorithm>

namespace tgcap {

const uint16_t MAX_TIMINGS = 1000;

struct Shape {
  uint16_t med = 0;      // the usual pulse as heard
  uint16_t unit = 0;     // the usual pulse as the remote sent it
  uint16_t p0 = 0, p1 = 0;   // pulse + gap for the short gap and the long gap
  bool regular = false;  // one pulse length, so the rules below apply
};

inline bool ordinary(uint16_t v, uint16_t med) { return (uint32_t)v * 20 > (uint32_t)med * 13 && (uint32_t)v * 20 < (uint32_t)med * 27; }
// a start pulse: the first pulse, or the first pulse after a pause (remotes that send several parts pause between
// them). A long pulse in the middle of the data is not a start pulse: it is two pulses heard as one.
inline bool header(const uint16_t* buf, uint16_t i, uint16_t med) { return i == 0 || buf[i - 1] > med * 4; }
inline bool near(int v, int target) { int d = v - target; if (d < 0) d = -d; return target > 0 && d * 5 <= target; }

inline Shape shapeOf(const uint16_t* buf, uint16_t n) {
  static uint16_t tmp[MAX_TIMINGS / 2 + 1];
  Shape s;
  uint16_t m = 0;
  for (uint16_t i = 0; i < n && m < MAX_TIMINGS / 2; i += 2) tmp[m++] = buf[i];
  if (m < 20) return s;
  std::sort(tmp, tmp + m);
  s.med = tmp[m / 2];
  if (s.med < 200) return s;
  uint16_t usual = 0;
  for (uint16_t i = 0; i < n; i += 2) if (ordinary(buf[i], s.med)) usual++;
  if (usual * 10 < (n / 2) * 8) return s;          // this remote uses several pulse lengths: leave it alone
  // A receiver only ever makes a pulse longer, so the shortest pulses are the nearest to what the remote sent.
  // (tmp is still the sorted pulse lengths here.)
  const uint16_t p10 = tmp[m / 10];
  s.unit = s.med - p10 > 80 ? p10 - 30 : s.med - 50;
  uint16_t k = 0;
  for (uint16_t i = 0; i + 1 < n; i += 2)
    if (ordinary(buf[i], s.med) && buf[i + 1] < s.med * 8) tmp[k++] = buf[i] + buf[i + 1];
  if (k < 16) return s;
  std::sort(tmp, tmp + k);
  const uint16_t lo = tmp[k / 20], hi = tmp[k - 1 - k / 20];
  if ((uint32_t)hi * 10 < (uint32_t)lo * 13) {
    s.p0 = s.p1 = tmp[k / 2];
  } else {
    const uint16_t mid = (lo + hi) / 2;
    uint16_t c0 = 0;
    while (c0 < k && tmp[c0] < mid) c0++;
    s.p0 = tmp[c0 / 2];
    s.p1 = tmp[c0 + (k - c0) / 2];
  }
  s.regular = true;
  return s;
}

/**
 * Tidies one heard signal in place and returns its new number of timings.
 * `refLen` is the number of timings this remote's other buttons have (0 when none is known yet). Only when the
 * signal is longer or shorter than that are cut pulses joined again or joined pulses separated, and only when
 * every piece fits the remote's own timing. Nothing about the remote's code is assumed.
 */
inline uint16_t tidyCapture(uint16_t* buf, uint16_t n, uint16_t refLen = 0) {
  const Shape s = shapeOf(buf, n);
  if (!s.regular) return n;
  const uint16_t med = s.med, unit = s.unit;

  const int g0 = (int)s.p0 - unit, g1 = (int)s.p1 - unit;
  // a pulse longer than this is two pulses heard as one, not one pulse that grew
  const int joinedFrom = 2 * unit + g0 * 6 / 10;

  // A pulse cut in two: pulse, a gap far too short to be real, pulse. Joined again while the signal is too long.
  const uint32_t tiny = std::min<uint32_t>(150, (uint32_t)med * 3 / 10);
  for (uint16_t i = 0; refLen && n > refLen && i + 3 < n; i += 2) {
    if (buf[i + 1] >= tiny) continue;
    buf[i] = buf[i] + buf[i + 1] + buf[i + 2];
    memmove(buf + i + 1, buf + i + 3, (n - i - 3) * sizeof(uint16_t));
    n -= 2;
    i -= 2;                                        // look at the same place once more
  }

  // Two pulses heard as one long pulse (the gap between them was missed). Separated while the signal is too
  // short. The long pulse and the gap after it together are exactly two pulses and two gaps, so the two gaps
  // are known from the total; only their order has to be read from the long pulse, and only when that is clear.
  for (uint16_t i = 2; refLen && n < refLen && n + 2 <= MAX_TIMINGS && i + 1 < n; i += 2) {
    if (header(buf, i, med) || (int)buf[i] <= joinedFrom) continue;
    const int total = (int)buf[i] + (int)buf[i + 1] - 2 * unit;      // the two gaps together
    int first = 0, second = 0;
    if (near(total + 2 * unit, 2 * unit + 2 * g0)) first = second = g0;
    else if (g1 != g0 && near(total + 2 * unit, 2 * unit + 2 * g1)) first = second = g1;
    else if (g1 != g0 && near(total + 2 * unit, 2 * unit + g0 + g1)) {
      const int missed = (int)buf[i] - 2 * unit - ((int)med - (int)unit);
      const int clear = (g1 - g0) / 3;
      if (missed - g0 < clear && g0 - missed < clear) { first = g0; second = g1; }
      else if (missed - g1 < clear && g1 - missed < clear) { first = g1; second = g0; }
    }
    if (!first) continue;
    memmove(buf + i + 2, buf + i, (n - i) * sizeof(uint16_t));
    buf[i] = unit; buf[i + 1] = (uint16_t)first; buf[i + 2] = unit; buf[i + 3] = (uint16_t)second;
    n += 2;
    i += 2;
  }

  // Every pulse gets the length the remote sent and its gap gets the rest, so pulse + gap is kept exactly.
  // Start pulses, pieces of a cut pulse and joined pulses are left as heard (the check below then refuses them).
  for (uint16_t i = 0; i < n; i += 2) {
    const bool one = !header(buf, i, med) && (int)buf[i] * 2 > (int)unit && (int)buf[i] <= joinedFrom;
    const int grew = one ? (int)buf[i] - (int)unit : 50;
    buf[i] = (uint16_t)((int)buf[i] - grew);
    if (i + 1 < n) { const int gap = (int)buf[i + 1] + grew; buf[i + 1] = (uint16_t)(gap > 100 ? gap : 100); }
  }
  return n;
}

/**
 * A signal that still cannot be trusted after tidying: far too short, or with a few pulses or gaps that do not
 * fit the rest. A few odd pulses in a regular signal mean damage; many mean the remote simply uses two lengths.
 */
inline const char* damageReason(const uint16_t* buf, uint16_t n);
inline bool damagedCapture(const uint16_t* buf, uint16_t n) { return damageReason(buf, n) != nullptr; }

// Why a signal is refused (for the puck's report), or nullptr when it is fine.
inline const char* damageReason(const uint16_t* buf, uint16_t n) {
  if (n < 40) return "too short";
  static uint16_t marks[MAX_TIMINGS / 2 + 1];
  uint16_t m = 0;
  for (uint16_t i = 0; i < n && m < MAX_TIMINGS / 2; i += 2) marks[m++] = buf[i];
  const uint16_t count = m;
  std::sort(marks, marks + m);
  const uint16_t med = marks[m / 2];
  if (!med) return "no pulses";
  uint16_t odd = 0;
  for (uint16_t i = 2; i < n; i += 2) {
    if (!header(buf, i, med) && ((uint32_t)buf[i] * 5 > (uint32_t)med * 9 || (uint32_t)buf[i] * 20 < (uint32_t)med * 9)) odd++;
    if ((uint32_t)buf[i - 1] * 10 < (uint32_t)med * 3) odd++;       // a gap that almost vanished
  }
  if (odd > 0 && odd * 8 < count) return "a few pulses or gaps far off";
  // In a one-pulse-length remote every pulse + gap is one of two lengths. One that is neither means the signal
  // was put together wrongly: refuse it, the family presses again.
  const Shape s = shapeOf(buf, n);
  if (s.regular && s.p0) {
    for (uint16_t i = 2; i + 2 < n; i += 2) {
      if (header(buf, i, s.med) || buf[i + 1] > s.med * 8) continue;
      const int sum = (int)buf[i] + (int)buf[i + 1];
      if (!near(sum, s.p0) && !near(sum, s.p1)) return "a bit that is neither short nor long";
    }
  }
  return nullptr;
}

/**
 * Like tidyCapture, also for the first button taught, when no other button tells how long a signal should be.
 * A damaged first press is tried once as one cut pulse too many and once as one missed gap too few; a try is
 * kept only when it passes damagedCapture. Otherwise the press is returned tidied as usual (and refused later).
 */
inline uint16_t tidyFirst(uint16_t* buf, uint16_t n, uint16_t refLen) {
  if (refLen) return tidyCapture(buf, n, refLen);
  static uint16_t trial[MAX_TIMINGS + 2];
  if (n > MAX_TIMINGS) return tidyCapture(buf, n, 0);
  const int tries[2] = {(int)n - 2, (int)n + 2};
  memcpy(trial, buf, n * sizeof(uint16_t));
  uint16_t plain = tidyCapture(trial, n, 0);
  if (!damagedCapture(trial, plain)) { memcpy(buf, trial, plain * sizeof(uint16_t)); return plain; }
  for (int t = 0; t < 2; t++) {
    if (tries[t] < 40 || tries[t] > (int)MAX_TIMINGS) continue;
    memcpy(trial, buf, n * sizeof(uint16_t));
    const uint16_t got = tidyCapture(trial, n, (uint16_t)tries[t]);
    if (got != n && !damagedCapture(trial, got)) { memcpy(buf, trial, got * sizeof(uint16_t)); return got; }
  }
  return tidyCapture(buf, n, 0);
}

}  // namespace tgcap
