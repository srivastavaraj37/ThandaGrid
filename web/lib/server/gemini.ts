// Gemini, server side only. The key is read from GEMINI_API_KEY and never sent to the browser.
// Model: GEMINI_MODEL (default gemini-3.8-flash; gemini-2.5-flash was deprecated in December 2026).

export const geminiConfigured = () => !!process.env.GEMINI_API_KEY;
export const geminiModel = () => process.env.GEMINI_MODEL || "gemini-3.8-flash";

/** Short factual answers need little thinking: low on Gemini 3.x, none on 2.5 models. */
function thinkingFor(model: string): Record<string, unknown> | undefined {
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
  });
}

export async function generate(
  system: string,
  user: string,
  opts: { maxTokens?: number; temperature?: number; schema?: object } = {},
) {
  if (!geminiConfigured()) throw new GeminiError("GEMINI_API_KEY is not set", 503);
  const model = geminiModel();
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

  let res = await call(model, { ...base, generationConfig: thinking ? { ...generationConfig, thinkingConfig: thinking } : generationConfig });
  // A model that does not accept this thinking setting: try once more without it.
  if (res.status === 400 && thinking) res = await call(model, { ...base, generationConfig });
  if (res.status === 404) throw new GeminiError(`Gemini model "${model}" was not found: set GEMINI_MODEL to a current model`, 502);
  if (!res.ok) throw new GeminiError(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status === 429 ? 429 : 502);

  const data = await res.json();
  const parts: { text?: string; thought?: boolean }[] = data?.candidates?.[0]?.content?.parts ?? [];
  // Gemini 3 can return its reasoning as separate "thought" parts: only the answer is shown.
  const text = parts
    .filter((p) => !p.thought)
    .map((p) => p.text || "")
    .join("")
    .trim();
  if (!text) throw new GeminiError("Gemini returned an empty answer", 502);
  return text;
}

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
