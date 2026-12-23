// Laptop test for firmware/ThandaPuck/tg_capture.h:  g++ -std=c++17 firmware/test_capture.cpp && ./a.out
// Builds AC remote signals, distorts them the way a cheap IR receiver does, and checks that the tidied signal
// carries exactly the bits the remote sent, or is refused. A wrong signal must never be accepted.
#include <cstdio>
#include <cstdlib>
#include <vector>
#include "ThandaPuck/tg_capture.h"

struct Remote { const char* name; int hdrMark, hdrGap, mark, gap0, gap1, bits; };
static unsigned seed = 12345;
static int rnd(int n) { seed = seed * 1103515245u + 12345u; return (int)((seed >> 16) % (unsigned)n); }

static std::vector<uint16_t> frame(const Remote& r, const std::vector<int>& bits) {
  std::vector<uint16_t> f = {(uint16_t)r.hdrMark, (uint16_t)r.hdrGap};
  for (int b : bits) { f.push_back(r.mark); f.push_back(b ? r.gap1 : r.gap0); }
  f.push_back(r.mark);
  return f;
}
// the bits a signal carries, read the way an AC reads them: by the gap after each pulse
static std::vector<int> read(const Remote& r, const uint16_t* f, int n) {
  std::vector<int> bits;
  for (int i = 2; i + 1 < n; i += 2) bits.push_back(f[i + 1] > (r.gap0 + r.gap1) / 2);
  return bits;
}

