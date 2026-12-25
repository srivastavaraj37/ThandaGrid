// Saathi's voice: text in, natural Indian speech out, as it is being made (the phone starts to play after the first piece).

import { GeminiError, geminiConfigured } from "./gemini";

const MODEL = () => process.env.GEMINI_VOICE_MODEL || "gemini-3.8-flash-tts";
/** From Google's voice library: people from India, so the accent is right. */
export const VOICES = { main: "en-in-assistant-9", tamil: "ta-in-techagent-8" };
const STYLE = "warm, relaxed and natural, like chatting with family at home";
export const VOICE_TEXT_MAX = 900;
const RATE = 24_000;

export const voiceFor = (text: string) => (/[\u0B80-\u0BFF]/.test(text) ? VOICES.tamil : VOICES.main);

/** The text the app wants to hear, or null. */
export function cleanVoiceText(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const t = text.replace(/[<>*_#`]/g, " ").replace(/\s+/g, " ").trim();
  return t && t.length <= VOICE_TEXT_MAX ? t : null;
}

/** A WAV header (16-bit mono). Without a size it says "as long as it goes on", for sound that is still being made. */
export function wavHeader(bytes?: number): Uint8Array {
  const h = new DataView(new ArrayBuffer(44));
  const text = (at: number, s: string) => [...s].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  h.setUint32(4, bytes === undefined ? 0xffffffff : bytes + 36, true);
  text(8, "WAVEfmt ");
  h.setUint32(16, 16, true);
  h.setUint16(20, 1, true);
  h.setUint16(22, 1, true);
  h.setUint32(24, RATE, true);
  h.setUint32(28, RATE * 2, true);
  h.setUint16(32, 2, true);
  h.setUint16(34, 16, true);
  text(36, "data");
  h.setUint32(40, bytes === undefined ? 0xffffffff : bytes, true);
  return new Uint8Array(h.buffer);
}

/** The speech as raw sound, piece by piece. Throws before the first piece when Google refuses or is too slow. */
export async function speech(text: string): Promise<ReadableStream<Uint8Array>> {
  if (!geminiConfigured()) throw new GeminiError("GEMINI_API_KEY is not set", 503);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 25_000);
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
    signal: abort.signal,
    body: JSON.stringify({
      model: MODEL(),
      store: false,
      stream: true,
      input: [{ type: "user_input", content: [{ type: "text", text, annotations: [{ type: "speech_metadata", style: STYLE }] }] }],
      response_format: { type: "audio" },
      generation_config: { speech_config: [{ voice: voiceFor(text) }] },
    }),
  }).catch((e: Error) => {
    clearTimeout(timer);
    throw new GeminiError(`Voice not reached: ${e.message}`, 502);
  });
  if (!res.ok || !res.body) {
    clearTimeout(timer);
    throw new GeminiError(`Voice ${res.status}: ${(await res.text()).slice(0, 200)}`, res.status === 429 ? 429 : 502);
  }
  const reader = res.body.getReader();
  const pieces = audioPieces(reader);
  const first = await pieces.next();
  if (first.done) {
    clearTimeout(timer);
    throw new GeminiError("Voice came back empty", 502);
  }
  let waiting: Uint8Array | null = first.value;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (waiting) {
          controller.enqueue(waiting);
          waiting = null;
          return;
        }
        const next = await pieces.next();
        if (!next.done) return controller.enqueue(next.value);
        clearTimeout(timer);
        controller.close();
      } catch (e) {
        clearTimeout(timer);
        controller.error(e);
      }
    },
    cancel() {
      // the family interrupted Saathi: stop making (and paying for) the rest
      clearTimeout(timer);
      abort.abort();
    },
  });
}

/** The audio in Google's event stream ("data: {...}" lines). */
export async function* audioPieces(reader: { read(): Promise<{ done: boolean; value?: Uint8Array }> }): AsyncGenerator<Uint8Array, void> {
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    text += done ? "\n" : decoder.decode(value, { stream: true });
    let end: number;
    while ((end = text.indexOf("\n")) >= 0) {
      const line = text.slice(0, end).trim();
      text = text.slice(end + 1);
      if (!line.startsWith("data:") || line.includes("[DONE]")) continue;
      const event = JSON.parse(line.slice(5)) as { delta?: { type?: string; data?: string }; error?: { message?: string } };
      if (event.error) throw new GeminiError(`Voice: ${event.error.message ?? "failed"}`, 502);
      if (event.delta?.type === "audio" && event.delta.data) yield new Uint8Array(Buffer.from(event.delta.data, "base64"));
    }
    if (done) return;
  }
}
