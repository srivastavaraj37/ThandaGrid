import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askedLanguage, isEnglish, isHinglish, replyStyle } from "./saathi-style";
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
    expect(parseRecording({ audio, mime: "audio/m4a" })).toEqual({ audio, mime: "audio/m4a", mixed: false });
    expect(parseRecording({ audio, mime: "audio/webm;codecs=opus" })?.mime).toBe("audio/webm");
    expect(parseRecording({ audio, mime: "audio/mp4" })?.mime).toBe("audio/m4a");
    expect(parseRecording({ audio, mime: "audio/m4a", style: "mix" })?.mixed).toBe(true);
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

  it("writes spoken Hindi in English letters, and only trusts the quick writing when no word or number is missing", async () => {
    const say = (text: string) => reply({ steps: [{ content: [{ type: "text", text }] }] });
    const rewrite = (text: string) => reply({ candidates: [{ content: { parts: [{ text }] } }] });
    const run = async (hindi: string, quick: string, rewritten: string) => {
      const f = vi.fn(async (url: string, init: { body: string }) =>
        url.includes("generateContent") ? rewrite(rewritten) : say(init.body.includes("en-IN") ? quick : hindi));
      vi.stubGlobal("fetch", f);
      return [await transcribe(audio, "audio/m4a", true), f.mock.calls.length];
    };
    expect(await run("एसी को 26 पे कर दो", "AC ko 26 pe kar do", "x")).toEqual(["AC ko 26 pe kar do", 2]);
    expect(await run("11 बजे ऑफ कर दो", "11 off kar do", "11 baje off kar do")).toEqual(["11 baje off kar do", 3]);
    // a rewrite that changes the number is not used: the Hindi letters stay
    expect((await run("एसी 26 कर दो", "AC kar do", "AC 28 kar do"))[0]).toBe("एसी 26 कर दो");
    expect((await run("What is the AC at?", "What is the AC at?", "x"))[0]).toBe("What is the AC at?");
    // a translation is not what was said
    expect((await run("एसी 26 कर दो", "Set AC to 26", "AC 26 kar do"))[0]).toBe("AC 26 kar do");
    expect((await run("ஏசி 26-ல் வை", "Set AC 26", "AC 26 la vai"))[0]).toBe("AC 26 la vai");
  });

  it("follows Mixed or Pure from Settings, in Hindi and in Tamil", () => {
    expect(replyStyle("AC ko 26 pe kar do", "en", "mix")).toMatch(/Hinglish using English letters/);
    expect(replyStyle("AC ko 26 pe kar do", "en", "pure")).toMatch(/Shuddh Hindi/);
    expect(replyStyle("AC yen 28 la irukku?", "en", "mix")).toMatch(/Tanglish using English letters/);
    expect(replyStyle("AC yen 28 la irukku?", "en", "pure")).toMatch(/Tamil letters only/);
    expect(replyStyle("What is the AC at?", "en", "pure")).toMatch(/ONLY in simple English/);
  });

  it("tries once more when Gemini is busy, then gives up", async () => {
    const f = vi.fn().mockImplementation(async () => reply({}, 503));
    vi.stubGlobal("fetch", f);
    await expect(transcribe(audio, "audio/m4a")).rejects.toThrow("Gemini 503");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("answers other languages in their own language and letters", () => {
    expect(replyStyle("এসি বন্ধ করো", "en")).toContain("SAME language");
    expect(replyStyle("28?", "hi")).toContain("Reply in simple Hindi.");
  });

  it("lets the family choose the language, whatever language they ask it in", () => {
    expect(askedLanguage("ओके, एक काम करो मैं जो बोल रहा हूं वह तो ठीक है लेकिन तुम इंग्लिश में बोलो।")).toBe("english");
    expect(askedLanguage("Please speak in Hindi")).toBe("hindi");
    expect(askedLanguage("Hindi mein bolo, English mein mat bolo")).toBe("hindi");
    expect(askedLanguage("English mein nahi, Hindi mein baat karo")).toBe("hindi");
    expect(askedLanguage("तमिल में बताओ, AC कितने पे है?")).toBe("tamil");
    expect(askedLanguage("AC ko 26 pe kar do")).toBeNull();
    const chat = "First question: Family: AC ko 28 pe kar do\nFamily: Tum English mein bolo\nSaathi: Sure, speak in Hindi if you like.";
    expect(replyStyle("AC kitne pe hai?", "en", "mix", chat)).toMatch(/ONLY in simple English/);
    expect(replyStyle("ab Hindi mein bolo", "en", "mix", chat)).toMatch(/ONLY in Hinglish/);
  });

  it("tells Hinglish from English", () => {
    for (const q of ["Okay, AC ko 5 degree pe karo", "Mujhe garmi lag rahi hai yaar", "Aaj raat kya hoga?", "kitna bacha?"]) expect(isHinglish(q)).toBe(true);
    for (const q of ["Set the AC to 26 please", "Why is the AC at 28? I am feeling hot.", "What happens tonight?", "AC yen 28 la irukku?"]) expect(isHinglish(q)).toBe(false);
    for (const q of ["Set the AC to 26 please", "What is on tonight?"]) expect(isEnglish(q)).toBe(true);
    for (const q of ["Okay, AC ko 5 degree pe karo", "AC yen 28 la irukku?", "AC ko 26 pe set kar do"]) expect(isEnglish(q)).toBe(false);
  });
});