int main() {
  const Remote remotes[] = {{"long frame, 3300/1700 header", 3300, 1700, 400, 500, 1250, 424},
                            {"short frame, 9000/4500 header", 9000, 4500, 560, 560, 1690, 104},
                            {"mid frame, 3500/1750 header", 3500, 1750, 435, 435, 1300, 216}};
  int failures = 0;
  for (const Remote& r : remotes) {
    int total = 0, accepted = 0, wrong = 0, oldRefused = 0, cleanRefused = 0;
    for (int stretchMax : {100, 200, 300}) for (int faults : {0, 1, 2}) for (int trial = 0; trial < 400; trial++) {
      std::vector<int> bits(r.bits);
      for (int& b : bits) b = rnd(2);
      std::vector<uint16_t> clean = frame(r, bits), f = clean;
      // every pulse grows by a different amount and its gap shrinks by the same
      for (size_t i = 0; i + 1 < f.size(); i += 2) { int g = 30 + rnd(stretchMax); if (g > f[i + 1] - 200) g = f[i + 1] - 200; if (g < 0) g = 0; f[i] += g; f[i + 1] -= g; }
      for (int k = 0; k < faults; k++) {
        size_t i = 4 + 2 * (size_t)rnd((int)f.size() / 2 - 6);
        if (rnd(2)) {            // one pulse cut in two
          uint16_t a = f[i] / 2 - 20; std::vector<uint16_t> ins = {a, 40, (uint16_t)(f[i] - a - 40)};
          f.erase(f.begin() + i); f.insert(f.begin() + i, ins.begin(), ins.end());
        } else {                 // a gap missed: two pulses heard as one
          uint16_t joined = f[i] + f[i + 1] + f[i + 2]; f.erase(f.begin() + i, f.begin() + i + 3); f.insert(f.begin() + i, joined);
        }
      }
      // what the old check did with this signal: any odd pulse refused it
      { std::vector<uint16_t> o = f; if (tgcap::damagedCapture(o.data(), (uint16_t)o.size())) oldRefused++; }
      static uint16_t buf[tgcap::MAX_TIMINGS];
      memcpy(buf, f.data(), f.size() * 2);
      const uint16_t n = tgcap::tidyCapture(buf, (uint16_t)f.size(), (uint16_t)clean.size());
      total++;
      const bool refused = n != clean.size() || tgcap::damagedCapture(buf, n);
      if (getenv("TG_DEBUG")) { static int acc[3][3], tot[3][3]; int si = stretchMax / 100 - 1; tot[si][faults]++; if (!refused) acc[si][faults]++;
        if (trial == 399) printf("   stretch %d faults %d: accepted %d of %d\n", stretchMax, faults, acc[si][faults], tot[si][faults]);
        if (!refused && read(r, buf, n) != bits) { std::vector<int> got = read(r, buf, n); for (size_t b = 0; b < bits.size(); b++) if (got[b] != bits[b]) { printf("   wrong bit %zu: clean %d,%d,%d,%d heard-len %zu tidy %d,%d,%d,%d\n", b, clean[2+2*b], clean[3+2*b], clean[4+2*b], clean[5+2*b], f.size(), buf[2+2*b], buf[3+2*b], buf[4+2*b], buf[5+2*b]); break; } } }
      if (refused && !faults) cleanRefused++;
      if (refused) continue;      // refused: the family presses again
      accepted++;
      if (read(r, buf, n) != bits) wrong++;
    }
    printf("%-30s accepted %4d of %d (before this change: %4d), accepted but wrong: %d\n", r.name, accepted, total, total - oldRefused, wrong);
    // never a wrong signal, and a signal with only stretched pulses is always taken
    if (wrong || cleanRefused) failures++;
  }
  // no reference yet (the very first button): a clean signal is kept as it is in length
  {
    const Remote& r = remotes[0]; std::vector<int> bits(r.bits, 1); std::vector<uint16_t> f = frame(r, bits);
    static uint16_t buf[tgcap::MAX_TIMINGS]; memcpy(buf, f.data(), f.size() * 2);
    const uint16_t n = tgcap::tidyCapture(buf, (uint16_t)f.size(), 0);
    if (n != f.size() || tgcap::damagedCapture(buf, n) || read(r, buf, n) != bits) { printf("first button without a reference: FAILED\n"); failures++; }
  }
  // The shape of a real remote heard by the puck (header 3170/3192, pulse 470, gaps 422 and 1184, 196 timings),
  // with one pulse stretched so far that its short gap nearly vanished. Before, this press was refused.
  {
    const Remote r = {"real", 3170, 3192, 446, 446, 1208, 96};
    std::vector<int> bits(r.bits); for (int& b : bits) b = rnd(2); bits[40] = 0;
    std::vector<uint16_t> f = frame(r, bits);
    for (size_t i = 0; i + 1 < f.size(); i += 2) { f[i] += 24; f[i + 1] -= 24; }
    f.push_back(20000);
    f[2 + 2 * 40] += 300; f[3 + 2 * 40] -= 300;
    static uint16_t buf[tgcap::MAX_TIMINGS]; memcpy(buf, f.data(), f.size() * 2);
    const bool before = tgcap::damagedCapture(buf, (uint16_t)f.size());
    const uint16_t n = tgcap::tidyCapture(buf, (uint16_t)f.size(), (uint16_t)f.size());
    std::vector<int> got = read(r, buf, n); got.resize(bits.size());      // the last pulse and the pause after it carry no bit
    const bool ok = n == f.size() && !tgcap::damagedCapture(buf, n) && got == bits;
    printf("real remote shape, one badly stretched pulse: %s (refused before this change: %s)\n", ok ? "taken, bits right" : "FAILED", before ? "yes" : "no");
    if (!ok) failures++;
  }
  // The very first button (no other button stored yet) with one fault: tidyFirst repairs it or refuses it,
  // and never accepts a wrong signal. Clean first presses are always taken.
  for (const Remote& r : remotes) {
    int total = 0, accepted = 0, wrong = 0, plainAccepted = 0, plainWrong = 0, cleanRefused = 0;
    for (int faults : {0, 1}) for (int trial = 0; trial < 400; trial++) {
      std::vector<int> bits(r.bits); for (int& b : bits) b = rnd(2);
      std::vector<uint16_t> clean = frame(r, bits), f = clean;
      for (size_t i = 0; i + 1 < f.size(); i += 2) { int g = 30 + rnd(200); if (g > f[i + 1] - 200) g = f[i + 1] - 200; if (g < 0) g = 0; f[i] += g; f[i + 1] -= g; }
      if (faults) {
        size_t i = 4 + 2 * (size_t)rnd((int)f.size() / 2 - 6);
        if (rnd(2)) { uint16_t a = f[i] / 2 - 20; std::vector<uint16_t> ins = {a, 40, (uint16_t)(f[i] - a - 40)}; f.erase(f.begin() + i); f.insert(f.begin() + i, ins.begin(), ins.end()); }
        else { uint16_t joined = f[i] + f[i + 1] + f[i + 2]; f.erase(f.begin() + i, f.begin() + i + 3); f.insert(f.begin() + i, joined); }
      }
      static uint16_t buf[tgcap::MAX_TIMINGS + 2];
      memcpy(buf, f.data(), f.size() * 2);
      { uint16_t n0 = tgcap::tidyCapture(buf, (uint16_t)f.size(), 0); if (!tgcap::damagedCapture(buf, n0)) { plainAccepted++; if (n0 != clean.size() || read(r, buf, n0) != bits) plainWrong++; } }
      memcpy(buf, f.data(), f.size() * 2);
      const uint16_t n = tgcap::tidyFirst(buf, (uint16_t)f.size(), 0);
      total++;
      const bool refused = tgcap::damagedCapture(buf, n);
      if (refused && !faults) cleanRefused++;
      if (refused) continue;
      accepted++;
      if (n != clean.size() || read(r, buf, n) != bits) wrong++;
    }
    printf("first button, %-24s accepted %4d of %d accepted but wrong: %d (before: accepted %4d, wrong %d)\n", r.name, accepted, total, wrong, plainAccepted, plainWrong);
    if (wrong || cleanRefused) failures++;
  }
  printf(failures ? "FAILED\n" : "all capture tests passed\n");
  return failures;
}
