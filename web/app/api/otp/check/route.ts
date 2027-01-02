// Family app phone sign-in, step 2: check the SMS code; if right, return a Firebase custom token for this number.

import { json, preflight, rateLimited, readJson } from "@/lib/server/http";
import { checkCode, customToken, firebaseUidForPhone, isIndianMobile, OtpError, phoneOtpConfigured } from "@/lib/server/phoneOtp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!phoneOtpConfigured()) return json(req, { error: "auth/not-configured" }, 503);
  if (rateLimited(req, "otp-check", 10, 10 * 60_000)) return json(req, { error: "auth/too-many-requests" }, 429);
  let body: { phone?: string; code?: string };
  try {
    body = await readJson(req);
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const phone = (body.phone || "").trim();
  const code = (body.code || "").trim();
  if (!isIndianMobile(phone)) return json(req, { error: "auth/invalid-phone-number" }, 400);
  if (!/^\d{4,8}$/.test(code)) return json(req, { error: "auth/invalid-verification-code" }, 400);
  try {
    if (!(await checkCode(phone, code))) return json(req, { error: "auth/invalid-verification-code" }, 400);
    return json(req, { token: customToken(await firebaseUidForPhone(phone)) });
  } catch (err) {
    const e = err instanceof OtpError ? err : new OtpError("auth/sms-failed", 502);
    return json(req, { error: e.code }, e.status);
  }
}

export const OPTIONS = preflight;
