// Tests for the fan speeds of a taught remote: g++ -std=c++11 -o test_fanmix test_fanmix.cpp && ./test_fanmix
#include <cstdio>
#include <cstdlib>
#include <functional>
#include <vector>
#define bit(b) (1UL << (b))   // Arduino has this macro: the header must live with it
#include "ThandaPuck/tg_fanmix.h"
typedef std::vector<uint8_t> Bytes;
typedef std::vector<uint16_t> Raw;
static int n = 0, failed = 0;
static void check(bool ok, const char* what) { n++; if (!ok) failed++; printf("%s  %s\n", ok ? "ok  " : "FAIL", what); }

// bytes to timings, bits lowest first, with the uneven gaps a real receiver gives
static Raw raw(const std::vector<Bytes>& parts) {
  Raw r;
  for (size_t p = 0; p < parts.size(); p++) {
    r.push_back(3380); r.push_back(3340);
    for (uint8_t b : parts[p]) for (int i = 0; i < 8; i++) { r.push_back(416); r.push_back((b >> i & 1 ? 1244 : 414) + rand() % 90 - 45); }
    r.push_back(416); if (p + 1 < parts.size()) r.push_back(8000);
  }
  return r;
}
static std::vector<Bytes> bytesOf(const Raw& r) {
  tgmix::Bits b; std::vector<Bytes> out;
  if (!tgmix::read(r.data(), r.size(), b)) return out;
  for (int p = 0; p < b.parts; p++) { Bytes x; for (int i = b.start[p]; i + 8 <= b.end(p); i += 8) { uint8_t v = 0; for (int k = 0; k < 8; k++) v |= b.get(i + k) << k; x.push_back(v); } out.push_back(x); }
  return out;
}
typedef std::function<std::vector<Bytes>(int temp, int fan, int press)> Remote;   // press: a clock or a key code may move with it
static tgmix::FanMix mix;
static tgmix::FanMix::Why teach(const Remote& remote, int fanWhileTemps, int tempWhileFans) {
  mix.clear(); int press = 0;
  for (int t = 16; t <= 30; t++) { Raw r = raw(remote(t, fanWhileTemps, press++)); mix.addTemp(r.data(), r.size()); }
  for (int f = 0; f < 4; f++) { Raw r = raw(remote(tempWhileFans, f, press++)); mix.addSpeed(f, r.data(), r.size()); }
  return mix.learn();
}
// every temperature with every speed must come out exactly as the remote itself would send it
static bool allRight(const Remote& remote, int fanWhileTemps) {
  for (int t = 16; t <= 30; t++) for (int f = 0; f < 4; f++) {
    Raw r = raw(remote(t, fanWhileTemps, t - 16));
    if (!mix.apply(r.data(), r.size(), f) || bytesOf(r) != remote(t, f, t - 16)) return false;
  }
  return true;
}
static uint8_t rev(uint8_t x, int w) { uint8_t r = 0; for (int i = 0; i < w; i++) if (x >> i & 1) r |= 1 << (w - 1 - i); return r; }

