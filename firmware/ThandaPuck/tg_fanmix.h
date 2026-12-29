// The AC's fan with a taught remote: every fan speed is taught ONCE, at any temperature, and works with all of them.
// An AC remote sends its whole setting with every press. The temperatures are already taught, so what differs between
// "fan low" and "fan high" is the fan's own place in the signal. That place is put into the taught temperature signal, and
// the control sum at the end is made right again. Which sum this remote uses is found from the taught signals themselves:
// it must fit them, or nothing is sent. Plain C++, tested on a computer (firmware/test_fanmix.cpp).
#pragma once
#include <stdint.h>
#include <string.h>
#include "tg_capture.h"

namespace tgmix {

const uint16_t MAX_BYTES = 40;            // 320 bits: longer remotes are left alone
const uint8_t MAX_PARTS = 4, SPEEDS = 4;  // 0 auto, 1 low, 2 medium, 3 high

struct Bits {
  uint8_t b[MAX_BYTES];
  uint16_t n = 0;
  uint8_t parts = 0;
  uint16_t start[MAX_PARTS + 1];
  bool get(uint16_t i) const { return b[i >> 3] >> (i & 7) & 1; }
  void set(uint16_t i, bool v) { if (v) b[i >> 3] |= 1 << (i & 7); else b[i >> 3] &= ~(1 << (i & 7)); }
  uint16_t end(uint8_t p) const { return p + 1 < parts ? start[p + 1] : n; }
  bool sameShape(const Bits& o) const { return n && n == o.n && parts == o.parts && !memcmp(start, o.start, parts * sizeof(uint16_t)); }
};

/** Calls each(bit number, index of its pulse, value) for every data bit. False when this is not a plain long/short gap signal. */
template <class F> inline bool eachBit(const uint16_t* buf, uint16_t n, tgcap::Shape& s, uint16_t* start, uint8_t& parts, uint16_t& bits, F each) {
  s = tgcap::shapeOf(buf, n);
  if (!s.regular || (uint32_t)s.p1 * 10 < (uint32_t)s.p0 * 14) return false;
  const uint32_t mid = ((uint32_t)s.p0 + s.p1) / 2, longest = (uint32_t)s.p1 * 3 / 2;
  parts = 0; bits = 0;
  bool open = false;
  for (uint16_t i = 0; i + 1 < n; i += 2) {
    const uint32_t both = (uint32_t)buf[i] + buf[i + 1];
    if ((uint32_t)buf[i] > (uint32_t)s.med * 2 || both > longest) { open = false; continue; }   // start pulse, or the pause between two parts
    if (!open) { if (parts >= MAX_PARTS) return false; start[parts++] = bits; open = true; }
    if (bits >= MAX_BYTES * 8) return false;
    each(bits++, i, both > mid);
  }
  return bits >= 24;
}

inline bool read(const uint16_t* buf, uint16_t n, Bits& out) {
  tgcap::Shape s;
  memset(out.b, 0, sizeof out.b);
  const bool ok = eachBit(buf, n, s, out.start, out.parts, out.n, [&](uint16_t i, uint16_t, bool v) { out.set(i, v); });
  if (!ok) out.n = 0;
  return ok;
}

/** How one part of the signal makes its control sum. */
struct Sum {
  bool used = false;
  bool msb = false, nib = false, parts4 = false, exor = false, minus = false;   // see value()
  uint8_t at = 0;        // which byte (or half byte, nib) holds it
  uint8_t plus = 0;
};

class FanMix {
 public:
  enum Why : uint8_t { READY, FEW, NO_READ, NO_SUM, SAME };
  Why why = FEW;

  void clear() { temps_ = 0; have_ = 0; why = FEW; }
  bool addTemp(const uint16_t* buf, uint16_t n) {
    if (temps_ >= MAX_TEMPS || !read(buf, n, temp_[temps_])) return false;
    temps_++; return true;
  }
  bool addSpeed(uint8_t f, const uint16_t* buf, uint16_t n) {
    Bits b;
    have_ &= ~(1 << f);
    if (f >= SPEEDS || !read(buf, n, b)) return false;
    speed_[f] = b; have_ |= 1 << f; return true;
  }
  uint8_t have() const { return have_; }
  /** The speeds that can be put into any taught temperature, bit n = speed n. */
  uint8_t ready() const { return why == READY ? have_ : 0; }

