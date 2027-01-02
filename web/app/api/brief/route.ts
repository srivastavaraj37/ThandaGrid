// AI feeder brief for the DISCOM: a plain-English summary generated ONLY from the numbers on screen.

import { generate, geminiConfigured, unknownNumbers } from "@/lib/server/gemini";
import { gate } from "@/lib/server/discom";
import { json, preflight, rateLimited, readJson } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!geminiConfigured()) return json(req, { error: "not-configured" }, 503);
  if (rateLimited(req, "brief", 10, 60_000)) return json(req, { error: "Too many requests, please wait a minute." }, 429);

  const user = await gate(req);
  if (user instanceof Response) return user;

  let body: { numbers?: Record<string, unknown> };
  try {
    body = await readJson(req, 20_000);
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  const numbers = JSON.stringify(body.numbers ?? {}, null, 1).slice(0, 4000);

  const system = `You write a short feeder brief for an engineer at an Indian electricity distribution company (DISCOM).
Write 4 to 6 plain sentences, about 110 words, no markdown, no bullet points.
Use ONLY the numbers in the JSON below, with their units. Do not add, estimate or calculate any other number. Do not round differently.
Say clearly that the fleet figures are from a simulation. Mention the evening peak with and without ThandaGrid, the transformer loading, any DISCOM help event, homes that opted out, and whether the 11 PM return was spread.
End with one practical recommendation that follows directly from these numbers.`;

  try {
    const text = await generate(system, `Numbers on screen:\n${numbers}`, { maxTokens: 400, temperature: 0.2 });
    return json(req, { text, unverified: unknownNumbers(text, numbers) });
  } catch (err) {
    return json(req, { error: (err as Error).message.slice(0, 200) }, 502);
  }
}

export const OPTIONS = preflight;
