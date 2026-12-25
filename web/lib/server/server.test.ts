import { afterEach, describe, expect, it, vi } from "vitest";
import { generate, geminiModel } from "./gemini";
import { isExpoToken } from "./expoPush";

const answer = (parts: object[]) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts } }] }), { status: 200, headers: { "Content-Type": "application/json" } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Gemini client (Saathi, feeder brief)", () => {
  it("defaults to a current model", () => {
    vi.stubEnv("GEMINI_MODEL", "");
    expect(geminiModel()).toBe("gemini-3.8-flash");
  });

  it("returns only the answer, not the model's thought parts, with low thinking on Gemini 3", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("GEMINI_MODEL", "gemini-3.8-flash");
    const fetchMock = vi.fn(async () => answer([{ text: "thinking about it", thought: true }, { text: "AC 28 par hai." }]));
    vi.stubGlobal("fetch", fetchMock);
    expect(await generate("system", "question")).toBe("AC 28 par hai.");
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
    expect(body.systemInstruction.parts[0].text).toBe("system");
  });

  it("retries once without the thinking setting if the model rejects it", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("GEMINI_MODEL", "gemini-3.8-flash");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("bad thinking level", { status: 400 }))
      .mockResolvedValueOnce(answer([{ text: "ok" }]));
    vi.stubGlobal("fetch", fetchMock);
    expect(await generate("s", "q")).toBe("ok");
    const second = JSON.parse((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string);
    expect(second.generationConfig.thinkingConfig).toBeUndefined();
  });

  it("says which setting to change when the model no longer exists", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("GEMINI_MODEL", "gemini-old");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not found", { status: 404 })));
    await expect(generate("s", "q")).rejects.toThrow(/GEMINI_MODEL/);
  });

  it("refuses to run without a key", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    await expect(generate("s", "q")).rejects.toThrow(/GEMINI_API_KEY/);
  });
});

describe("push tokens", () => {
  it("tells Expo tokens (family app) from FCM tokens (DISCOM app)", () => {
    expect(isExpoToken("ExponentPushToken[abcDEF123]")).toBe(true);
    expect(isExpoToken("ExpoPushToken[abc]")).toBe(true);
    expect(isExpoToken("dQw4w9WgXcQ:APA91bH-fcm-token")).toBe(false);
  });
});

describe("Saathi replies in the family's own language and script", () => {
  it("detects the script of the message", async () => {
    const { scriptOf } = await import("./saathi-style");
    expect(scriptOf("AC 28 pe kyun hai?")).toBe("latin");
    expect(scriptOf("एसी 28 पर क्यों है?")).toBe("devanagari");
    expect(scriptOf("ஏசி ஏன் 28 இல் உள்ளது?")).toBe("tamil");
    expect(scriptOf("28?")).toBe("none");
  });
  it("keeps Devanagari, Tamil script and English letters as the family wrote them", async () => {
    const { replyStyle } = await import("./saathi-style");
    expect(replyStyle("एसी 28 पर क्यों है?", "en")).toMatch(/Devanagari letters only/);
    expect(replyStyle("ஏசி ஏன் 28?", "en")).toMatch(/Tamil letters only/);
    const latin = replyStyle("AC 28 pe kyun hai?", "hi");
    expect(latin).toMatch(/Hinglish using English letters/);
    expect(replyStyle("AC yen 28 la irukku?", "hi")).toMatch(/Tanglish using English letters/);
    expect(replyStyle("28?", "ta")).toMatch(/Tamil/);
  });
});

describe("family phone sign-in (Twilio Verify + Firebase custom token)", () => {
  it("accepts Indian mobile numbers only", async () => {
    const { isIndianMobile } = await import("./phoneOtp");
    expect(isIndianMobile("+919876543210")).toBe(true);
    expect(isIndianMobile("+915876543210")).toBe(false);
    expect(isIndianMobile("+14155550100")).toBe(false);
    expect(isIndianMobile("9876543210")).toBe(false);
  });
  it("signs a Firebase custom token for the uid with the service account key", async () => {
    const { generateKeyPairSync, createVerify } = await import("node:crypto");
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const before = process.env.FIREBASE_SERVICE_ACCOUNT;
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: "p", client_email: "sa@p.iam.gserviceaccount.com", private_key: pem });
    try {
      const { customToken } = await import("./phoneOtp");
      const [h, p, s] = customToken("uid-1").split(".");
      const claims = JSON.parse(Buffer.from(p, "base64url").toString());
      expect(JSON.parse(Buffer.from(h, "base64url").toString()).alg).toBe("RS256");
      expect(claims).toMatchObject({ uid: "uid-1", iss: "sa@p.iam.gserviceaccount.com", sub: "sa@p.iam.gserviceaccount.com" });
      expect(claims.aud).toContain("identitytoolkit");
      expect(claims.exp - claims.iat).toBe(3600);
      expect(createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, s, "base64url")).toBe(true);
    } finally {
      if (before === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT;
      else process.env.FIREBASE_SERVICE_ACCOUNT = before;
    }
  });
});
