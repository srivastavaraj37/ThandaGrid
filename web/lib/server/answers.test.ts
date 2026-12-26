import { describe, expect, it, vi } from "vitest";
import { type AllLive, waitingFor } from "../discom-live";
import { answerIn } from "./answers";
import { waitingPucks } from "./discom-live";

vi.mock("server-only", () => ({}));

const waiting = [{ puck: "tgpuck-01", start: 1000 }];
const topic = "thandagrid/v1/tgpuck-01/event";
const msg = (o: object) => JSON.stringify({ ts: 1003, type: "EVENT_REPLY", detail: "family accepted the DISCOM request", ...o });
const live = (o: object, start = 1000): AllLive => ({ f1: { homes: 1, online: 1, past: [], request: { start, end: start + 9000, running: true, by: null, endedBy: null, yes: 0, no: 0, ...o } } });

describe("a family's answer heard straight from the puck", () => {
  it("is taken for the request that is running", () => {
    expect(answerIn(topic, msg({}), waiting)).toEqual({ puck: "tgpuck-01", ts: 1003, detail: "family accepted the DISCOM request" });
  });
  it("is not taken from another home, another event, an older request or a broken message", () => {
    expect(answerIn("thandagrid/v1/other/event", msg({}), waiting)).toBeNull();
    expect(answerIn(topic, msg({ type: "IR_SENT" }), waiting)).toBeNull();
    expect(answerIn(topic, msg({ ts: 900 }), waiting)).toBeNull();
    expect(answerIn(topic, "{", waiting)).toBeNull();
  });
  it("is waited for only while a home can still answer a fresh request", () => {
    expect(waitingFor(live({}), 1010)).toBe("f1-1000");
    expect(waitingFor(live({ yes: 1 }), 1010)).toBe("");
    expect(waitingFor(live({}), 1000 + 16 * 60)).toBe("");
    expect(waitingFor(null, 1010)).toBe("");
    expect(waitingPucks(live({}))).toHaveLength(1);
    expect(waitingPucks(live({ no: 1 }))).toEqual([]);
  });
});
