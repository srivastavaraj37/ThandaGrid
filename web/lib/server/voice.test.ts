import { afterEach, describe, expect, it, vi } from "vitest";
import { audioPieces, cleanVoiceText, speech, VOICES, voiceFor, wavHeader } from "./voice";

const bytes = (s: string) => new TextEncoder().encode(s);
const event = (data: object) => `event: step.delta\ndata: ${JSON.stringify(data)}\n\n`;
const sound = (n: number[]) => event({ delta: { type: "audio", data: Buffer.from(n).toString("base64") } });

describe("Saathi's voice", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("speaks Tamil with a Tamil voice and everything else with the main one", () => {
    expect(voiceFor("ஏசி 26")).toBe(VOICES.tamil);
    for (const t of ["एसी छब्बीस", "The AC is at 26"]) expect(voiceFor(t)).toBe(VOICES.main);
  });

  it("reads only a short plain text", () => {
    expect(cleanVoiceText("  **Haan**,\n AC <laugh> ")).toBe("Haan , AC laugh");
    for (const t of ["", "  ", null, 5, "a".repeat(901)]) expect(cleanVoiceText(t)).toBeNull();
  });

  it("writes a header with the size, or an open end", () => {
    const h = new DataView(wavHeader(1000).buffer);
    expect([h.getUint32(4, true), h.getUint32(24, true), h.getUint32(40, true)]).toEqual([1036, 24000, 1000]);
    expect(new DataView(wavHeader().buffer).getUint32(40, true)).toBe(0xffffffff);
  });

  it("puts the sound together also when the events arrive in torn pieces", async () => {
    const all = bytes(event({ type: "step.start" }) + sound([1, 2, 3, 4]) + sound([5, 6]) + "data: [DONE]");
    const parts = [all.slice(0, 50), all.slice(50, 90), all.slice(90)];
    const out: number[] = [];
    for await (const p of audioPieces({ read: async () => (parts.length ? { done: false, value: parts.shift() } : { done: true }) })) out.push(...p);
    expect(out).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("says at once when Google refuses or sends no sound, so the app can use the phone's voice", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("busy", { status: 429 })));
    await expect(speech("hi")).rejects.toMatchObject({ status: 429 });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("data: [DONE]\n")));
    await expect(speech("hi")).rejects.toMatchObject({ status: 502 });
  });
});
