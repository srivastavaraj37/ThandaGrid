import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BleLinks, keepListening, LinkClosedError, NotAPuckError, type BleDriver, type LinkMessage, type LinkState } from "../../family-app/src/lib/bleLink";

/** A simulated puck: `deaf` connections accept requests and never answer, as the real one did on 29 Dec 2026. */
function puck(opts: { deaf?: number; refuse?: number; noService?: boolean; hangSubscribe?: boolean; stale?: "deaf" | "no service" } = {}) {
  let connected = false;
  let deafNow = false;
  let remembered = !!opts.stale; // the phone's memory of an older version of the puck
  let sub: { msg: (m: LinkMessage) => void; err: (e: unknown) => void } | null = null;
  const s = { connects: 0, overOpen: 0, disconnects: 0, written: [] as LinkMessage[] };
  const later = (fn: () => void, ms = 20) => setTimeout(fn, ms);
  const driver: BleDriver = {
    isConnected: async () => connected,
    connect: async (_id, _ms, fresh) => {
      if (fresh) remembered = false;
      s.connects++;
      if (connected) s.overOpen++;
      if (s.connects <= (opts.refuse ?? 0)) throw new Error("no connection");
      await new Promise<void>((r) => later(r, 50));
      connected = true;
      deafNow = s.connects <= (opts.deaf ?? 0) || (remembered && opts.stale === "deaf");
    },
    discover: async () => !opts.noService && !(remembered && opts.stale === "no service"),
    subscribe: (_id, msg, err) => {
      const mine = { msg, err };
      sub = mine;
      return { remove: () => { if (sub === mine) sub = null; } };
    },
    write: async (_id, payload) => {
      s.written.push(payload);
      if (deafNow) return new Promise<void>((_, no) => later(() => no(new Error("30 s limit")), 30_000));
      later(() => sub?.msg(payload.type === "status" ? { type: "status", wifi: true } : { type: payload.type, ok: true }));
    },
    disconnect: async () => {
      s.disconnects++;
      connected = false;
      sub = null;
    },
  };
  return { driver, s, drop: () => { connected = false; const was = sub; sub = null; was?.err(new Error("dropped")); }, hear: () => sub?.msg({ type: "ir", proto: "X" }), isOpen: () => connected };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("the Bluetooth link during setup", () => {
  it("connects once when two screens ask, at the same time and later", async () => {
    const p = puck();
    const links = new BleLinks(p.driver);
    const both = Promise.all([links.open("a"), links.open("a")]);
    await vi.advanceTimersByTimeAsync(2000);
    await both;
    await links.open("a");
    expect(p.s.connects).toBe(1);
  });

  it("replaces a connection on which the puck never answers, within 10 seconds and not 30", async () => {
    const p = puck({ deaf: 1 });
    const links = new BleLinks(p.driver);
    let ok = false;
    void links.open("a").then(() => (ok = true));
    await vi.advanceTimersByTimeAsync(4000);
    expect(ok).toBe(false); // never "connected" before the puck answered
    await vi.advanceTimersByTimeAsync(6000);
    expect(ok).toBe(true);
    expect(p.s.connects).toBe(2);
    expect(p.s.overOpen).toBe(0);
  });

  it("closes a connection left open by an earlier setup before connecting", async () => {
    const p = puck();
    await Promise.all([p.driver.connect("a", 1, false), vi.advanceTimersByTimeAsync(100)]);
    const open = new BleLinks(p.driver).open("a");
    await vi.advanceTimersByTimeAsync(3000);
    await open;
    expect(p.s.overOpen).toBe(0);
    expect(p.s.disconnects).toBe(1);
  });

  it("gives up with an error, and leaves nothing connected", async () => {
    const p = puck({ deaf: 9 });
    const open = new BleLinks(p.driver).open("a").catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await open).toBeInstanceOf(Error);
    expect(p.isOpen()).toBe(false);
  });

  it("does not try again on a device that is not a puck", async () => {
    const p = puck({ noService: true });
    const open = new BleLinks(p.driver).open("a").catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await open).toBeInstanceOf(NotAPuckError);
    expect(p.s.connects).toBe(2); // once more without the phone's memory, then it is sure
  });

  it.each(["deaf", "no service"] as const)("reaches a puck that was updated since the phone last saw it (%s)", async (stale) => {
    const p = puck({ stale });
    let ok = false;
    void new BleLinks(p.driver).open("a").then(() => (ok = true));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ok).toBe(true);
    expect(p.s.connects).toBe(2);
  });

  it("lets go of the puck when setup is left, also in the middle of connecting", async () => {
    const p = puck();
    const links = new BleLinks(p.driver);
    const open = links.open("a").catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(20);
    void links.closeAll();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await open).toBeInstanceOf(LinkClosedError);
    expect(p.isOpen()).toBe(false);
    expect(p.s.connects).toBe(1);
  });

  it("proves the link again after a request without an answer", async () => {
    const p = puck();
    const links = new BleLinks(p.driver);
    const first = links.open("a");
    await vi.advanceTimersByTimeAsync(2000);
    await first;
    links.doubt("a");
    const second = links.open("a");
    await vi.advanceTimersByTimeAsync(3000);
    await second;
    expect(p.s.connects).toBe(2);
    expect(p.s.overOpen).toBe(0);
  });
});

describe("teaching the remote while the link drops", () => {
  const session = (p: ReturnType<typeof puck>, giveUpMs?: number) => {
    const links = new BleLinks(p.driver);
    const states: LinkState[] = [];
    const heard: LinkMessage[] = [];
    const stop = new AbortController();
    void keepListening(
      async (onLost) => {
        await links.open("a");
        return links.listen("a", { onMessage: (m) => m.type === "ir" && heard.push(m), onError: onLost });
      },
      stop.signal,
      (s) => states.push(s),
      giveUpMs ? { giveUpMs } : undefined,
    );
    return { links, states, heard, stop };
  };

  it("connects again by itself and hears the next press", async () => {
    const p = puck();
    const t = session(p);
    await vi.advanceTimersByTimeAsync(2000);
    p.hear();
    for (let i = 0; i < 3; i++) {
      p.drop();
      await vi.advanceTimersByTimeAsync(5000);
      p.hear();
    }
    expect(t.states).toEqual(["lost", "back", "lost", "back", "lost", "back"]);
    expect(t.heard).toHaveLength(4); // each press once, none lost, none twice
  });

  it("says so when the puck stays away, instead of waiting for ever", async () => {
    const p = puck();
    const t = session(p, 20_000);
    await vi.advanceTimersByTimeAsync(2000);
    p.driver.connect = async () => { throw new Error("off"); };
    p.drop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.states).toEqual(["lost", "gone"]);
  });

  it("stops trying when teaching is left", async () => {
    const p = puck();
    const t = session(p);
    await vi.advanceTimersByTimeAsync(2000);
    p.drop();
    t.stop.abort();
    const before = p.s.connects;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(p.s.connects).toBe(before);
    expect(t.states).toEqual(["lost"]);
  });
});
