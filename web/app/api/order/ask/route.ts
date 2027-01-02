// Questions on the order page, answered by Saathi.
import { geminiConfigured } from "@/lib/server/gemini";
import { reply, sameSite } from "@/lib/server/discom";
import { rateLimited, readText } from "@/lib/server/http";
import { readTalk, shopAnswer } from "@/lib/server/shop-help";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameSite(req)) return reply({ error: "refused" }, 403);
  if (!geminiConfigured()) return reply({ error: "unavailable" }, 503);
  if (rateLimited(req, "ask", 20, 5 * 60_000)) return reply({ error: "slow down" }, 429);
  const raw = await readText(req, 120_000);
  if (raw === null || raw.length > 30_000) return reply({ error: "too long" }, 413);
  let talk: ReturnType<typeof readTalk> = null;
  try {
    talk = readTalk(JSON.parse(raw));
  } catch {}
  if (!talk) return reply({ error: "no question" }, 400);
  try {
    return reply(await shopAnswer(talk));
  } catch (err) {
    console.error("order help:", (err as Error).message.slice(0, 120));
    return reply({ error: "unavailable" }, 502);
  }
}
