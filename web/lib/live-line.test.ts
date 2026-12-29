import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandRetry, GIVE_UP_MS, RESEND_MS, supersedes } from "../../family-app/src/lib/commandRetry";
import { LiveLine, lineTopic, type LineSocket } from "../../family-app/src/lib/liveLine";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const KEY = "000102030405060708090a0b0c0d0e0f";
class FakeSocket implements LineSocket {
  sent: { topic: string; event: string; payload: { event?: string; payload?: unknown } }[] = [];
  closed = false;
  onopen: LineSocket["onopen"] = null;
  onmessage: LineSocket["onmessage"] = null;
  onclose: LineSocket["onclose"] = null;
  onerror: LineSocket["onerror"] = null;
  send(d: string) {
    this.sent.push(JSON.parse(d));
  }
  close() {
    this.closed = true;
  }
  get(topic: string, event: string, payload: unknown) {
    this.onmessage?.({ data: JSON.stringify({ topic, event, payload }) });
  }
}
function setup() {
  const sockets: FakeSocket[] = [];
  const readings: unknown[] = [];
  const ups: boolean[] = [];
  const topic = lineTopic(KEY);
  const line = new LiveLine("https://x.example", "k", topic, { onReading: (r) => readings.push(r), onUp: (u) => ups.push(u) }, () => {
    const s = new FakeSocket();
    sockets.push(s);
    return s;
  });
  line.open();
  return { line, sockets, readings, ups, topic, join: (s: FakeSocket) => (s.onopen?.(), s.get(topic, "phx_reply", { status: "ok" })) };
}

describe("the live line over port 443", () => {
  it("names the channel from the pairing key, without showing the key", () => {
    expect(lineTopic(KEY)).toMatch(/^realtime:tg-[0-9a-f]{32}$/);
    expect(lineTopic(KEY)).not.toContain(KEY);
    expect(lineTopic(KEY)).not.toBe(lineTopic("ff" + KEY.slice(2)));
  });
  it("sends only after it has joined, and hands over readings", () => {
    const t = setup();
    expect(t.line.command('{"c":"a","s":"b"}')).toBe(false);
    t.join(t.sockets[0]);
    expect(t.ups).toEqual([true]);
    expect(t.line.command('{"c":"a","s":"b"}')).toBe(true);
    expect(t.sockets[0].sent.at(-1)?.payload).toMatchObject({ event: "cmd", payload: { c: "a", s: "b" } });
    t.sockets[0].get(t.topic, "broadcast", { event: "telemetry", payload: { roomC: 25 } });
    t.sockets[0].get("realtime:other", "broadcast", { event: "telemetry", payload: { roomC: 99 } });
    expect(t.readings).toEqual([{ roomC: 25 }]);
  });
  it("tries again when a new connection hangs without an answer", () => {
    const t = setup();
    vi.advanceTimersByTime(5000);
    expect(t.sockets[0].closed).toBe(true);
    vi.advanceTimersByTime(500);
    expect(t.sockets).toHaveLength(2);
    t.join(t.sockets[1]);
    vi.advanceTimersByTime(20_000);
    expect(t.sockets).toHaveLength(2);
  });
  it("comes back by itself after a drop, and stays closed when closed", () => {
    const t = setup();
    t.join(t.sockets[0]);
    t.sockets[0].onclose?.();
    expect(t.ups).toEqual([true, false]);
    vi.advanceTimersByTime(1100);
    expect(t.sockets).toHaveLength(2);
    t.line.close();
    vi.advanceTimersByTime(60_000);
    expect(t.sockets).toHaveLength(2);
    expect(t.sockets[1].closed).toBe(true);
  });
  it("notices a line that is dead without saying so", () => {
    const t = setup();
    t.join(t.sockets[0]);
    vi.advanceTimersByTime(80_000);
    expect(t.sockets.length).toBeGreaterThan(1);
  });
});

describe("a command is repeated until the puck says it carried it out", () => {
  it("stops when it is confirmed", async () => {
    const r = new CommandRetry();
    const again = vi.fn();
    const p = r.wait("a", { type: "SET" }, again);
    vi.advanceTimersByTime(RESEND_MS * 2);
    expect(again).toHaveBeenCalledTimes(2);
    r.confirmed(["x", "a"]);
    expect(await p).toBe(true);
    vi.advanceTimersByTime(GIVE_UP_MS);
    expect(again).toHaveBeenCalledTimes(2);
  });
  it("says so when the puck never got it", async () => {
    const p = new CommandRetry().wait("a", { type: "AC", on: true }, () => undefined);
    vi.advanceTimersByTime(GIVE_UP_MS + RESEND_MS);
    expect(await p).toBe(false);
  });
  it("never repeats an older choice after a newer one", async () => {
    const r = new CommandRetry();
    const old = vi.fn();
    const p = r.wait("a", { type: "SET" }, old);
    void r.wait("b", { type: "SET" }, () => undefined);
    vi.advanceTimersByTime(RESEND_MS * 3);
    expect(old).not.toHaveBeenCalled();
    expect(await p).toBe(true);
    expect(supersedes({ type: "AC", on: false }, "SET")).toBe(true);
    expect(supersedes({ type: "AC", on: true }, "SET")).toBe(false); // the temperature still counts
    expect(supersedes({ type: "FEEDBACK" }, "FEEDBACK")).toBe(false); // each tap counts
    expect(supersedes({ type: "FAN" }, "SET")).toBe(false);
  });
});
