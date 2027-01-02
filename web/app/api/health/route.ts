// Which services this deployment has keys for. Never returns a key or any part of one.
// Add ?db=1 to also check that the Supabase tables are reachable.

import { phoneOtpConfigured } from "@/lib/server/phoneOtp";
import { fcmConfigured } from "@/lib/server/fcm";
import { serviceAccountProblem } from "@/lib/server/google";
import { geminiConfigured, geminiModel } from "@/lib/server/gemini";
import { json, preflight } from "@/lib/server/http";
import { real } from "@/lib/config";
import { supabaseHeaders } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const supabaseUrl = real(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const result: Record<string, unknown> = {
    saathi_and_brief: geminiConfigured() ? { configured: true, model: geminiModel() } : { configured: false },
    device_telemetry_intake: { configured: !!process.env.TELEMETRY_SECRET && !!service && !!supabaseUrl },
    history_database: { configured: !!supabaseUrl && !!service },
    live_mqtt_in_browser: { configured: !!real(process.env.NEXT_PUBLIC_MQTT_URL) && !!process.env.NEXT_PUBLIC_MQTT_USERNAME },
    push_family_app_expo: { configured: !!service, note: "Expo push needs no key; tokens are stored in Supabase" },
    push_discom_app_fcm: { configured: fcmConfigured() && !!service },
    family_phone_sign_in: { configured: phoneOtpConfigured() },
    // family account backup and the cloud comfort profile check the family's sign-in with this key
    firebase_service_account: { configured: serviceAccountProblem() === null, problem: serviceAccountProblem() },
  };
  if (new URL(req.url).searchParams.get("db") === "1" && supabaseUrl && service) {
    const tables: Record<string, boolean> = {};
    for (const t of ["telemetry", "events", "push_tokens"]) {
      const r = await fetch(`${supabaseUrl}/rest/v1/${t}?select=*&limit=1`, {
        headers: supabaseHeaders(service),
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      tables[t] = !!r?.ok;
    }
    result.database_tables = tables;
  }
  return json(req, result);
}

export const OPTIONS = preflight;