  /** Works out the fan's place and the control sum. */
  Why learn() {
    dropOdd();
    uint8_t count = 0;
    for (uint8_t f = 0; f < SPEEDS; f++) if (have_ >> f & 1) count++;
    if (count < 2 || temps_ < 4) return why = FEW;
    const Bits& ref = temp_[0];
    for (uint8_t f = 0; f < SPEEDS; f++) if ((have_ >> f & 1) && !speed_[f].sameShape(ref)) return why = NO_READ;
    uint8_t byTemp[MAX_BYTES] = {0};
    memset(place_, 0, sizeof place_);
    for (uint8_t i = 1; i < temps_; i++) for (uint16_t k = 0; k < MAX_BYTES; k++) byTemp[k] |= temp_[i].b[k] ^ ref.b[k];
    int first = -1;
    for (uint8_t f = 0; f < SPEEDS; f++) if (have_ >> f & 1) {
      if (first < 0) { first = f; continue; }
      for (uint16_t k = 0; k < MAX_BYTES; k++) place_[k] |= speed_[f].b[k] ^ speed_[first].b[k];
    }
    for (uint8_t p = 0; p < ref.parts; p++) {
      sum_[p] = Sum();
      bool moves = false, shared = false;
      for (uint16_t i = ref.start[p]; i < ref.end(p); i++) if (marked(place_, i)) { moves = true; if (marked(byTemp, i)) shared = true; }
      if (!moves) continue;
      if (findSum(p)) {
        // the sum is worked out again; a clock in the signal moved while the temperatures were taught, and is not the fan
        for (uint16_t i = ref.start[p]; i < ref.end(p); i++) if (inSum(p, i) || marked(byTemp, i)) place_[i >> 3] &= ~(1 << (i & 7));
      } else if (shared) return why = NO_SUM;      // a sum there is, but not one we know: never guess
    }
    dropClock(byTemp);
    wholePlace(byTemp);
    for (uint8_t a = 0; a < SPEEDS; a++) for (uint8_t b = a + 1; b < SPEEDS; b++)
      if ((have_ >> a & 1) && (have_ >> b & 1) && samePlace(speed_[a], speed_[b])) return why = SAME;
    return why = READY;
  }

  /** Puts this fan speed into a taught signal. The buffer is only changed when true. */
  bool apply(uint16_t* buf, uint16_t n, uint8_t f) const {
    if (!(ready() >> f & 1)) return false;
    Bits b;
    if (!read(buf, n, b) || !b.sameShape(temp_[0])) return false;
    const Bits was = b;
    for (uint8_t p = 0; p < b.parts; p++) if (sum_[p].used && value(b, p, sum_[p]) != held(b, p, sum_[p])) return false;
    for (uint16_t i = 0; i < b.n; i++) if (marked(place_, i)) b.set(i, speed_[f].get(i));
    for (uint8_t p = 0; p < b.parts; p++) if (sum_[p].used) put(b, p, sum_[p], value(b, p, sum_[p]));
    tgcap::Shape s; uint16_t start[MAX_PARTS + 1], bits; uint8_t parts;
    return eachBit(buf, n, s, start, parts, bits, [&](uint16_t i, uint16_t at, bool v) {
      (void)v;
      if (b.get(i) != was.get(i)) { const int gap = (int)(b.get(i) ? s.p1 : s.p0) - (int)buf[at]; buf[at + 1] = (uint16_t)(gap > 100 ? gap : 100); }
    });
  }

 private:
  static const uint8_t MAX_TEMPS = 16;
  Bits temp_[MAX_TEMPS], speed_[SPEEDS];
  uint8_t temps_ = 0, have_ = 0;
  uint8_t place_[MAX_BYTES];               // the fan's own bits
  Sum sum_[MAX_PARTS];

  static bool marked(const uint8_t* m, uint16_t i) { return m[i >> 3] >> (i & 7) & 1; }
  bool samePlace(const Bits& a, const Bits& b) const {
    for (uint16_t k = 0; k < MAX_BYTES; k++) if ((a.b[k] ^ b.b[k]) & place_[k]) return false;
    return true;
  }
  /**
   * Many remotes also send the time of day, and a minute may pass between two fan presses. A byte that already moved while
   * the temperatures were taught, and that does not tell every speed from every other, is such a clock and not the fan.
   */
  void dropClock(const uint8_t* byTemp) {
    const Bits& ref = temp_[0];
    for (uint8_t p = 0; p < ref.parts; p++) for (uint16_t from = ref.start[p]; from < ref.end(p); from += 8) {
      const uint16_t to = from + 8 < ref.end(p) ? from + 8 : ref.end(p);
      bool ours = false, moved = false, all = true;
      for (uint16_t i = from; i < to; i++) { ours |= marked(place_, i); moved |= marked(byTemp, i); }
      if (!ours || !moved) continue;
      for (uint8_t a = 0; a < SPEEDS; a++) for (uint8_t b = a + 1; b < SPEEDS; b++) if ((have_ >> a & 1) && (have_ >> b & 1)) {
        bool differ = false;
        for (uint16_t i = from; i < to; i++) if (marked(place_, i) && speed_[a].get(i) != speed_[b].get(i)) differ = true;
        all &= differ;
      }
      if (!all) for (uint16_t i = from; i < to; i++) place_[i >> 3] &= ~(1 << (i & 7));
    }
  }
  /**
   * The temperatures were taught with a fan speed of their own, maybe one that is not among the speeds taught here. Its
   * bits in the fan's byte must go too, or two speeds would be mixed into one.
   */
  void wholePlace(const uint8_t* byTemp) {
    const Bits& ref = temp_[0];
    for (uint8_t p = 0; p < ref.parts; p++) for (uint16_t from = ref.start[p]; from < ref.end(p); from += 8) {
      const uint16_t to = from + 8 < ref.end(p) ? from + 8 : ref.end(p);
      bool ours = false;
      for (uint16_t i = from; i < to; i++) ours |= marked(place_, i);
      if (!ours) continue;
      for (uint16_t i = from; i < to; i++) {
        if (marked(byTemp, i) || (sum_[p].used && inSum(p, i))) continue;
        for (uint8_t f = 0; f < SPEEDS; f++) if ((have_ >> f & 1) && speed_[f].get(i) != ref.get(i)) place_[i >> 3] |= 1 << (i & 7);
      }
    }
  }
  /** Temperature signals of another length than most (a bad press long ago) are left out. */
  void dropOdd() {
    uint8_t best = 0, votes = 0;
    for (uint8_t i = 0; i < temps_; i++) { uint8_t v = 0; for (uint8_t j = 0; j < temps_; j++) if (temp_[j].sameShape(temp_[i])) v++; if (v > votes) { votes = v; best = i; } }
    if (!votes) return;
    const Bits ref = temp_[best];
    uint8_t k = 0;
    for (uint8_t i = 0; i < temps_; i++) if (temp_[i].sameShape(ref)) { if (k != i) temp_[k] = temp_[i]; k++; }
    temps_ = k;
  }

