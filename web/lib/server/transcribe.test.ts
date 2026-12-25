import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replyStyle } from "./saathi-style";
import { parseRecording, transcribe } from "./transcribe";

const audio = "A".repeat(200);
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("Saathi's mic", () => {
  beforeEach(() => vi.stubEnv("GEMINI_API_KEY", "test"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("accepts what phones and browsers record, and nothing else", () => {
    expect(parseRecording({ audio, mime: "audio/m4a" })).toEqual({ audio, mime: "audio/m4a" });
    expect(parseRecording({ audio, mime: "audio/webm;codecs=opus" })?.mime).toBe("audio/webm");
    expect(parseRecording({ audio, mime: "audio/mp4" })?.mime).toBe("audio/m4a");
    expect(parseRecording({ audio, mime: "text/html" })).toBeNull();
    expect(parseRecording({ audio: "not base64!".repeat(20), mime: "audio/m4a" })).toBeNull();
    expect(parseRecording({ audio: "A".repeat(2_000_001), mime: "audio/m4a" })).toBeNull();
    expect(parseRecording(null)).toBeNull();
  });

  it("returns the words, asks Gemini not to keep the recording, and gives nothing for silence", async () => {
    const f = vi.fn().mockResolvedValueOnce(reply({ steps: [{ content: [{ type: "text", text: " एसी 26 पे कर दो " }] }] }));
    f.mockResolvedValueOnce(reply({ steps: [] }));
    vi.stubGlobal("fetch", f);
    expect(await transcribe(audio, "audio/m4a")).toBe("एसी 26 पे कर दो");
    expect(JSON.parse(f.mock.calls[0][1].body).store).toBe(false);
    expect(await transcribe(audio, "audio/m4a")).toBe("");
  });

  it("tries once more when Gemini is busy, then gives up", async () => {
    const f = vi.fn().mockImplementation(async () => reply({}, 503));
    vi.stubGlobal("fetch", f);
    await expect(transcribe(audio, "audio/m4a")).rejects.toThrow("Gemini 503");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("answers other languages in their own language and letters", () => {
    expect(replyStyle("এসি বন্ধ করো", "en")).toContain("SAME language");
    expect(replyStyle("28?", "hi")).toBe("Reply in simple Hindi.");
  });
});
