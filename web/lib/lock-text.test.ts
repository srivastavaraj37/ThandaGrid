import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { lockText } from "../../family-app/src/lib/lockText";

// opened here the way the puck does it (unlockText in ThandaPuck.ino)
function open(key: string, n: string, hex: string) {
  const pad = Buffer.concat([0, 1].map((b) => createHmac("sha256", Buffer.from(key, "hex")).update(`thandagrid wifi v1:${n}:${b}`).digest()));
  const out = Buffer.from(hex, "hex").map((b, i) => b ^ pad[i]);
  return Buffer.from(out).toString("utf8").replace(/\0.*$/, "");
}

describe("Wi-Fi password lock", () => {
  const key = "00112233445566778899aabbccddeeff";
  it("only the pairing key opens it, and every length looks the same", () => {
    for (const text of ["", "sample-pass", "घर का पासवर्ड", "x".repeat(63)]) {
      const p = lockText(key, "0123456789abcdef0123", text);
      expect(p).toHaveLength(128);
      expect(open(key, "0123456789abcdef0123", p)).toBe(text);
      if (text) expect(open("ff112233445566778899aabbccddeeff", "0123456789abcdef0123", p)).not.toBe(text);
    }
  });
});
