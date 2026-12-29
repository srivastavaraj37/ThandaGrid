import { fromHex, hmacSha256Hex, toHex } from './hmac';

/**
 * Linking a browser: the browser shows a QR code with a one-time secret, the paired phone locks its pairing keys with that
 * secret, and our server only carries the locked box. Only the screen that showed the code can open it.
 */
export interface LinkCode {
  /** which waiting browser this is, 16 hex digits */
  id: string;
  /** opens the box; is only in the QR code, never sent anywhere */
  secret: string;
  /** a short mark of the account the browser is signed in to */
  account: string;
}

const LABEL = 'thandagrid link v1';
const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

export const accountMark = (uid: string) => hmacSha256Hex(bytes(LABEL), uid).slice(0, 12);

export const linkText = (code: LinkCode) => `thandagrid://link?i=${code.id}&k=${code.secret}&a=${code.account}`;

export function parseLink(text: string): LinkCode | null {
  const m = /^thandagrid:\/\/link\?i=([0-9a-f]{16})&k=([0-9a-f]{32})&a=([0-9a-f]{12})$/.exec(text.trim());
  return m ? { id: m[1], secret: m[2], account: m[3] } : null;
}

function stream(secret: string, nonce: string, data: Uint8Array): Uint8Array {
  const key = fromHex(hmacSha256Hex(fromHex(secret), `${LABEL}:lock`));
  const out = new Uint8Array(data.length);
  for (let at = 0; at < data.length; at += 32) {
    const pad = fromHex(hmacSha256Hex(key, `${nonce}:${at / 32}`));
    for (let i = at; i < Math.min(at + 32, data.length); i++) out[i] = data[i] ^ pad[i - at];
  }
  return out;
}

const seal = (secret: string, body: string) => hmacSha256Hex(fromHex(hmacSha256Hex(fromHex(secret), `${LABEL}:seal`)), body);

/** `keys` holds plain letters and digits only (puck ids and their keys in hex). */
export function lockKeys(secret: string, nonce: string, keys: Record<string, string>): string {
  const body = `${nonce}.${toHex(stream(secret, nonce, bytes(JSON.stringify(keys))))}`;
  return `${body}.${seal(secret, body)}`;
}

/** null when the box was changed on the way or belongs to another code. */
export function openKeys(secret: string, box: string): Record<string, string> | null {
  const [nonce, locked, mark] = box.split('.');
  if (!nonce || !locked || mark !== seal(secret, `${nonce}.${locked}`)) return null;
  try {
    const data = JSON.parse(String.fromCharCode(...stream(secret, nonce, fromHex(locked)))) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(data).filter((e): e is [string, string] => typeof e[1] === 'string' && /^[0-9a-f]{32}$/.test(e[1])));
  } catch {
    return null;
  }
}