  static uint8_t unit(const Bits& b, uint16_t from, uint8_t len, bool msb) {
    uint8_t v = 0;
    for (uint8_t i = 0; i < len; i++) if (b.get(from + i)) v |= 1 << (msb ? len - 1 - i : i);
    return v;
  }
  static uint8_t held(const Bits& b, uint8_t p, const Sum& s) { const uint8_t w = s.nib ? 4 : 8; return unit(b, b.start[p] + s.at * w, w, s.msb); }
  static void put(Bits& b, uint8_t p, const Sum& s, uint8_t v) {
    const uint8_t w = s.nib ? 4 : 8;
    for (uint8_t i = 0; i < w; i++) b.set(b.start[p] + s.at * w + i, v >> (s.msb ? w - 1 - i : i) & 1);
  }
  bool inSum(uint8_t p, uint16_t i) const {
    const uint8_t w = sum_[p].nib ? 4 : 8;
    const uint16_t from = temp_[0].start[p] + sum_[p].at * w;
    return i >= from && i < from + w;
  }
  /** What the sum should be: whole bytes or half bytes, added or xor-ed, over everything in the part but the sum itself. */
  static uint8_t value(const Bits& b, uint8_t p, const Sum& s) {
    const uint8_t hold = s.nib ? 4 : 8, w = s.nib || s.parts4 ? 4 : 8;
    const uint16_t len = b.end(p) - b.start[p], sumAt = s.at * hold;
    uint8_t v = 0;
    for (uint16_t i = 0; i + w <= len; i += w) {
      if (i >= sumAt && i < sumAt + hold) continue;
      const uint8_t u = unit(b, b.start[p] + i, w, s.msb);
      v = s.exor ? v ^ u : v + u;
    }
    if (s.minus) v = -v;
    v = s.exor ? v ^ s.plus : v + s.plus;
    return s.nib ? v & 15 : v;
  }
  const Bits& firstSpeed() const { for (uint8_t f = 0; f < SPEEDS; f++) if (have_ >> f & 1) return speed_[f]; return temp_[0]; }
  /** The one that fits the taught signals. A sum that never changes proves nothing and is not taken. */
  bool findSum(uint8_t p) {
    const uint16_t len = temp_[0].end(p) - temp_[0].start[p];
    for (uint8_t kind = 0; kind < 3; kind++) for (uint8_t how = 0; how < 3; how++) for (uint8_t msb = 0; msb < 2; msb++) {
      Sum s; s.used = true; s.nib = kind == 2; s.parts4 = kind == 1; s.exor = how == 2; s.minus = how == 1; s.msb = msb;
      const uint8_t units = len / (s.nib ? 4 : 8);
      for (uint8_t back = 1; back <= (s.nib ? 4 : 2) && back < units; back++) {
        s.at = units - back; s.plus = 0;
        const Bits& base = firstSpeed();
        const uint8_t h = held(base, p, s), v = value(base, p, s), mask = s.nib ? 15 : 255;
        s.plus = (s.exor ? h ^ v : h - v) & mask;
        uint8_t others = 0; uint32_t seen[8] = {0};
        uint8_t wrong = 0;
        bool fits = true;
        for (uint8_t i = 0; fits && i < temps_ + SPEEDS; i++) {
          if (i >= temps_ && !(have_ >> (i - temps_) & 1)) continue;
          const Bits& b = i < temps_ ? temp_[i] : speed_[i - temps_];
          const uint8_t got = held(b, p, s);
          // one or two temperatures heard with an error long ago must not spoil the rest: apply() leaves those alone
          if (value(b, p, s) != got) { if (i < temps_ && wrong < temps_ / 6) wrong++; else fits = false; continue; }
          if (!(seen[got >> 5] >> (got & 31) & 1)) { seen[got >> 5] |= 1UL << (got & 31); others++; }
        }
        if (fits && others >= 4) { sum_[p] = s; return true; }
      }
    }
    return false;
  }
};

}  // namespace tgmix
