// Software updates without a cable. The rules in plain C++, tested on a laptop (firmware/test_update.cpp); the download itself is
// in ThandaPuck.ino (runUpdate).
//
// Only our laptop can make an update: it signs the version, the size and the fingerprint of the file with a private key that
// never leaves it. The puck has only the public half, below. A file that was changed on the way, is meant for another puck, or
// is not newer than what runs now is refused before it can start.
#pragma once
#include <ctype.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

namespace tg {

static const char UPDATE_PUBLIC_KEY[] =
  "-----BEGIN PUBLIC KEY-----\n"
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE3KLPDS/xuQAcPqrFWwYGiKDm2+TT\n"
  "tkZsMDTvF1ML2G+nchq0+d7LzHXa44VaKjyuSNbe8ZhlPOJFEUZ3CZL7Og==\n"
  "-----END PUBLIC KEY-----\n";

/** "1.8.0" as one number that can be compared, 0 when it is not a version. */
inline uint32_t versionNumber(const char* v) {
  uint32_t n[3] = {0, 0, 0}; int k = 0; bool digit = false;
  for (const char* c = v; *c; c++) {
    if (isdigit((unsigned char)*c)) { n[k] = n[k] * 10 + (*c - '0'); digit = true; if (n[k] > 999) return 0; }
    else if (*c == '.' && digit && k < 2) { k++; digit = false; }
    else return 0;
  }
  return k == 2 && digit ? n[0] * 1000000 + n[1] * 1000 + n[2] : 0;
}
inline bool newer(const char* offered, const char* running) { const uint32_t a = versionNumber(offered), b = versionNumber(running); return a && b && a > b; }

/** What is signed. Length of the text buffer: at least 180. */
inline void updateText(char* out, size_t n, const char* device, const char* v, uint32_t size, const char* sha) {
  snprintf(out, n, "thandapuck|%.40s|%.16s|%lu|%.64s", device, v, (unsigned long)size, sha);
}
inline bool shaOk(const char* s) { int i = 0; for (; s[i]; i++) if (!((s[i] >= '0' && s[i] <= '9') || (s[i] >= 'a' && s[i] <= 'f'))) return false; return i == 64; }

/** Why an update can not start now, or nullptr. */
inline const char* notNow(bool setup, bool teaching, bool test, uint32_t secondsToTimer) {
  if (setup) return "setup is open";
  if (teaching) return "the remote is being taught";
  if (test) return "a test is running";
  if (secondsToTimer < 600) return "a timer is due soon";
  return nullptr;
}

/** A new version runs on trial. It stays only when it has reached the family again; if not within this time, the old one comes back. */
struct Trial {
  static const uint32_t LONGEST = 600000UL, SHORTEST = 15000UL;
  enum What { WAIT, KEEP, BACK };
  static What decide(bool onTrial, bool reached, uint32_t ms) { return !onTrial ? WAIT : reached && ms > SHORTEST ? KEEP : ms > LONGEST ? BACK : WAIT; }
};

}  // namespace tg
