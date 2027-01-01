// The family's timers: switch the AC on or off at a time, each one once. Up to 8, so "on from 5 to 7" is two of them.
// Kept in flash as one block (64 bytes), so a power cut does not lose them.
#pragma once
#include <stdint.h>
#include <string.h>

namespace tg {

struct Timers {
  static const int MAX = 8;
  static const uint32_t AHEAD_S = 2UL * 24 * 3600;     // at most two days ahead
  static const uint32_t LATE_S = 30UL * 60;            // the puck was off at that time for longer than this: not done any more
  struct One { uint32_t at; uint32_t on; } t[MAX];     // in the order of time, at 0 = empty

  Timers() { clear(); }
  void clear() { memset(t, 0, sizeof(t)); }
  int count() const { int n = 0; while (n < MAX && t[n].at) n++; return n; }

  // All of them or none: half of "on from 5 to 7" would leave the AC running
  bool add(const One* more, int n, uint32_t now) {
    if (n < 1 || n > MAX || !now) return false;
    Timers next = *this;
    for (int i = 0; i < n; i++) {
      if (more[i].at <= now || more[i].at > now + AHEAD_S) return false;
      if (!next.put(more[i].at, more[i].on ? 1 : 0)) return false;
    }
    *this = next;
    return true;
  }
  bool cancel(uint32_t at) {
    for (int i = 0; i < MAX; i++) if (at && t[i].at == at) { drop(i); return true; }
    return false;
  }
  // The next one whose time has come, taken off the list. late = the puck was off at that time.
  bool due(uint32_t now, bool& on, bool& late) {
    if (!t[0].at || !now || now < t[0].at) return false;
    on = t[0].on == 1;
    late = now - t[0].at > LATE_S;
    drop(0);
    return true;
  }
  // after reading from flash: anything that does not look right ends the list there
  void check() {
    for (int i = 0; i < MAX; i++)
      if (!t[i].at || t[i].on > 1 || (i && t[i].at <= t[i - 1].at)) { memset(&t[i], 0, sizeof(One) * (MAX - i)); return; }
  }

 private:
  void drop(int i) {
    for (; i < MAX - 1; i++) t[i] = t[i + 1];
    t[MAX - 1] = {0, 0};
  }
  bool put(uint32_t at, uint32_t on) {
    int i = 0;
    while (i < MAX && t[i].at && t[i].at < at) i++;
    if (i < MAX && t[i].at == at) { t[i].on = on; return true; }     // the same time again: the newer choice
    if (i >= MAX || t[MAX - 1].at) return false;                     // full
    for (int k = MAX - 1; k > i; k--) t[k] = t[k - 1];
    t[i] = {at, on};
    return true;
  }
};

}  // namespace tg
