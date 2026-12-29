// Which of the family's saved Wi-Fi networks to use: the home Wi-Fi and the hotspots of the family's phones. No Arduino
// code, so it is tested on a computer (firmware/test_wifi.cpp). It never waits: the main loop asks once per turn.
#pragma once
#include <stdint.h>

namespace tg {

struct WifiKeeper {
  static constexpr int MAX = 6;                    // networks kept
  static constexpr int NOTHING = -1, SEARCH = -2;
  static constexpr int8_t UNSEEN = -128;           // the search did not find this one
  static constexpr uint32_t TRY_MS = 12000;        // a network that is there but does not let the puck in
  static constexpr uint32_t MISSING_MS = 300;      // the driver just looked and the network is not there: look for another now
  static constexpr uint32_t REFUSED_MS = 5000;     // it answers, but says no
  static constexpr uint32_t HOME_MS = 120000;      // on a phone's hotspot: is the home Wi-Fi back?
  static constexpr uint32_t NO_NET_MS = 45000;     // on a Wi-Fi without internet: is there a better one?
  static constexpr int8_t HOME_DBM = -75;          // the home Wi-Fi must be this strong to go back to it

  uint8_t use = 0;                                 // the network in use or being tried
  uint32_t since = 0;                              // when the puck began trying it
  uint8_t home = 0;                                // bit n: network n is a home Wi-Fi, not a phone's hotspot
  bool wasUp = false, searching = false;
  int8_t want = NOTHING;                           // the family picked this one in the app: go there if it is around
  bool stay = false;                               // they picked the one in use: not left for the home Wi-Fi
  bool refused = false;                            // the network being tried has just said no

  /**
   * up: connected now. missing: the network was not found. count: saved networks. online: the internet answers.
   * idle: nobody is using the app or the remote. Returns NOTHING, or SEARCH: look at what is around, then call found().
   * A working connection is only ever left for the home Wi-Fi, or when it has no internet, and only while idle.
   */
  int tick(bool up, bool missing, int count, bool online, bool idle, uint32_t now) {
    if (searching) return NOTHING;
    if (up) {
      if (!wasUp) { wasUp = true; failed_ = 0; looked_ = onlineAt_ = now; }
      if (online) onlineAt_ = now;
      if (want >= 0) return want < count && want != use ? search(CHOSEN, now) : (want = NOTHING);
      if (count < 2 || !idle) return NOTHING;
      if (now - onlineAt_ >= NO_NET_MS && now - looked_ >= NO_NET_MS) return search(NO_NET, now);
      if (home && !stay && !(home >> use & 1) && now - looked_ >= HOME_MS) return search(HOME, now);
      return NOTHING;
    }
    if (wasUp) { wasUp = false; since = now; first_ = true; return NOTHING; }   // just lost: the same network gets the first chance
    if (count < 2) return NOTHING;                 // one network: the Wi-Fi driver keeps trying it
    const uint32_t tried = now - since;
    if (tried < (refused ? REFUSED_MS : TRY_MS) && !(missing && tried >= MISSING_MS)) return NOTHING;
    if (!(missing && first_)) failed_ |= 1 << use;   // a router that is just restarting may be back when the puck looks
    first_ = false; stay = false; want = NOTHING;
    return search(LOST, now);
  }

  /** What the search saw, dBm for each saved network or UNSEEN. Returns the one to join now, or NOTHING to stay. */
  int found(const int8_t* dbm, int count, uint32_t now) {
    if (!searching) return NOTHING;
    searching = false;
    if (why_ == CHOSEN) {                          // never leave a working network for one that is not there
      const int go = want; want = NOTHING;
      if (go < 0 || go >= count || dbm[go] == UNSEEN) return NOTHING;
      use = (uint8_t)go; since = now; wasUp = false; first_ = true; failed_ = 0; stay = true;
      return go;
    }
    int best = pick(dbm, count, why_ == LOST ? failed_ : (uint8_t)(1 << use), why_ == HOME);
    if (why_ != LOST && best < 0) return NOTHING;
    if (best < 0) { failed_ = 0; best = pick(dbm, count, 0, false); }     // all tried: start again
    if (best < 0) best = (use + 1) % count;        // none seen, or a hidden name: take turns
    use = (uint8_t)best; since = now; wasUp = false;
    return best;
  }

  /** The list changed, or a phone is setting the puck up: forget what was going on. */
  void restart(uint32_t now) { searching = false; failed_ = 0; since = now; want = NOTHING; }

 private:
  enum Why : uint8_t { LOST, HOME, NO_NET, CHOSEN };
  uint32_t looked_ = 0, onlineAt_ = 0;
  uint8_t failed_ = 0;
  bool first_ = true;                              // the first search since the connection was lost
  Why why_ = LOST;

  int search(Why why, uint32_t now) { why_ = why; looked_ = now; searching = true; return SEARCH; }
  int pick(const int8_t* dbm, int count, uint8_t skip, bool homeOnly) const {
    int best = -1, top = -1000;
    for (int i = 0; i < count && i < MAX; i++) {
      const bool isHome = home >> i & 1;
      if ((skip >> i & 1) || dbm[i] == UNSEEN || (homeOnly && (!isHome || dbm[i] < HOME_DBM))) continue;
      const int score = dbm[i] + (isHome ? 200 : 0);   // home first, then the strongest
      if (score > top) { top = score; best = i; }
    }
    return best;
  }
};

}  // namespace tg
