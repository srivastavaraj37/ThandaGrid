// Saathi's mic: a short recording in, the words out. Nothing is stored (see lib/server/transcribe.ts).

import { GeminiError, geminiConfigured } from "@/lib/server/gemini";
import { json, preflight, rateLimited, readJson } from "@/lib/server/http";
import { parseRecording, transcribe } from "@/lib/server/transcribe";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!geminiConfigured()) return json(req, { error: "not-configured" }, 503);
  if (rateLimited(req, "transcribe", 20, 60_000)) return json(req, { error: "Too many recordings, please wait a minute." }, 429);
  let body: unknown;
  try {
    body = await readJson(req, 2_100_000);
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const rec = parseRecording(body);
  if (!rec) return json(req, { error: "send a short m4a or webm recording" }, 400);
  try {
    return json(req, { text: await transcribe(rec.audio, rec.mime, rec.mixed) });
  } catch (err) {
    return json(req, { error: (err as Error).message.slice(0, 200) }, err instanceof GeminiError ? err.status : 502);
  }
}

export const OPTIONS = preflight;
