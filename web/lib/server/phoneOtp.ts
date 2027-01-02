// Phone sign-in for the family app without Firebase's reCAPTCHA page: Twilio Verify sends and checks the SMS code,
// then the server signs the family in to the same Firebase account (found by phone number) with a custom token.
// Keys, server side only: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VERIFY_SERVICE_SID, FIREBASE_SERVICE_ACCOUNT.

import { googleAccessToken, serviceAccount, signJwt } from "./google";

/** Indian mobile numbers only (+91, starting 6 to 9): the app is for Indian homes, and it limits SMS abuse. */
export const isIndianMobile = (e164: string) => /^\+91[6-9]\d{9}$/.test(e164);

export const twilioConfigured = () =>
  !!process.env.TWILIO_ACCOUNT_SID && !!process.env.TWILIO_AUTH_TOKEN && !!process.env.TWILIO_VERIFY_SERVICE_SID;
export const phoneOtpConfigured = () => twilioConfigured() && !!serviceAccount();

export class OtpError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

async function verify(path: string, form: Record<string, string>) {
  const auth = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
  const res = await fetch(`https://verify.twilio.com/v2/Services/${process.env.TWILIO_VERIFY_SERVICE_SID}/${path}`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(12_000),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data: data as { status?: string; code?: number } };
}

/** Twilio error codes: https://www.twilio.com/docs/api/errors */
function twilioError(status: number, code?: number): OtpError {
  if (code === 60203 || status === 429) return new OtpError("auth/too-many-requests", 429);
  if (code === 60200 || code === 21211 || code === 60205) return new OtpError("auth/invalid-phone-number", 400);
  if (code === 21608) return new OtpError("auth/number-not-verified-on-trial", 400);
  if (code === 60202) return new OtpError("auth/too-many-attempts", 429);
  return new OtpError("auth/sms-failed", 502);
}

export async function sendCode(phone: string): Promise<void> {
  const r = await verify("Verifications", { To: phone, Channel: "sms" });
  if (!r.ok) throw twilioError(r.status, r.data.code);
}

/** True when the code is right. A wrong or expired code is false, not an error. */
export async function checkCode(phone: string, code: string): Promise<boolean> {
  const r = await verify("VerificationCheck", { To: phone, Code: code });
  if (r.status === 404) return false; // no pending code: expired, used, or too many tries
  if (!r.ok) throw twilioError(r.status, r.data.code);
  return r.data.status === "approved";
}

const IDT = "https://identitytoolkit.googleapis.com/v1";
const IDT_SCOPE = "https://www.googleapis.com/auth/identitytoolkit";

/** The Firebase user with this phone number; created if there is none, so earlier phone sign-ins keep their data. */
export async function firebaseUidForPhone(phone: string): Promise<string> {
  const sa = serviceAccount();
  if (!sa) throw new OtpError("auth/not-configured", 503);
  const headers = { Authorization: `Bearer ${await googleAccessToken(sa, IDT_SCOPE)}`, "Content-Type": "application/json" };
  const base = `${IDT}/projects/${sa.project_id}`;
  const found = await fetch(`${base}/accounts:lookup`, { method: "POST", headers, body: JSON.stringify({ phoneNumber: [phone] }), signal: AbortSignal.timeout(10_000) });
  if (!found.ok) throw new OtpError("auth/firebase-failed", 502);
  const uid = (await found.json()).users?.[0]?.localId as string | undefined;
  if (uid) return uid;
  const made = await fetch(`${base}/accounts`, { method: "POST", headers, body: JSON.stringify({ phoneNumber: phone }), signal: AbortSignal.timeout(10_000) });
  if (!made.ok) throw new OtpError("auth/firebase-failed", 502);
  return (await made.json()).localId as string;
}

/** Firebase custom token (valid 1 hour) that the app exchanges for a normal Firebase sign-in. */
export function customToken(uid: string): string {
  const sa = serviceAccount();
  if (!sa) throw new OtpError("auth/not-configured", 503);
  const now = Math.floor(Date.now() / 1000);
  return signJwt(sa, {
    iss: sa.client_email,
    sub: sa.client_email,
    aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
    iat: now,
    exp: now + 3600,
    uid,
  });
}
