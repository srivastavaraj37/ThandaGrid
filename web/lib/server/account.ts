// A family's own app data (their pucks, settings and plan), kept under their sign-in so it comes back on a new
// phone or after a reinstall. Stored as one private JSON file per account in Supabase Storage; only this server
// reads or writes it, and only for the account whose Firebase sign-in token came with the request.

import { createPublicKey, createVerify } from "node:crypto";
import { serviceAccount } from "./google";

const CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const BUCKET = "accounts";
export const ACCOUNT_MAX_BYTES = 64 * 1024;

let certs: { keys: Record<string, string>; exp: number } | null = null;

async function googleCerts(): Promise<Record<string, string>> {
  if (certs && certs.exp > Date.now()) return certs.keys;
  const res = await fetch(CERTS_URL, { cache: "no-store" });
  if (!res.ok) throw new Error(`certs ${res.status}`);
  const age = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") || "")?.[1] ?? 3600);
  certs = { keys: await res.json(), exp: Date.now() + age * 1000 };
  return certs.keys;
}

const part = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

/**
 * Checks a Firebase ID token (signature, project, issuer, time) and returns the account id, or null.
 * `keys` and `now` are passed in by the tests.
 */
export async function verifyIdToken(
  token: string,
  projectId: string,
  keys?: Record<string, string>,
  now = Date.now(),
): Promise<string | null> {
  const bits = token.split(".");
  if (bits.length !== 3) return null;
  try {
    const head = part(bits[0]);
    const claims = part(bits[1]);
    if (head.alg !== "RS256" || typeof head.kid !== "string") return null;
    const pem = (keys ?? (await googleCerts()))[head.kid];
    if (!pem) return null;
    const ok = createVerify("RSA-SHA256").update(`${bits[0]}.${bits[1]}`).verify(createPublicKey(pem), bits[2], "base64url");
    if (!ok) return null;
    const sec = Math.floor(now / 1000);
    if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof claims.exp !== "number" || claims.exp <= sec) return null;
    if (typeof claims.iat !== "number" || claims.iat > sec + 300) return null;
    if (typeof claims.sub !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(claims.sub)) return null;
    return claims.sub;
  } catch {
    return null;
  }
}

export const accountConfigured = () =>
  !!serviceAccount() && !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

/** The account id for this request's "Authorization: Bearer <Firebase ID token>", or null. */
export async function accountFromRequest(req: Request): Promise<string | null> {
  const sa = serviceAccount();
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") || "")?.[1];
  return sa && token ? verifyIdToken(token, sa.project_id) : null;
}

function storage() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase is not configured on the server");
  return { base: `${url}/storage/v1`, headers: { apikey: key, Authorization: `Bearer ${key}` } };
}

/** The stored data, or null when this account has none yet. */
export async function loadAccount(uid: string): Promise<unknown | null> {
  const { base, headers } = storage();
  const res = await fetch(`${base}/object/${BUCKET}/${uid}.json`, { headers, cache: "no-store" });
  if (res.status === 400 || res.status === 404) return null; // no file, or the bucket was never made
  if (!res.ok) throw new Error(`account read ${res.status}`);
  return res.json();
}

export async function saveAccount(uid: string, data: unknown): Promise<void> {
  const { base, headers } = storage();
  const put = () =>
    fetch(`${base}/object/${BUCKET}/${uid}.json`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json", "x-upsert": "true" },
      body: JSON.stringify(data),
    });
  let res = await put();
  if (!res.ok && (res.status === 400 || res.status === 404)) {
    // first save ever: make the private bucket, then try once more
    await fetch(`${base}/bucket`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }),
    });
    res = await put();
  }
  if (!res.ok) throw new Error(`account save ${res.status}`);
}
