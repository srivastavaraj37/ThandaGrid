// Unit tests for tg_update.h   build: g++ -std=gnu++17 firmware/test_update.cpp -o t && ./t
#include <cstdio>
#include "ThandaPuck/tg_update.h"
using namespace tg;
int total = 0, fails = 0;
#define CHECK(c, what) do { total++; if (!(c)) { fails++; std::printf("  FAIL %s\n", what); } else std::printf("  ok   %s\n", what); } while (0)
int main() {
  CHECK(newer("1.8.1", "1.8.0") && newer("1.10.0", "1.9.9") && newer("2.0.0", "1.99.99"), "a newer version is newer");
  CHECK(!newer("1.8.0", "1.8.0") && !newer("1.7.9", "1.8.0"), "the same or an older one is refused");
  CHECK(!newer("", "1.8.0") && !newer("1.8", "1.7.0") && !newer("1.8.1x", "1.8.0") && !newer("9.9.99999", "1.8.0") && !newer("1..1", "1.0.0"), "nonsense is refused");
  char t[180]; updateText(t, sizeof t, "tgpuck-01", "1.8.1", 1653501, "ab"); CHECK(!strcmp(t, "thandapuck|tgpuck-01|1.8.1|1653501|ab"), "the signed text names the puck");
  char sha[66]; memset(sha, 'a', 64); sha[64] = 0; CHECK(shaOk(sha), "a fingerprint"); sha[3] = 'G'; CHECK(!shaOk(sha) && !shaOk("aa"), "not a fingerprint");
  CHECK(notNow(true, false, false, ~0u) && notNow(false, true, false, ~0u) && notNow(false, false, true, ~0u) && notNow(false, false, false, 300), "not in setup, teaching, a test, or just before a timer");
  CHECK(!notNow(false, false, false, ~0u) && !notNow(false, false, false, 3600), "any other time");
  CHECK(Trial::decide(true, true, 20000) == Trial::KEEP && Trial::decide(true, false, 20000) == Trial::WAIT && Trial::decide(true, false, 700000) == Trial::BACK && Trial::decide(false, false, 700000) == Trial::WAIT, "kept when it reaches the family, back after 10 minutes");
  std::printf("%d of %d tests passed\n", total - fails, total); return fails != 0;
}
