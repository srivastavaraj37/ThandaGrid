// The family's answer to a DISCOM help request. The AC helps only after they tap "Help": no answer, or "Not tonight",
// changes nothing. A yes counts for that one request only (each request has its own start time).
#pragma once
#include <stdint.h>

namespace tg {

struct HelpAnswer {
  uint32_t yesTo = 0;                             // start time of the request they said yes to, 0 = none
  static const uint32_t EARLY_MS = 180000UL;      // a yes that came before the request itself is kept this long

  // Both return true when yesTo changed and must be saved.
  bool reply(bool yes, bool active, uint32_t start, uint32_t nowMs) {
    early = yes && !(active && start);
    earlyAt = nowMs;
    return set(yes && active ? start : 0);
  }
  bool request(bool active, uint32_t start, uint32_t nowMs) {
    if (!active || !start || !early) return false;
    early = false;
    return nowMs - earlyAt < EARLY_MS && set(start);
  }
  bool helps(bool active, uint32_t start) const { return active && start && start == yesTo; }

 private:
  bool early = false;
  uint32_t earlyAt = 0;
  bool set(uint32_t v) { const bool changed = v != yesTo; yesTo = v; return changed; }
};

}  // namespace tg
