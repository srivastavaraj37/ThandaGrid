// Saathi's voice (see lib/server/voice.ts). Nothing is stored.
// GET: the phone's player asks for it and plays while it arrives. The text comes in a header, not in the address, so it
// never lands in a log. POST {text}: the whole sound at once, for the browser.

import { GeminiError, geminiConfigured } from "@/lib/server/gemini";
import { corsHeaders, json, preflight, rateLimited, readJson } from "@/lib/server/http";
import { cleanVoiceText, speech, wavHeader } from "@/lib/server/voice";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

async function voice(req: Request, raw: unknown, whole: boolean) {
  if (!geminiConfigured()) return json(req, { error: "not-configured" }, 503);
  if (rateLimited(req, "voice", 30, 60_000)) return json(req, { error: "Too many requests, please wait a minute." }, 429);
  const text = cleanVoiceText(raw);
  if (!text) return json(req, { error: "send a short text" }, 400);
  const headers = { "Content-Type": "audio/wav", "Cache-Control": "no-store", ...corsHeaders(req) };
  try {
    const sound = await speech(text);
    if (whole) {
      const pcm = Buffer.from(await new Response(sound).arrayBuffer());
      return new Response(Buffer.concat([wavHeader(pcm.length), pcm]), { headers });
    }
    const reader = sound.getReader();
    let started = false;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (!started) {
          started = true;
          return controller.enqueue(wavHeader());
        }
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: () => reader.cancel(),
    });
    return new Response(body, { headers });
  } catch (err) {
    return json(req, { error: (err as Error).message.slice(0, 200) }, err instanceof GeminiError ? err.status : 502);
  }
}

export async function GET(req: Request) {
  const encoded = req.headers.get("x-saathi-text") ?? "";
  return voice(req, encoded.length <= 8000 ? Buffer.from(encoded, "base64").toString("utf8") : null, false);
}

export async function POST(req: Request) {
  const body = (await readJson(req).catch(() => ({}))) as { text?: unknown };
  return voice(req, body?.text, true);
}

export const OPTIONS = preflight;
