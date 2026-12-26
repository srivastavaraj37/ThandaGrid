// The Live page keeps this open while homes can still answer. It comes back as soon as one does, and the answer is saved.
import { gate, reply } from "@/lib/server/discom";
import { hearAnswer, saveEventOnce } from "@/lib/server/answers";
import { feedersLive, waitingPucks } from "@/lib/server/discom-live";
import { rateLimited } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const LISTEN_MS = 50_000;

export async function GET(req: Request) {
  if (rateLimited(req, "discom-answers", 20, 60_000)) return reply({ error: "slow-down" }, 429);
  const user = await gate(req);
  if (user instanceof Response) return user;
  try {
    const heard = await hearAnswer(waitingPucks(await feedersLive()), LISTEN_MS, req.signal);
    if (heard) {
      await saveEventOnce({ device_id: heard.puck, ts: new Date(heard.ts * 1000).toISOString(), type: "EVENT_REPLY", detail: heard.detail });
    }
    return reply({ heard: !!heard });
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
