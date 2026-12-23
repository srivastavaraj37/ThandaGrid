import { describe, expect, it } from "vitest";
import { Controller, Mode, type Outputs, spreadSlotFor } from "./tg-logic";
import trace from "./__fixtures__/cpp_trace.json";

const inp = (c: number, rh: number, minute: number, event = false, on = true, userSet = -1) => ({
  roomC: c,
  roomRH: rh,
  acWanted: on,
  userSet,
  eventSignal: event,
  minuteOfDay: minute,
});

// run the controller minute by minute and return the last output (same as runTo in test_logic.cpp)
function runTo(k: Controller, from: number, to: number, c: number, rh: number, event = false): Outputs {
  let o = {} as Outputs;
  for (let m = from; m < to; m++) o = k.step(inp(c, rh, m, event));
  return o;
}

// Mirrors the 14 tests in firmware/test_logic.cpp, same order and wording.
describe("comfort rules (mirror of firmware/test_logic.cpp)", () => {
  it("10 PM, dry room: 28 C with fan", () => {
    const o = runTo(new Controller(1), 22 * 60, 22 * 60 + 10, 27.2, 50);
    expect(o.acOn && o.setC === 28 && o.fanSpeed >= 1).toBe(true);
  });
  it("1 AM: back to 27 C with fan", () => {
    const o = runTo(new Controller(1), 60, 70, 26.8, 50);
    expect(o.setC === 27 && o.mode === Mode.NORMAL).toBe(true);
  });
  it("humid room (80%): goes 1 C lower", () => {
    const o = runTo(new Controller(1), 60, 70, 26.8, 80);
    expect(o.setC).toBe(26);
  });
  it("5:40 PM hot room: pre cool to 25 C", () => {
    const o = runTo(new Controller(1), 17 * 60 + 35, 17 * 60 + 45, 31.0, 50);
    expect(o.mode === Mode.PRE_COOL && o.setC === 25).toBe(true);
  });
  it("DISCOM event: 28 C, only the fan goes up, AC never above 28 C", () => {
    const o = runTo(new Controller(1), 20 * 60, 20 * 60 + 10, 27.5, 50, true);
    expect(o.mode === Mode.EVENT && o.setC === 28 && o.fanSpeed === 2).toBe(true);
  });
  it("DISCOM event 6:45 PM, room 28 C: 28 C wins over pre cool", () => {
    const o = runTo(new Controller(1), 18 * 60 + 30, 18 * 60 + 45, 28.0, 50, true);
    expect(o.mode === Mode.EVENT && o.setC === 28).toBe(true);
  });
  it("DISCOM event 6:45 PM, room stuck at 31 C: comfort still wins", () => {
    const o = runTo(new Controller(1), 18 * 60 + 30, 18 * 60 + 45, 31.0, 50, true);
    expect(o.mode !== Mode.EVENT && o.setC <= 26).toBe(true);
  });
  it("DISCOM event before 6:30 PM: normal pre cool", () => {
    expect(runTo(new Controller(1), 18 * 60, 18 * 60 + 25, 31.0, 50, true).mode).toBe(Mode.PRE_COOL);
  });
  it("DISCOM event 11:50 PM: still 28 C (window to midnight)", () => {
    const o = runTo(new Controller(1), 23 * 60, 23 * 60 + 50, 27.0, 50, true);
    expect(o.mode === Mode.EVENT && o.setC === 28).toBe(true);
  });
  it("DISCOM event: every home back to 27 C by 12:50 AM", () => {
    const k = new Controller(1);
    let o = k.step(inp(27, 50, 23 * 60, true));
    for (let m = 23 * 60 + 1; m < 24 * 60 + 50; m++) o = k.step(inp(27, 50, m % 1440, true));
    expect(o.mode === Mode.NORMAL && o.setC === 27).toBe(true);
  });
  it("DISCOM event ends at midnight plus each home's own spread slot", () => {
    for (let id = 1; id <= 200; id++) {
      const k = new Controller(id);
      let end = -1;
      for (let m = 23 * 60; m < 24 * 60 + 60; m++) if (k.step(inp(27, 50, m % 1440, true)).mode === Mode.EVENT) end = m;
      expect(end, `device ${id}`).toBe(24 * 60 + k.spreadSlot() - 1);
    }
  });
  it("DISCOM signal at 2 PM: outside the window, no effect", () => {
    expect(runTo(new Controller(1), 14 * 60, 14 * 60 + 10, 27.0, 50, true).mode).toBe(Mode.NORMAL);
  });
  it("DISCOM event, room stuck at 29 C: comfort guard still wins", () => {
    const o = runTo(new Controller(1), 21 * 60, 21 * 60 + 15, 29.2, 50, true);
    expect(o.mode === Mode.COMFORT_GUARD && o.setC === 26).toBe(true);
  });
  it("DISCOM event, family presses 23 C: their choice still wins", () => {
    const k = new Controller(1);
    runTo(k, 20 * 60, 20 * 60 + 10, 27.5, 50, true);
    const o = k.step(inp(27.5, 50, 20 * 60 + 10, true, true, 23));
    expect(o.mode === Mode.USER_HOLD && o.setC === 23).toBe(true);
  });
  it("room stuck at 29 C for 10+ min: comfort wins over grid", () => {
    const o = runTo(new Controller(1), 21 * 60, 21 * 60 + 15, 29.2, 50);
    expect(o.mode === Mode.COMFORT_GUARD && o.setC === 26).toBe(true);
  });
  describe("family uses their own remote", () => {
    const k = new Controller(1);
    runTo(k, 20 * 60, 20 * 60 + 10, 27.5, 50);
    const pressed = k.step(inp(27.5, 50, 20 * 60 + 10, false, true, 22));
    const after90 = runTo(k, 20 * 60 + 11, 21 * 60 + 50, 24.0, 50);
    const after120 = runTo(k, 21 * 60 + 50, 22 * 60 + 30, 24.0, 50);
    it("family presses 22 C on their remote: respected", () => {
      expect(pressed.mode === Mode.USER_HOLD && pressed.setC === 22).toBe(true);
    });
    it("their setting still held after 1.5 hours", () => {
      expect(after90.mode).toBe(Mode.USER_HOLD);
    });
    it("after 2 hours ThandaGrid takes over again", () => {
      expect(after120.mode).not.toBe(Mode.USER_HOLD);
    });
  });
  it("family changes their mind a minute later: sent to the AC at once, newest choice wins", () => {
    const k = new Controller(1);
    runTo(k, 20 * 60, 20 * 60 + 10, 27.5, 50);
    k.step(inp(27.5, 50, 20 * 60 + 10, false, true, 22));
    const again = k.step(inp(27.5, 50, 20 * 60 + 11, false, true, 24));
    expect(again.sendIr && again.setC === 24).toBe(true);
    const back = k.step(inp(27.5, 50, 20 * 60 + 12, false, true, 22));
    expect(back.sendIr && back.setC === 22 && back.mode === Mode.USER_HOLD).toBe(true);
  });
  it("family switches AC off: device obeys at once", () => {
    const k = new Controller(1);
    runTo(k, 20 * 60, 20 * 60 + 5, 27.0, 50);
    const o = k.step(inp(27.0, 50, 20 * 60 + 5, false, false));
    expect(!o.acOn && o.sendIr).toBe(true);
  });
  it("no IR spam: at most one command every 5 minutes", () => {
    const k = new Controller(1);
    let sends = 0;
    for (let m = 0; m < 60; m++) if (k.step(inp(m % 2 ? 28.6 : 28.4, 50, 20 * 60 + m)).sendIr) sends++;
    expect(sends).toBeLessThanOrEqual(13);
  });
  it("50 homes get different 11 PM step down times (no rebound)", () => {
    let distinct = 0;
    let last = -1;
    for (let id = 1; id <= 50; id++) {
      const s = new Controller(id).spreadSlot();
      if (s !== last) distinct++;
      last = s;
    }
    expect(distinct).toBeGreaterThanOrEqual(30);
  });
  it("every home leaves peak setting within 45 minutes", () => {
    let maxSlot = 0;
    for (let id = 1; id <= 500; id++) maxSlot = Math.max(maxSlot, new Controller(id).spreadSlot());
    expect(maxSlot).toBeLessThanOrEqual(45);
  });
  it("AC off stays off, no repeated commands", () => {
    const k = new Controller(1);
    runTo(k, 20 * 60, 20 * 60 + 10, 27.0, 50);
    k.step(inp(27.0, 50, 20 * 60 + 10, false, false));
    const o = k.step(inp(27.0, 50, 20 * 60 + 11, false, false));
    expect(!o.acOn && !o.sendIr).toBe(true);
  });
});

// Golden trace produced by the real C++ code (firmware/tools/dump_trace.cpp).
describe("TypeScript port matches C++ output exactly", () => {
  it("spread slots for device IDs 1 to 500", () => {
    const ts = Array.from({ length: 500 }, (_, i) => spreadSlotFor(i + 1));
    expect(ts).toEqual(trace.slots);
  });
  for (const t of trace.traces) {
    it(`device ${t.id}: 540 minutes, every output identical`, () => {
      const k = new Controller(t.id);
      t.steps.forEach((s, i) => {
        const [c, rh, on, user, ev, m, acOn, setC, fan, send, mode] = s;
        const o = k.step(inp(c, rh, m, ev === 1, on === 1, user));
        expect([+o.acOn, o.setC, o.fanSpeed, +o.sendIr, o.mode], `minute ${i}`).toEqual([acOn, setC, fan, send, mode]);
      });
    });
  }
});
