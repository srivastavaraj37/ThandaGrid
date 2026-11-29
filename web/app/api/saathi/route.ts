// Saathi: the family assistant. Answers only from this home's current state and the comfort rules.

import { COMFORT_RULES } from "@/lib/rules-text";
import { generate, geminiConfigured, unknownNumbers } from "@/lib/server/gemini";
import { json, preflight, rateLimited } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LANG: Record<string, string> = {
  en: "simple English",
  hi: "simple Hindi. If the family wrote in Roman letters (Hinglish), answer in Hinglish with Roman letters; if they wrote in Devanagari, answer in Devanagari",
  ta: "simple Tamil in Tamil script",
};

export async function POST(req: Request) {
  if (!geminiConfigured()) return json(req, { error: "not-configured" }, 503);
  if (rateLimited(req, "saathi", 20, 60_000)) return json(req, { error: "Too many questions, please wait a minute." }, 429);

  let body: { question?: string; lang?: string; facts?: string };
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const question = (body.question || "").trim().slice(0, 300);
  const facts = (body.facts || "").slice(0, 2500);
  const lang = LANG[body.lang || "en"] ? body.lang! : "en";
  if (!question) return json(req, { error: "empty question" }, 400);

  const system = `You are Saathi, the helper inside the ThandaGrid app for a family in India.
Answer in ${LANG[lang]}. Use at most 3 short sentences and everyday words, like talking to an elderly parent. No markdown, no lists.
Use ONLY the facts and rules below. Do not invent any number, time or reading. If the answer is not in the facts, say you do not know and suggest pressing "I feel hot" if they are uncomfortable.
Readings marked LIVE come from the real device. Savings marked SIMULATED are model estimates: say "about" or "estimated" when you mention them.
Never give medical, financial or electrical repair advice.

${COMFORT_RULES}

FACTS ABOUT THIS HOME RIGHT NOW:
${facts}`;

  try {
    const answer = await generate(system, question, { maxTokens: 300, temperature: 0.3 });
    return json(req, { answer, unverified: unknownNumbers(answer, facts + COMFORT_RULES) });
  } catch (err) {
    return json(req, { error: (err as Error).message.slice(0, 200) }, 502);
  }
}

export const OPTIONS = preflight;
