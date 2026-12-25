// Speech to text for Saathi's mic, server side only. The recording is passed to Gemini once and not kept:
// it is never written to a file, a log or the database, and store:false asks Gemini not to keep the request.
// Model: GEMINI_TRANSCRIBE_MODEL (default gemini-transcribe-1: it finds the language itself, also mixed Hindi and English).

import { GeminiError, geminiConfigured } from "./gemini";

const URL_INTERACTIONS = "https://generativelanguage.googleapis.com/v1beta/interactions";
const transcribeModel = () => process.env.GEMINI_TRANSCRIBE_MODEL || "gemini-transcribe-1";

/** What a phone (m4a) or a browser (webm, or mp4 on Safari) records. */
const MIME: Record<string, string> = {
  "audio/m4a": "audio/m4a",
  "audio/x-m4a": "audio/m4a",
  "audio/mp4": "audio/m4a",
  "audio/aac": "audio/aac",
  "audio/webm": "audio/webm",
};

/** About a minute at the app's 32 kbit/s is 330 KB in base64; browsers record a little bigger. */
const AUDIO_MAX = 2_000_000;

/** Words of this project that a speech model would otherwise misspell. */
const VOCABULARY = ["Saathi", "ThandaGrid", "ThandaPuck", "DISCOM", "AC"];

/** The posted recording, checked. Null when it is not audio we accept. */
export function parseRecording(body: unknown): { audio: string; mime: string } | null {
  if (!body || typeof body !== "object") return null;
  const { audio, mime } = body as Record<string, unknown>;
  if (typeof audio !== "string" || typeof mime !== "string") return null;
  const type = MIME[mime.split(";")[0].trim().toLowerCase()];
  if (!type || audio.length < 100 || audio.length > AUDIO_MAX || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) return null;
  return { audio, mime: type };
}

/** The words that were said, as they were said. Empty when nobody spoke. */
export async function transcribe(audio: string, mime: string): Promise<string> {
  if (!geminiConfigured()) throw new GeminiError("GEMINI_API_KEY is not set", 503);
  const body = JSON.stringify({
    model: transcribeModel(),
    store: false,
    input: [{ type: "audio", data: audio, mime_type: mime }],
    generation_config: { transcription_config: { custom_vocabulary: VOCABULARY, mode: { type: "verbatim" } } },
  });
  for (let attempt = 1; ; attempt++) {
    const last = attempt >= 2;
    let res: Response;
    try {
      res = await fetch(URL_INTERACTIONS, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
        body,
        signal: AbortSignal.timeout(12_000),
      });
    } catch (err) {
      if (last) throw new GeminiError(`Gemini not reached: ${(err as Error).message}`, 502);
      continue;
    }
    if (!res.ok) {
      if ((res.status === 429 || res.status >= 500) && !last) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      throw new GeminiError(`Gemini ${res.status}`, res.status === 429 ? 429 : 502);
    }
    const data = (await res.json()) as { steps?: { content?: { type?: string; text?: string }[] }[] };
    return (data.steps ?? [])
      .flatMap((s) => s.content ?? [])
      .filter((c) => c.type === "text")
      .map((c) => c.text ?? "")
      .join("")
      .trim();
  }
}
