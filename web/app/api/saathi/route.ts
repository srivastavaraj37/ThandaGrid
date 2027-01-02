// Saathi: the family assistant. Answers only from this home's current state and the comfort rules.

import { COMFORT_RULES } from "@/lib/rules-text";
import { FAST_MODEL, generate, geminiConfigured, unknownNumbers } from "@/lib/server/gemini";
import { json, preflight, rateLimited, readJson } from "@/lib/server/http";
import { isCompleteReply, parseSaathiReply, retryFailed, SAATHI_ACTIONS_TEXT, SAATHI_SCHEMA, SAATHI_ONE_TIMER_TEXT, SAATHI_SCHEMA_TIMERS, SAATHI_TIMERS_TEXT } from "@/lib/server/saathi-action";
import { replyStyle, SAATHI_PERSONA } from "@/lib/server/saathi-style";

export const runtime = "nodejs";
export const maxDuration = 30; // room for one more try when Gemini fails for a moment
export const dynamic = "force-dynamic";


export async function POST(req: Request) {
  if (!geminiConfigured()) return json(req, { error: "not-configured" }, 503);
  if (rateLimited(req, "saathi", 20, 60_000)) return json(req, { error: "Too many questions, please wait a minute." }, 429);

  let body: { question?: string; lang?: string; facts?: string; actions?: boolean; timers?: boolean; spoken?: boolean; style?: string };
  try {
    body = await readJson(req, 20_000);
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const question = (body.question || "").trim().slice(0, 300);
  const facts = (body.facts || "").slice(0, 2500);
  const lang = ["en", "hi", "ta"].includes(body.lang || "") ? body.lang! : "en";
  if (!question) return json(req, { error: "empty question" }, 400);

  // The newer family app can show an action card (Yes / No); older apps only get an answer.
  const agent = body.actions === true;
  // and a newer one, with a puck that keeps several timers, can set "on from 5 to 7" in one go
  const schema = body.timers === true ? SAATHI_SCHEMA_TIMERS : SAATHI_SCHEMA;
  const system = `${SAATHI_PERSONA}
${replyStyle(question, lang, body.style === "pure" ? "pure" : "mix", facts)}
Use at most ${body.spoken === true ? "2 short sentences (the reply is read aloud, so no symbols or emoji)" : "4 short sentences"} and everyday words, like talking to an elderly parent. No markdown, no lists.
Use ONLY the facts and rules below. Do not invent any number, time or reading. If the answer is not in the facts, say you do not know and suggest tapping "Too warm" on Home if the room is uncomfortable.
Readings marked LIVE come from the real device. Savings marked SIMULATED are model estimates: say "about" or "estimated" when you mention them.
Never give medical, financial or electrical repair advice.

${COMFORT_RULES}
${agent ? `
${SAATHI_ACTIONS_TEXT}
${body.timers === true ? SAATHI_TIMERS_TEXT : SAATHI_ONE_TIMER_TEXT}
` : ""}
FACTS ABOUT THIS HOME RIGHT NOW:
${facts}`;

  try {
    if (!agent) {
      const answer = await generate(system, question, { maxTokens: 1200, temperature: 0.6 });
      return json(req, { answer, unverified: unknownNumbers(answer, facts + COMFORT_RULES) });
    }
    // talking: the family is waiting in silence, so the fast model answers
    const model = body.spoken === true ? FAST_MODEL() : undefined;
    let raw = await generate(system, question, { maxTokens: 1200, temperature: 0.4, schema, model });
    // a reply cut short is asked for once more; if it is still not whole, the family is asked to try again
    if (!isCompleteReply(raw)) raw = await generate(system, question, { maxTokens: 1600, temperature: 0.4, schema });
    const { answer, say, action } = isCompleteReply(raw) ? parseSaathiReply(raw, question) : { ...retryFailed(question), action: null };
    // numbers in the action's own wording (a temperature or time the family asked for) are not unverified
    const known = facts + COMFORT_RULES + " " + question;
    return json(req, { answer, say, action, unverified: unknownNumbers(answer, known) });
  } catch (err) {
    return json(req, { error: (err as Error).message.slice(0, 200) }, 502);
  }
}

export const OPTIONS = preflight;
