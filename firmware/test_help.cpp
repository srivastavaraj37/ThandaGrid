// g++ -std=c++17 -Wall -Wextra firmware/test_help.cpp -o test_help && ./test_help
#include "ThandaPuck/tg_help.h"
#include <cstdio>

static int fails = 0;
#define CHECK(x) do { if (!(x)) { fails++; printf("FAIL line %d: %s\n", __LINE__, #x); } } while (0)

int main() {
  tg::HelpAnswer a;
  CHECK(!a.helps(true, 100));                                      // no answer: nothing changes
  CHECK(!a.request(true, 100, 0) && !a.helps(true, 100));
  CHECK(a.reply(true, true, 100, 1000) && a.helps(true, 100));     // yes
  CHECK(!a.reply(true, true, 100, 1500) && a.helps(true, 100));    // the same yes sent again
  CHECK(!a.request(true, 100, 2000) && a.helps(true, 100));        // the same request heard again
  CHECK(!a.helps(false, 160));                                     // ended by the DISCOM
  CHECK(!a.request(true, 500, 3000) && !a.helps(true, 500));       // a new request needs a new yes
  CHECK(a.reply(false, true, 500, 4000) && !a.helps(true, 500));   // no
  CHECK(!a.helps(true, 100));
  CHECK(a.reply(true, true, 500, 5000) && a.helps(true, 500));     // changed their mind
  CHECK(a.reply(false, true, 500, 6000) && !a.helps(true, 500));   // and back
  { tg::HelpAnswer b; b.reply(true, false, 0, 1000); CHECK(!b.helps(false, 0) && b.request(true, 700, 60000) && b.helps(true, 700)); }   // yes came first
  { tg::HelpAnswer b; b.reply(true, false, 0, 1000); CHECK(!b.request(true, 700, 200000) && !b.helps(true, 700)); }                      // too long ago
  { tg::HelpAnswer b; b.reply(true, false, 0, 1000); b.reply(false, false, 0, 2000); CHECK(!b.request(true, 700, 3000)); }               // took it back
  { tg::HelpAnswer b; b.reply(true, false, 0, 0xFFFFFF00u); CHECK(b.request(true, 700, 500)); }                                          // the clock of the puck starts over
  { tg::HelpAnswer b; b.yesTo = 900; CHECK(b.helps(true, 900) && !b.helps(true, 901)); }                                                 // after a power cut
  printf(fails ? "%d FAILED\n" : "all ok\n", fails);
  return fails != 0;
}
