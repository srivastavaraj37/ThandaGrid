import { describe, expect, it } from "vitest";
import { Controller, helpSetFor, Mode, peakSetFor, spreadSlotFor } from "./tg-logic";
import trace from "./__fixtures__/cpp_trace.json";

// The rules themselves are tested in firmware/test_logic.cpp. Here the port must give the same answer as the real
// C++ code for every minute of a trace it made (firmware/tools/dump_trace.cpp): four homes, 5 PM to 8 AM, with grid
// help, learned preferences, taps, 16 C presses, "+" on the remote and the AC switched off.
describe("TypeScript port matches the puck's C++ exactly", () => {
  it("spread slots for device IDs 1 to 500", () => {
    expect(Array.from({ length: 500 }, (_, i) => spreadSlotFor(i + 1))).toEqual(trace.slots);
  });
  const seen = new Set<number>();
  for (const t of trace.traces) {
    it(`device ${t.id}: 900 minutes, every output identical`, () => {
      const k = new Controller(t.id);
      t.steps.forEach((s, i) => {
        const [c, rh, on, user, ev, m, pref, nudge, remote, ...want] = s;
        const o = k.step(
          { roomC: c, roomRH: rh, acWanted: on === 1, userSet: user, eventSignal: ev === 1, minuteOfDay: m, prefOffset: pref, nudge, fromRemote: remote === 1 },
          i % 97 === 50,
        );
        seen.add(o.mode);
        expect([+o.acOn, o.setC, o.fanSpeed, +o.sendIr, o.mode, k.lessonC(), k.planSet() + 100 * +k.nudgeOver()], `minute ${i}`).toEqual(want);
      });
    });
  }
  it("the trace covers every mode the puck uses", () => {
    expect([...seen].sort()).toEqual([Mode.OFF, Mode.NORMAL, Mode.PEAK, Mode.EVENT, Mode.COMFORT_GUARD, Mode.USER_HOLD, Mode.COOL_FAST]);
  });
});

describe("taps and limits", () => {
  it("peak and grid help settings for a family's own temperature", () => {
    expect([20, 22, 24, 25, 26, 28].map(peakSetFor)).toEqual([22, 24, 26, 26, 26, 28]);
    expect([20, 22, 24, 25, 26, 27, 28].map(helpSetFor)).toEqual([23, 25, 27, 27, 27, 27, 28]);
  });
  it("Too warm in the peak: 1 C now and learned; Too cold after 16 C: back to their temperature (same as the C++ tests)", () => {
    const step = (k: Controller, roomC: number, m: number, userSet = -1, nudge = 0) =>
      k.step({ roomC, roomRH: 50, acWanted: true, userSet, eventSignal: false, minuteOfDay: m % 1440, nudge });
    const k = new Controller(1);
    for (let m = 0; m < 10; m++) step(k, 25.5, 20 * 60 + m);
    const t = k.tap(-1, 0, 0, -1);
    expect(t.wanted).toBe(23);
    expect(step(k, 25.5, 20 * 60 + 10, -1, t.nudge).setC).toBe(25);
    const j = new Controller(1);
    step(j, 30, 24 * 60 + 30, 16);
    expect(j.tap(-1, 0, 0, -1)).toEqual({ nudge: 0, wanted: -1 });
    const u = j.tap(1, 0, 0, -1);
    expect(u.wanted).toBe(-1);
    expect(step(j, 27, 24 * 60 + 31, -1, u.nudge).setC).toBe(24);
  });
});