int main() {
  // The remote in the team's own room: a real press, heard by the puck. Fan and mode in byte 5, temperature in byte 6,
  // a clock in bytes 9 and 10, a sum of half bytes at the end.
  static const uint16_t real[] = {3374,3340,416,1244,416,416,416,1184,416,1244,416,414,416,382,416,1274,416,420,416,1238,416,420,416,1236,416,412,416,1246,416,1244,416,1242,416,388,416,438,416,1244,416,412,416,414,416,1242,416,1242,416,414,416,1242,416,1244,416,414,416,414,416,1242,416,416,416,356,416,414,416,1242,416,1242,416,1242,416,1244,416,1242,416,340,416,486,416,414,416,412,416,418,416,438,416,338,416,1286,416,414,416,414,416,436,416,1220,416,1246,416,442,416,1214,416,412,416,414,416,1244,416,446,416,410,416,384,416,414,416,422,416,404,416,412,416,414,416,412,416,414,416,404,416,416,416,364,416,414,416,414,416,414,416,392,416,416,416,1204,416,1244,416,420,416,1238,416,414,416,414,416,412,416,478,416,1180,416,414,416,1242,416,420,416,376,416,442,416,414,416,412,416,412,416,1242,416,1244,416,416,416,356,416,412,416,434,416,1220,416,1244,416,414,416,1248,416,408,416,1242,416,1244,416,414,416,414,416};
  std::vector<Bytes> heard = bytesOf(Raw(real, real + sizeof(real) / 2));
  check(heard.size() == 1 && heard[0].size() == 13, "the real press is read as 13 bytes");
  auto sumOf = [](const Bytes& b) { int s = 0; for (int i = 5; i < 12; i++) s += (b[i] & 15) + (b[i] >> 4); return (uint8_t)s; };
  check(heard.size() == 1 && sumOf(heard[0]) == heard[0][12], "its control sum is a sum of half bytes");
  static const uint8_t fanCode[4] = {8, 1, 2, 4};
  Remote room = [&](int t, int f, int press) {
    Bytes b = heard[0];
    b[5] = (b[5] & 0x0F) | fanCode[f] << 4;
    b[6] = rev(t - 7, 5) << 1;
    const int clock = 1288 + press / 4;
    b[9] = rev(clock & 255, 8); b[10] = rev(clock >> 8, 8);
    b[12] = sumOf(b);
    return std::vector<Bytes>{b};
  };
  check(teach(room, 0, 24) == tgmix::FanMix::READY && allRight(room, 0), "this remote: four presses at 24 C give all 60 settings, each exactly right");
  check(teach(room, 3, 18) == tgmix::FanMix::READY && allRight(room, 3), "also when the temperatures were taught with the fan on high");

  Remote bytesum = [](int t, int f, int) { Bytes b{0x23, 0xCB, 0x26, 1, 0, 0x20, 8, (uint8_t)(31 - t), (uint8_t)(f << 3 | 0x40), 0, 0, 0}; uint8_t s = 0; for (uint8_t x : b) s += x; b.push_back(s); return std::vector<Bytes>{b}; };
  check(teach(bytesum, 1, 27) == tgmix::FanMix::READY && allRight(bytesum, 1), "a remote with a sum of whole bytes");
  Remote exor = [](int t, int f, int press) { Bytes b{0xAA, 0x5A, (uint8_t)(t << 1), (uint8_t)(f << 5 | 4), (uint8_t)(press % 3), 0}; uint8_t s = 0x5C; for (uint8_t x : b) s ^= x; b.push_back(s); return std::vector<Bytes>{b}; };
  check(teach(exor, 0, 22) == tgmix::FanMix::READY && allRight(exor, 0), "a remote with an xor sum and a key code that changes");
  Remote mirrored = [](int t, int f, int) { static const uint8_t c[4] = {5, 4, 2, 1}; Bytes b; for (uint8_t x : {(uint8_t)0xB2, (uint8_t)(c[f] << 5 | 0x1F), (uint8_t)((t - 15) << 4)}) { b.push_back(x); b.push_back(~x); } return std::vector<Bytes>{b, b}; };
  check(teach(mirrored, 2, 25) == tgmix::FanMix::READY && allRight(mirrored, 2), "a remote that sends every byte also inverted, and everything twice");
  Remote twoParts = [](int t, int f, int) { Bytes a{0x11, 0xDA, 0x27, 0, 0x02}, b{0x11, 0xDA, 0x27, 0x39, (uint8_t)(t * 2), 0, (uint8_t)((f + 3) << 4), 0xC1}; uint8_t s = 0; for (uint8_t x : a) s += x; a.push_back(s); s = 0; for (uint8_t x : b) s += x; b.push_back(s); return std::vector<Bytes>{a, b}; };
  check(teach(twoParts, 0, 24) == tgmix::FanMix::READY && allRight(twoParts, 0), "a remote with two parts, each with its own sum");
  Remote nib = [](int t, int f, int) { Bytes b{0x68, 0x90, (uint8_t)(t - 15), (uint8_t)(f << 4 | 3), 0x20, 0x07}; int s = 0; for (uint8_t x : b) s += (x & 15) + (x >> 4); b.push_back((uint8_t)((s & 15) << 4 | 0x0)); return std::vector<Bytes>{b}; };
  check(teach(nib, 0, 24) == tgmix::FanMix::READY && allRight(nib, 0), "a remote with a half byte sum");

  Remote crc = [](int t, int f, int) { Bytes b{0x5A, 0x11, (uint8_t)t, (uint8_t)(f << 4), 0x80}; uint8_t c = 0xFF; for (uint8_t x : b) { c ^= x; for (int i = 0; i < 8; i++) c = c & 0x80 ? c << 1 ^ 0x31 : c << 1; } b.push_back(c); return std::vector<Bytes>{b}; };
  check(teach(crc, 0, 24) == tgmix::FanMix::NO_SUM && !mix.ready(), "a sum we do not know: nothing is guessed, nothing is sent");
  Raw r = raw(crc(24, 0, 0)); const Raw before = r;
  check(!mix.apply(r.data(), r.size(), 2) && r == before, "and the taught signal stays as it was");

  Remote same = [&](int t, int f, int press) { return room(t, f == 2 ? 1 : f, press); };
  check(teach(same, 0, 24) == tgmix::FanMix::SAME, "the same speed pressed twice is noticed");
  mix.clear(); for (int t = 16; t <= 30; t++) { Raw x = raw(room(t, 0, 0)); mix.addTemp(x.data(), x.size()); }
  Raw one = raw(room(24, 1, 0)); mix.addSpeed(1, one.data(), one.size());
  check(mix.learn() == tgmix::FanMix::FEW, "one speed alone is not enough to find the fan's place");
  Raw three = raw(room(24, 3, 1)); mix.addSpeed(3, three.data(), three.size());
  Raw at20 = raw(room(20, 0, 4));
  check(mix.learn() == tgmix::FanMix::READY && mix.ready() == 10 && mix.apply(at20.data(), at20.size(), 3) && bytesOf(at20) == room(20, 3, 4), "two speeds are enough for those two");
  mix.clear(); for (int t = 16; t <= 30; t++) { Raw x = raw(room(t, 1, t)); mix.addTemp(x.data(), x.size()); }
  for (int f : {0, 2, 3}) { Raw x = raw(room(26, f, 40 + f * 4)); mix.addSpeed(f, x.data(), x.size()); }
  bool right = mix.learn() == tgmix::FanMix::READY;
  for (int t = 16; t <= 30; t++) for (int f : {0, 2, 3}) { Raw x = raw(room(t, 1, t)); right = right && mix.apply(x.data(), x.size(), f) && bytesOf(x) == room(t, f, t); }
  check(right, "auto, medium and high taught, temperatures taught on low, a minute between the presses: all 45 right");
  mix.clear();
  for (int t = 16; t <= 30; t++) { std::vector<Bytes> b = room(t, 0, t); if (t == 16 || t == 29) b[0][7] ^= 4; Raw x = raw(b); mix.addTemp(x.data(), x.size()); }
  for (int f : {0, 2, 3}) { Raw x = raw(room(24, f, 40)); mix.addSpeed(f, x.data(), x.size()); }
  right = mix.learn() == tgmix::FanMix::READY;
  for (int t = 17; t <= 30; t++) if (t != 29) { Raw x = raw(room(t, 0, t)); right = right && mix.apply(x.data(), x.size(), 3) && bytesOf(x) == room(t, 3, t); }
  std::vector<Bytes> hurt = room(29, 0, 29); hurt[0][7] ^= 4; Raw h = raw(hurt);
  check(right && !mix.apply(h.data(), h.size(), 3), "two temperatures stored with an error: the others work, those two are left as taught");
  Raw bad = raw(room(24, 2, 0)); bad.resize(bad.size() - 40);
  check(!mix.apply(bad.data(), bad.size(), 1), "a signal of another length is refused");
  printf("%d of %d passed\n", n - failed, n);
  return failed;
}
