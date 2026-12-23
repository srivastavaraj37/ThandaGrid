// Laptop test for the personal comfort learning:  g++ -std=c++17 firmware/test_learn.cpp && ./a.out
#include <cmath>
#include <cstdio>
#include "ThandaPuck/tg_learn.h"
#include "ThandaPuck/tg_logic.h"
using namespace tg;

static int failures = 0, passed = 0;
#define CHECK(c, what) do { if (c) { passed++; } else { failures++; printf("FAILED: %s\n", what); } } while (0)

int main() {
  // no examples: no preference at all
  { ComfortLearner L; CHECK(L.offset(27, 60, 20 * 60) == 0, "no examples: plan as it is"); }

  // one cooler choice moves the model a little, repeating it moves it further, never beyond what was asked
  {
    ComfortLearner L;
    L.learn(28, 60, 21 * 60, -2);
    const float one = L.predict(28, 60, 21 * 60);
    L.learn(28, 60, 21 * 60, -2);
    L.learn(28, 60, 21 * 60, -2);
    const float three = L.predict(28, 60, 21 * 60);
    printf("   wants 2 C cooler: after 1 choice %.2f, after 3 choices %.2f\n", one, three);
    CHECK(one < 0 && one > -2, "one choice: moves toward cooler, not all the way");
    CHECK(one <= -1.5f, "one choice: learns fast, most of the way at once");
    CHECK(three < one && three >= -2.05f, "three choices: further, never past the choice");
    CHECK(L.offset(28, 60, 21 * 60) <= -1, "three choices: at least 1 C cooler");
  }

  // a family that likes it cooler only when it is humid: the model tells humid from dry
  {
    ComfortLearner L;
    for (int i = 0; i < 12; i++) { L.learn(28, 80, 21 * 60, -2); L.learn(28, 45, 21 * 60, 0); }
    const int humid = L.offset(28, 80, 21 * 60), dry = L.offset(28, 45, 21 * 60);
    printf("   humid-only family: humid %d C, dry %d C\n", humid, dry);
    CHECK(humid <= -1 && dry == 0, "learns: cooler when humid, plan when dry");
  }

  // a family that likes it warmer in the day and cooler in the evening
  {
    ComfortLearner L;
    for (int i = 0; i < 12; i++) { L.learn(26, 60, 13 * 60, +1); L.learn(26, 60, 21 * 60, -1); }
    printf("   day %d C, evening %d C\n", L.offset(26, 60, 13 * 60), L.offset(26, 60, 21 * 60));
    CHECK(L.offset(26, 60, 13 * 60) == 1 && L.offset(26, 60, 21 * 60) == -1, "learns day and evening apart");
  }

  // taste changes: new examples win over old ones
  {
    ComfortLearner L;
    for (int i = 0; i < 15; i++) L.learn(27, 60, 21 * 60, -2);
    for (int i = 0; i < 25; i++) L.learn(27, 60, 21 * 60, 0);
    printf("   after changing their mind: %.2f C\n", L.predict(27, 60, 21 * 60));
    CHECK(L.offset(27, 60, 21 * 60) == 0, "follows a family that changed its mind");
  }

  // the rules decide how much of the preference each mode may use
  {
    auto run = [](int8_t pref, uint16_t minute, float room, bool event) {
      Controller k(1);
      Outputs o{};
      for (int m = 0; m < 30; m++) o = k.step(Inputs{room, 50, true, -1, event, (uint16_t)(minute + m), pref});
      return o;
    };
    CHECK(run(-4, 13 * 60, 26, false).setC == 23, "normal hours: 4 C cooler allowed (27 -> 23)");
    CHECK(run(+3, 13 * 60, 26, false).setC == 30, "normal hours: 3 C warmer allowed (27 -> 30)");
    CHECK(run(-6, 13 * 60, 26, false).setC == 23, "normal hours: never more than 4 C cooler");
    CHECK(run(+6, 13 * 60, 26, false).setC == 30, "normal hours: never more than 3 C warmer, never above 30 C");
    CHECK(run(-2, 20 * 60, 26, false).setC == 27, "peak: at most 1 C cooler (28 -> 27)");
    CHECK(run(+3, 20 * 60, 26, false).setC == 30, "peak: at most 2 C warmer (28 -> 30)");
    CHECK(run(-2, 20 * 60, 26, true).setC == 27, "DISCOM event: at most 1 C cooler");
    CHECK(run(+3, 20 * 60, 26, true).setC == 30, "DISCOM event: at most 2 C warmer");
    CHECK(run(+2, 17 * 60 + 40, 28, false).setC == 25, "pre cool: never warmer than 25 C");
    CHECK(run(0, 20 * 60, 26, false).setC == 28, "no preference: the plan as before");
  }

  printf("%d of %d learning tests passed\n", passed, passed + failures);
  return failures;
}
