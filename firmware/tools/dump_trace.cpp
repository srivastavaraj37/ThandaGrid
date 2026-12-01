// Writes a golden trace from tg_logic.h so the TypeScript port can be checked step by step.
// build: g++ -std=c++17 dump_trace.cpp -o dump_trace && ./dump_trace > ../../web/lib/__fixtures__/cpp_trace.json
#include "../ThandaPuck/tg_logic.h"
#include <cstdio>
using namespace tg;

int main() {
  std::printf("{\"slots\":[");
  for (uint32_t id = 1; id <= 500; id++) { Controller k(id); std::printf("%s%d", id > 1 ? "," : "", k.spreadSlot()); }
  std::printf("],\"traces\":[");
  // three homes, one evening 5 PM to 2 AM, with heat, humidity, a DISCOM event (homes 1, 2), a remote press and AC off
  const uint32_t ids[3] = {1, 17, 4242};
  for (int h = 0; h < 3; h++) {
    Controller k(ids[h]);
    std::printf("%s{\"id\":%u,\"steps\":[", h ? "," : "", ids[h]);
    for (int i = 0; i < 540; i++) {
      int m = (17 * 60 + i) % 1440;
      float c = 26.0f + 3.5f * ((i * 7 + h * 13) % 23) / 22.0f;     // 26.0 to 29.5 C, jumpy
      if (i > 200 && i < 230) c = 29.3f;                              // long hot spell -> comfort guard
      int rh = (i / 60 + h) % 3 == 0 ? 75 : 55;                       // humid some hours
      bool ev = h != 2 && i >= 70 && i < 480;                         // DISCOM event 6:10 PM to 1 AM (not home 3)
      bool on = !(i >= 400 && i < 420);                               // family switches off for 20 min
      int user = (h == 1 && i == 300) ? 22 : -1;                      // remote press at 10 PM in home 2
      Outputs o = k.step(Inputs{c, (uint8_t)rh, on, (int8_t)user, ev, (uint16_t)m});
      std::printf("%s[%.4f,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d]", i ? "," : "", c, rh, on, user, ev, m,
                  o.acOn, o.setC, o.fanSpeed, o.sendIr, (int)o.mode);
    }
    std::printf("]}");
  }
  std::printf("]}\n");
  return 0;
}
