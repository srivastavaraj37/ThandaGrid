// Google service-account access without extra libraries: sign a JWT with the account's key and swap it for an
// access token. Credentials: FIREBASE_SERVICE_ACCOUNT (JSON or base64 JSON), server side only.

import { createSign } from "node:crypto";

export interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export function serviceAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const sa = JSON.parse(text);
    return sa.project_id && sa.client_email && sa.private_key ? sa : null;
  } catch {
    return null;
  }
}

/** Why FIREBASE_SERVICE_ACCOUNT cannot be used, in words that never include any part of its value; null when fine. */
export function serviceAccountProblem(): string | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw || !raw.trim()) return "not set";
  const t = raw.trim();
  let text: string;
  if (t.startsWith("{")) text = t;
  else if (/^[A-Za-z0-9+/=_-]+$/.test(t)) text = Buffer.from(t, "base64").toString("utf8");
  else return t.startsWith('"') || t.startsWith("'") ? "wrapped in quotes: paste the JSON file's text as it is" : "not JSON and not base64 JSON";
  let sa: Record<string, unknown>;
  try {
    sa = JSON.parse(text);
  } catch {
    return t.startsWith("{") ? "starts like JSON but does not parse (cut short or edited?)" : "base64 that is not JSON";
  }
  const missing = ["project_id", "client_email", "private_key"].filter((k) => typeof sa[k] !== "string" || !sa[k]);
  if (missing.length) return `JSON without ${missing.join(", ")} (is it the service account key file?)`;
  if (!String(sa.private_key).includes("BEGIN PRIVATE KEY")) return "private_key is not a PEM key";
  return null;
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

/** A JWT signed with the service account's key (RS256). */
export function signJwt(sa: ServiceAccount, claims: object): string {
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}`;
  return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url")}`;
}

const cache = new Map<string, { token: string; exp: number }>();

export async function googleAccessToken(sa: ServiceAccount, scope: string): Promise<string> {
  const hit = cache.get(scope);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt(sa, { iss: sa.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Google auth ${res.status}`);
  const data = await res.json();
  cache.set(scope, { token: data.access_token, exp: Date.now() + data.expires_in * 1000 });
  return data.access_token;
}
