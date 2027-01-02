// Family app phone sign-in, step 1: send a code by SMS (Twilio Verify). No reCAPTCHA page.

import { json, preflight, rateLimited, readJson } from "@/lib/server/http";
import { isIndianMobile, OtpError, phoneOtpConfigured, sendCode } from "@/lib/server/phoneOtp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!phoneOtpConfigured()) return json(req, { error: "auth/not-configured" }, 503);
  if (rateLimited(req, "otp-send", 5, 10 * 60_000)) return json(req, { error: "auth/too-many-requests" }, 429);
  let body: { phone?: string };
  try {
    body = await readJson(req);
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const phone = (body.phone || "").trim();
  if (!isIndianMobile(phone)) return json(req, { error: "auth/invalid-phone-number" }, 400);
  if (rateLimited(req, `otp-send:${phone}`, 5, 60 * 60_000)) return json(req, { error: "auth/too-many-requests" }, 429);
  try {
    await sendCode(phone);
    return json(req, { ok: true });
  } catch (err) {
    const e = err instanceof OtpError ? err : new OtpError("auth/sms-failed", 502);
    return json(req, { error: e.code }, e.status);
  }
}

export const OPTIONS = preflight;
