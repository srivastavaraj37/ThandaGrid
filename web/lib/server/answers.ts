// Hears a family's answer to a grid help request the moment the puck sends it. The puck saves the answer on the website too,
// but that takes it seconds or more: it has memory for only one secure connection at a time.
import "server-only";
import { type DeviceEvent, topics } from "../contract";
import { serverInsert, serverSelect } from "./supabaseAdmin";

export interface Waiting {
  puck: string;
  /** when the request was sent, unix seconds */
  start: number;
}
export interface PuckAnswer {
  puck: string;
  ts: number;
  detail: string;
}

/** The answer in one MQTT message, or null when it is something else or belongs to an older request. */
export function answerIn(topic: string, body: string, waiting: Waiting[]): PuckAnswer | null {
  const w = waiting.find((x) => topics.event(x.puck) === topic);
  if (!w) return null;
  try {
    const e = JSON.parse(body) as Partial<DeviceEvent>;
    if (e.type !== "EVENT_REPLY" || typeof e.ts !== "number" || typeof e.detail !== "string") return null;
    return e.ts > w.start - 5 ? { puck: w.puck, ts: e.ts, detail: e.detail.slice(0, 200) } : null;
  } catch {
    return null;
  }
}

/** Saves an event of a puck once: the same one can come over MQTT and from the puck itself. */
export async function saveEventOnce(row: { device_id: string; ts: string; type: string; detail: string | null }) {
  const e = encodeURIComponent;
  const same = await serverSelect<{ ts: string }>(`events?select=ts&device_id=eq.${e(row.device_id)}&type=eq.${e(row.type)}&ts=eq.${e(row.ts)}${row.type === "IR_SENT" && row.detail ? `&detail=eq.${e(row.detail)}` : ""}&limit=1`);
  if (!same.length) await serverInsert("events", row);
}

/** Listens until a home answers, `ms` have passed or the page went away. Uses the read-only side of the website's EMQX account. */
export async function hearAnswer(waiting: Waiting[], ms: number, gone: AbortSignal): Promise<PuckAnswer | null> {
  const url = process.env.NEXT_PUBLIC_MQTT_URL;
  const username = process.env.NEXT_PUBLIC_MQTT_USERNAME;
  const password = process.env.NEXT_PUBLIC_MQTT_PASSWORD;
  if (!url || !username || !password || !waiting.length || gone.aborted) return null;
  const mqtt = (await import("mqtt")).default;
  const client = mqtt.connect(url, {
    username,
    password,
    clientId: `tg-hear-${Math.random().toString(16).slice(2, 10)}`,
    reconnectPeriod: 0,
    connectTimeout: 6000,
  });
  try {
    return await new Promise<PuckAnswer | null>((done) => {
      const timer = setTimeout(() => done(null), ms);
      const end = (a: PuckAnswer | null) => {
        clearTimeout(timer);
        done(a);
      };
      gone.addEventListener("abort", () => end(null), { once: true });
      client.on("error", () => end(null));
      client.on("close", () => end(null));
      client.on("connect", () => client.subscribe(waiting.map((w) => topics.event(w.puck)), { qos: 1 }));
      client.on("message", (topic, body) => {
        const a = answerIn(topic, body.toString(), waiting);
        if (a) end(a);
      });
    });
  } finally {
    client.end(true);
  }
}
