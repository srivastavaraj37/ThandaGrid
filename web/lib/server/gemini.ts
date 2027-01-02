// Gemini, server side only. The key is read from GEMINI_API_KEY and never sent to the browser.
// Model: GEMINI_MODEL (default gemini-3.8-flash; gemini-2.5-flash was deprecated in December 2026).

export const geminiConfigured = () => !!process.env.GEMINI_API_KEY;
export const geminiModel = () => process.env.GEMINI_MODEL || "gemini-3.8-flash";

/** Small jobs where the family is waiting on the line: rewriting Hinglish, spoken answers. */
export const FAST_MODEL = () => process.env.GEMINI_FAST_MODEL || "gemini-3.5-flash-lite";

/** Short factual answers need little thinking: low on Gemini 3.x, none on 2.5 models. */
function thinkingFor(model: string): Record<string, unknown> | undefined {
  if (model.startsWith("gemini-3") && model.includes("lite")) return { thinkingLevel: "minimal" };
  if (model.startsWith("gemini-3")) return { thinkingLevel: "low" };
  if (model.includes("2.5-flash")) return { thinkingBudget: 0 };
  return undefined;
}

export class GeminiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call(model: string, body: object) {
  return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(13_000), // two tries fit in the 30 seconds a route may take
  });
}

export async function generate(
  system: string,
  user: string,
  opts: { maxTokens?: number; temperature?: number; schema?: object; model?: string } = {},
) {
  if (!geminiConfigured()) throw new GeminiError("GEMINI_API_KEY is not set", 503);
  const model = opts.model ?? geminiModel();
  const base = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
  };
  const generationConfig = {
    temperature: opts.temperature ?? 0.2,
    maxOutputTokens: opts.maxTokens ?? 400,
    // a reply the server checks field by field (Saathi's suggested action)
    ...(opts.schema ? { responseMimeType: "application/json", responseSchema: opts.schema } : {}),
  };
  const thinking = thinkingFor(model);

  let useThinking = !!thinking;
  // Gemini sometimes fails for a moment (busy, a dropped connection, an empty answer): try once more.
  for (let attempt = 1; ; attempt++) {
    const last = attempt >= 2;
    let res: Response;
    try {
      res = await call(model, { ...base, generationConfig: useThinking ? { ...generationConfig, thinkingConfig: thinking } : generationConfig });
      // A model that does not accept this thinking setting: try once more without it.
      if (res.status === 400 && useThinking) {
        useThinking = false;
        res = await call(model, { ...base, generationConfig });
      }
    } catch (err) {
      if (last) throw new GeminiError(`Gemini not reached: ${(err as Error).message}`, 502);
      await pause(700);
      continue;
    }
    if (res.status === 404) throw new GeminiError(`Gemini model "${model}" was not found: set GEMINI_MODEL to a current model`, 502);
    if (!res.ok) {
      const brief = res.status === 429 || res.status >= 500;
      if (brief && !last) {
        await pause(res.status === 429 ? 1500 : 700);
        continue;
      }
      throw new GeminiError(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status === 429 ? 429 : 502);
    }

    const data = await res.json();
    const parts: { text?: string; thought?: boolean }[] = data?.candidates?.[0]?.content?.parts ?? [];
    // Gemini 3 can return its reasoning as separate "thought" parts: only the answer is shown.
    const text = parts
      .filter((p) => !p.thought)
      .map((p) => p.text || "")
      .join("")
      .trim();
    if (text) return text;
    if (last) throw new GeminiError("Gemini returned an empty answer", 502);
    await pause(400);
  }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Numbers in the model's answer that do not appear in the facts we gave it.
 * Used to flag answers that might contain invented figures.
 */
export function unknownNumbers(answer: string, facts: string): string[] {
  const norm = (s: string) => s.replace(/,/g, "");
  const allowed = new Set((norm(facts).match(/\d+(\.\d+)?/g) || []).flatMap((n) => [n, String(Math.round(Number(n))), String(Number(n))]));
  const found = norm(answer).match(/\d+(\.\d+)?/g) || [];
  return [...new Set(found.filter((n) => !allowed.has(n) && !allowed.has(String(Number(n))) && !allowed.has(String(Math.round(Number(n))))))];
}
