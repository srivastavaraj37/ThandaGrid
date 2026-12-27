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

  // the rules and the learning together: a new family at 24 C that likes it cooler
  {
    ComfortLearner L; Controller k(1);
    auto minute = [&](int m, int user = -1) {
      const uint16_t t = (uint16_t)(m % 1440);
      const Outputs o = k.step(Inputs{24.5f, 50, true, (int8_t)user, false, t, L.offset(24.5f, 50, t), 0, false});
      if (k.lessonC() >= 0) L.learn(24.5f, 50, t, (float)k.lessonC() - k.baseSet());
      return o;
    };
    CHECK(minute(14 * 60).setC == 24, "day 1: starts at 24 C");
    minute(14 * 60 + 1, 21);
    Outputs o{};
    for (int m = 2; m < 130; m++) o = minute(14 * 60 + m);
    CHECK(o.mode != USER_HOLD && o.setC == 21, "after one choice of 21 C the puck itself holds 21 C");
    for (int m = 0; m < 20; m++) o = minute(20 * 60 + m);
    CHECK(o.setC == 23, "and the evening peak is 2 C above their own 21 C");
  }
  { // a family that keeps asking for 16 C in a cool room is taken down step by step, never below 18 C
    ComfortLearner L; int last = 24;
    for (int n = 0; n < 12; n++) {
      Controller k(1);
      k.step(Inputs{17.0f, 50, true, 16, false, 60, L.offset(17.0f, 50, 60), 0, false});
      if (k.lessonC() >= 0) L.learn(17.0f, 50, 60, (float)k.lessonC() - k.baseSet());
      const int is = 24 + L.offset(17.0f, 50, 60);
      if (n == 0) CHECK(is == 22, "16 C once in a cool room: 22 C from now on");
      CHECK(is <= last && is >= 18, "16 C again and again: cooler, never below 18 C");
      last = is;
    }
    printf("   asks for 16 C in a cool room 12 times: the puck holds %d C\n", last);
  }

  {
    // cloud profile: nothing changes without one; alone it is used; a fresh tap still counts
    ComfortLearner L; CloudProfile P; P.clear();
    CHECK(blendOffset(L, P, 27, 60, 20 * 60) == 0, "no learning, no profile: plan as it is");
    P.at = 1800000000; P.n = 20; P.w[0] = -1.0f; P.band[1] = 2.0f;   // 1 C cooler, but 2 C warmer 3-6 AM
    CHECK(blendOffset(L, P, 27, 60, 20 * 60) == -1, "profile alone: its evening wish is used");
    CHECK(blendOffset(L, P, 27, 60, 4 * 60) == 1, "profile alone: warmer while sleeping, 3-6 AM");
    L.learn(27, 60, 20 * 60, -3);
    const float b = blendPref(L, P, 27, 60, 20 * 60);
    printf("   profile -1 C (20 choices), one fresh tap -3 C: %.2f C\n", b);
    CHECK(b < -1.0f && b > -3.0f, "a fresh tap and the profile are weighed together");
    ComfortLearner L2; L2.learn(27, 60, 20 * 60, -2);
    CloudProfile none; none.clear();
    CHECK(blendOffset(L2, none, 27, 60, 20 * 60) == L2.offset(27, 60, 20 * 60), "no profile: exactly the puck's own learning");
    P.w[0] = 4.0f; P.band[6] = 4.0f;
    CHECK(P.predict(27, 60, 20 * 60) <= 6.0f, "profile never past 6 C warmer");
  }

  printf("%d of %d learning tests passed\n", passed, passed + failures);
  return failures;
}
