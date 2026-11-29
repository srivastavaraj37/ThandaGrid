// Gemini, server side only. The key is read from GEMINI_API_KEY and never sent to the browser.

export const geminiConfigured = () => !!process.env.GEMINI_API_KEY;

export async function generate(system: string, user: string, opts: { maxTokens?: number; temperature?: number } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: {
        temperature: opts.temperature ?? 0.2,
        maxOutputTokens: opts.maxTokens ?? 400,
        // short factual answers do not need thinking; only 2.5 flash models accept a zero budget
        ...(model.includes("2.5-flash") ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
      },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const text: string = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
  return text.trim();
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
