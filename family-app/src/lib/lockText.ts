import { fromHex, hmacSha256Hex, toHex } from './hmac';

/**
 * Locks a short text (a Wi-Fi password) with the pairing key, so that whoever carries the command cannot read it: always
 * 64 bytes, XORed with HMAC-SHA256(key, "thandagrid wifi v1:<n>:0") and ":1". `nonce` must be new every time.
 * The puck opens it in unlockText (firmware/ThandaPuck.ino).
 */
export function lockText(keyHex: string, nonce: string, text: string): string {
  const plain = new Uint8Array(64);
  plain.set(new TextEncoder().encode(text).slice(0, 63));
  const key = fromHex(keyHex);
  const pad = fromHex([0, 1].map((block) => hmacSha256Hex(key, `thandagrid wifi v1:${nonce}:${block}`)).join(''));
  return toHex(plain.map((b, i) => b ^ pad[i]));
}
