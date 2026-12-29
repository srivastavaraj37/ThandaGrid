// g++ -std=c++17 -Wall -Wextra firmware/test_line.cpp -o test_line && ./test_line
#include "ThandaPuck/tg_line.h"
#include <cstdio>
#include <string>
#include <vector>

static int fails = 0;
#define CHECK(x) do { if (!(x)) { fails++; printf("FAIL line %d: %s\n", __LINE__, #x); } } while (0)

static std::string frame(uint8_t op, const std::string& s, bool fin = true) {
  std::string f(1, (char)((fin ? 0x80 : 0) | op));
  if (s.size() < 126) f += (char)s.size();
  else if (s.size() < 65536) { f += (char)126; f += (char)(s.size() >> 8); f += (char)s.size(); }
  else { f += (char)127; for (int i = 7; i >= 0; i--) f += (char)((uint64_t)s.size() >> (8 * i)); }
  return f + s;
}
template <size_t N> static std::vector<std::string> run(tg::WsReader<N>& r, const std::string& bytes) {
  std::vector<std::string> out;
  for (char c : bytes) if (r.feed((uint8_t)c)) out.push_back(std::to_string(r.op) + ":" + (r.op == tg::WS_TEXT ? std::string(r.body, r.len) : std::string((const char*)r.controlBytes(), r.controlLen())));
  return out;
}

int main() {
  { tg::WsReader<200> r; auto m = run(r, frame(1, "hello") + frame(1, std::string(150, 'x')) + frame(1, ""));
    CHECK(m.size() == 3 && m[0] == "1:hello" && m[1] == "1:" + std::string(150, 'x') && m[2] == "1:" && !r.bad); }
  { tg::WsReader<200> r; auto m = run(r, frame(1, "too " + std::string(400, 'y')) + frame(1, std::string(70000, 'z')) + frame(1, "next"));
    CHECK(m.size() == 1 && m[0] == "1:next" && !r.bad); }                       // skipped, never cut
  { tg::WsReader<200> r; auto m = run(r, frame(1, "one ", false) + frame(9, "p") + frame(0, "message"));
    CHECK(m.size() == 2 && m[0] == "9:p" && m[1] == "1:one message"); }          // a ping between two parts
  { tg::WsReader<200> r; auto m = run(r, frame(9, "") + frame(8, "\x03\xe8")); CHECK(m.size() == 2 && m[1].substr(0, 2) == "8:"); }
  { tg::WsReader<200> r; run(r, "HTTP/1.1 400 Bad"); CHECK(r.bad); r.reset(); auto m = run(r, frame(1, "ok")); CHECK(m.size() == 1); }
  { tg::WsReader<200> r; run(r, std::string("\x81\x85", 2)); CHECK(r.bad); }     // masked by the server: not allowed
  { tg::WsReader<200> r; run(r, frame(0, "x")); CHECK(r.bad); }                  // a later part without a first one
  const uint8_t mask[4] = {1, 2, 3, 4};
  uint8_t h[8];
  CHECK(tg::wsHead(h, tg::WS_TEXT, 5, mask) == 6 && h[0] == 0x81 && h[1] == 0x85 && h[2] == 1 && h[5] == 4);
  CHECK(tg::wsHead(h, tg::WS_TEXT, 300, mask) == 8 && h[1] == 0xFE && h[2] == 1 && h[3] == 44 && h[7] == 4);
  CHECK(tg::httpDate("Thu, 29 Feb 2024 23:59:59 GMT") == 1709251199UL);
  CHECK(tg::httpDate("Fri, 01 Mar 2024 00:00:00 GMT") == 1709251200UL);
  CHECK(tg::httpDate("Tue, 29 Dec 2026 10:30:00 GMT") == 1798540200UL);
  CHECK(tg::httpDate("Fri, 01 Jan 2027 00:00:00 GMT") == 1798761600UL);
  CHECK(tg::httpDate("Sun, 31 Dec 2028 12:00:01 GMT") == 1861876801UL);
  CHECK(tg::httpDate("Mon, 01 Mar 2100 00:00:00 GMT") == 4107542400UL);
  CHECK(tg::httpDate("") == 0 && tg::httpDate(nullptr) == 0 && tg::httpDate("yesterday") == 0 && tg::httpDate("Tue, 29 Xyz 2026 10:30:00 GMT") == 0);
  printf(fails ? "%d checks failed\n" : "live line framing: all checks passed\n", fails);
  return fails != 0;
}
