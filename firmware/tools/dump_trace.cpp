// Writes a golden trace from tg_logic.h so the TypeScript port can be checked step by step.
// build: g++ -std=c++17 dump_trace.cpp -o dump_trace && ./dump_trace > ../../web/lib/__fixtures__/cpp_trace.json
#include "../ThandaPuck/tg_logic.h"
#include <cstdio>
using namespace tg;

int main() {
  std::printf("{\"slots\":[");
  for (uint32_t id = 1; id <= 500; id++) { Controller k(id); std::printf("%s%d", id > 1 ? "," : "", k.spreadSlot()); }
  std::printf("],\"traces\":[");
  // four homes, one evening and night 5 PM to 8 AM: heat, humidity, a DISCOM event (homes 1, 2), learned preferences,
  // taps, remote presses, 16 C pressed in a hot and in a cool room, "+" after it, and the AC switched off
  const uint32_t ids[4] = {1, 17, 4242, 99};
  const int prefs[4] = {0, -2, 3, -1};
  for (int h = 0; h < 4; h++) {
    Controller k(ids[h]);
    std::printf("%s{\"id\":%u,\"steps\":[", h ? "," : "", ids[h]);
    for (int i = 0; i < 900; i++) {
      int m = (17 * 60 + i) % 1440;
      float c = 23.0f + 3.5f * ((i * 7 + h * 13) % 23) / 22.0f;     // 23.0 to 26.5 C, jumpy
      if (i > 200 && i < 230) c = 29.3f;                              // long hot spell -> comfort guard
      if (i >= 500 && i < 530) c = 31.0f - 0.3f * (i - 500);          // fast cooling after 16 C
      if (i >= 530 && i < 560) c = 23.5f;
      if (i > 640 && i < 700) c = 21.0f;                              // cold bed -> 1 C warmer
      int rh = (i / 60 + h) % 3 == 0 ? 82 : (i / 60 + h) % 3 == 1 ? 77 : 55;
      bool ev = h < 2 && i >= 70 && i < 480;                          // DISCOM event 6:10 PM to 1 AM
      bool on = !(i >= 400 && i < 420);                               // family switches off for 20 min
      int user = -1; bool remote = false;
      if (h == 1 && i == 300) user = 22;                              // app at 10 PM
      if (h != 2 && i == 500) { user = 16; remote = h == 0; }         // cool me fast
      if (h == 0 && i == 540) { user = 17; remote = true; }           // "+" on the remote: warmer
      if (h == 3 && i == 540) user = 16;                              // again in the cool room: really colder
      int nudge = h == 2 && i >= 100 && i < 180 ? -1 : 0;
      Outputs o = k.step(Inputs{c, (uint8_t)rh, on, (int8_t)user, ev, (uint16_t)m, (int8_t)prefs[h], (int8_t)nudge, remote}, i % 97 == 50);
      std::printf("%s[%.4f,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d]", i ? "," : "", c, rh, on, user, ev, m, prefs[h], nudge, remote,
                  o.acOn, o.setC, o.fanSpeed, o.sendIr, (int)o.mode, k.lessonC(), k.planSet() + 100 * k.nudgeOver());
    }
    std::printf("]}");
  }
  std::printf("]}\n");
  return 0;
}
