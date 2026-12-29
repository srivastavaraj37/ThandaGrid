// The live line over port 443, for routers that block the MQTT ports: a WebSocket to a Supabase Realtime channel. This file
// is only the WebSocket framing: no Arduino code, so it is tested on a computer (firmware/test_line.cpp). The connection
// itself is class LiveLine in ThandaPuck.ino; the app's side is family-app/src/lib/liveLine.ts.
#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

namespace tg {

enum WsOp : uint8_t { WS_MORE = 0, WS_TEXT = 1, WS_CLOSE = 8, WS_PING = 9, WS_PONG = 10 };

/** The start of a frame from the puck (always masked, always whole). out needs 8 bytes. Returns how many were written. */
inline size_t wsHead(uint8_t* out, uint8_t op, size_t len, const uint8_t mask[4]) {
  size_t n = 0;
  out[n++] = 0x80 | op;
  if (len < 126) out[n++] = 0x80 | (uint8_t)len;
  else { out[n++] = 0x80 | 126; out[n++] = (uint8_t)(len >> 8); out[n++] = (uint8_t)len; }
  memcpy(out + n, mask, 4);
  return n + 4;
}

/**
 * Takes the bytes from the server one at a time. feed() returns true when a whole message is in body (ended with a 0) and
 * op says what it is. A message too long for the buffer is skipped, never cut. bad: the stream makes no sense, close it.
 */
template <size_t MAX> struct WsReader {
  uint8_t op = 0;
  char body[MAX + 1];
  size_t len = 0;
  bool bad = false;

  void reset() { at = 0; bad = false; len = 0; text = 0; fragmented = false; tooLong = false; }

  bool feed(uint8_t b) {
    if (bad) return false;
    if (at == 0) {
      fin = b & 0x80; frameOp = b & 0x0F;
      if (b & 0x70) { bad = true; return false; }
      at = 1; return false;
    }
    if (at == 1) {
      if (b & 0x80) { bad = true; return false; }        // a server never masks
      left = b & 0x7F;
      wide = left == 126 ? 2 : left == 127 ? 8 : 0;
      if (wide) left = 0;
      at = 2;
      return wide ? false : begin();
    }
    if (at == 2) {
      if (left >> 24) { bad = true; return false; }
      left = (left << 8) | b;
      return --wide ? false : begin();
    }
    if (frameOp >= 8) { if (ctl < sizeof control) control[ctl++] = b; }
    else if (len < MAX) body[len++] = (char)b;
    else tooLong = true;
    return --left ? false : end();
  }

  /** the content of a ping, to send back */
  const uint8_t* controlBytes() const { return control; }
  size_t controlLen() const { return ctl; }

 private:
  uint8_t at = 0, frameOp = 0, wide = 0, text = 0, control[125];
  size_t ctl = 0;
  uint32_t left = 0;
  bool fin = false, fragmented = false, tooLong = false;

  bool begin() {
    at = 3;
    if (frameOp >= 8) { ctl = 0; if (left > 125 || !fin) { bad = true; return false; } }
    else if (frameOp == WS_MORE) { if (!fragmented) { bad = true; return false; } }
    else { len = 0; tooLong = false; text = frameOp; }
    return left ? false : end();
  }
  bool end() {
    at = 0;
    if (frameOp >= 8) { op = frameOp; return true; }     // may come between the parts of a long message
    fragmented = !fin;
    if (!fin || tooLong) return false;
    op = text; body[len] = 0;
    return true;
  }
};

/** Seconds since 1970 from a web answer's Date header ("Tue, 29 Dec 2026 10:30:00 GMT"); 0 when it is not one. */
inline uint32_t httpDate(const char* s) {
  int d, y, h, m, sec; char mon[4] = "";
  if (!s || sscanf(s, "%*3s, %d %3s %d %d:%d:%d GMT", &d, mon, &y, &h, &m, &sec) != 6) return 0;
  static const char* names = "JanFebMarAprMayJunJulAugSepOctNovDec";
  const char* at = strlen(mon) == 3 ? strstr(names, mon) : nullptr;
  if (!at || (at - names) % 3 || y < 2024 || y > 2100 || d < 1 || d > 31 || h < 0 || h > 23 || m < 0 || m > 59 || sec < 0 || sec > 60) return 0;
  static const int before[] = {0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334};
  const int mo = (int)(at - names) / 3;
  const bool leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
  const uint32_t days = 365UL * (y - 1970) + (y - 1969) / 4 - (y - 1901) / 100 + (y - 1601) / 400 + before[mo] + (leap && mo > 1 ? 1 : 0) + d - 1;
  return days * 86400UL + h * 3600UL + m * 60UL + sec;
}

}  // namespace tg
