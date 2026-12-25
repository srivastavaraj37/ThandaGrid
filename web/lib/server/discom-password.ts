// Passwords of DISCOM accounts: scrypt (OWASP settings) with a salt per password. Also used by scripts/discom-account.ts.
import { randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

const N = 2 ** 17, R = 8, P = 1, LEN = 32;
const derive = (password: string, salt: Buffer, n: number, r: number, p: number, len: number) =>
  new Promise<Buffer>((ok, bad) =>
    scrypt(password.normalize("NFKC"), salt, len, { N: n, r, p, maxmem: 256 * n * r }, (e, key) => (e ? bad(e) : ok(key))),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, R, P, LEN);
  return ["scrypt", N, R, P, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, key] = stored.split("$");
  if (kind !== "scrypt" || !key) return false;
  const want = Buffer.from(key, "base64url");
  const got = await derive(password, Buffer.from(salt, "base64url"), Number(n), Number(r), Number(p), want.length);
  return timingSafeEqual(got, want);
}

export const isLogin = (s: unknown): s is string => typeof s === "string" && /^[a-z0-9][a-z0-9._@-]{2,59}$/.test(s);

/** What is wrong with a new password, or null when it is good. */
export function passwordProblem(password: unknown, login: string): string | null {
  if (typeof password !== "string" || password.length < 12) return "Use at least 12 characters.";
  if (password.length > 128) return "Use at most 128 characters.";
  if (password.toLowerCase().includes(login)) return "Do not use your user ID in the password.";
  if (new Set(password).size < 6) return "Use more different characters.";
  return null;
}

const EASY = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/l/I, i, o
/** A temporary password an admin hands to a colleague, like "k7Rm-Xw3p-9TnB-q4Ud". */
export const temporaryPassword = () =>
  Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => EASY[randomInt(EASY.length)]).join("")).join("-");
