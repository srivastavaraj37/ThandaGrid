import { describe, expect, it } from "vitest";
import { supersedes } from "../../family-app/src/lib/commandRetry";
import { timerRows, timersAt, timersOf, timerTimes, withTimers } from "../../family-app/src/lib/timers";

const at = (day: number, h: number, m = 0) => new Date(2027, 0, day, h, m).getTime();
const range = [{ on: true, at: "05:00" }, { on: false, at: "07:00" }];

describe("the family's timers", () => {
  it("on from 5 to 7: both belong together, whatever the time is now", () => {
    const both = (day: number) => [{ at: at(day, 5), on: true }, { at: at(day, 7), on: false }];
    expect(timerTimes(range, new Date(2027, 0, 1, 16, 30, 40))).toEqual(both(2));
    expect(timerTimes(range, new Date(2027, 0, 1, 4, 59, 59))).toEqual(both(1));
    expect(timerTimes(range, new Date(2027, 0, 1, 6, 0, 0))).toEqual(both(2)); // in the middle: both tomorrow
    expect(timerTimes([{ on: true, at: "22:00" }, { on: false, at: "05:00" }], new Date(2027, 0, 1, 16, 0))).toEqual([{ at: at(1, 22), on: true }, { at: at(2, 5), on: false }]);
  });
  it("off tonight and on in the morning stay as they are; minutes count from now", () => {
    expect(timerTimes([{ on: false, at: "23:00" }, { on: true, at: "05:00" }], new Date(2027, 0, 1, 16, 0))).toEqual([{ at: at(1, 23), on: false }, { at: at(2, 5), on: true }]);
    expect(timerTimes([{ on: false, inMinutes: 30 }], new Date(2027, 0, 1, 16, 0, 20))).toEqual([{ at: at(1, 16, 30), on: false }]);
  });
  it("adds to the ones already set, up to 8, and the same time is the newer choice", () => {
    const one = [{ at: 10, on: true }];
    expect(withTimers(one, [{ at: 5, on: false }])).toEqual([{ at: 5, on: false }, { at: 10, on: true }]);
    expect(withTimers(one, [{ at: 10, on: false }])).toEqual([{ at: 10, on: false }]);
    const seven = Array.from({ length: 7 }, (_, i) => ({ at: i + 1, on: true }));
    expect(withTimers(seven, [{ at: 20, on: true }])).toHaveLength(8);
    expect(withTimers(seven, [{ at: 20, on: true }, { at: 21, on: false }])).toBeNull();
  });
  it("shows an on and its off as one line", () => {
    expect(timerRows([{ at: 1, on: true }, { at: 2, on: false }, { at: 3, on: false }, { at: 4, on: true }, { at: 5, on: true }])).toEqual([{ on: 1, off: 2 }, { off: 3 }, { on: 4 }, { on: 5 }]);
    const now = at(1, 12);
    expect(timersOf({ timers: [{ at: now + 2e5, on: false }, { at: now + 1e5, on: true }, { at: now - 1e6, on: true }] }, now).map((x) => x.on)).toEqual([true, false]);
    expect(timersOf({ timerAt: now + 1e5, timerOn: false }, now)).toEqual([{ at: now + 1e5, on: false }]); // an older puck
    expect(timersOf({}, now)).toEqual([]);
  });
  it("taking off the 5 o'clock one takes its off at 7 with it", () => {
    const list = [{ at: at(1, 21), on: true }, { at: at(1, 23), on: false }, { at: at(2, 5), on: true }, { at: at(2, 7), on: false }];
    expect(timersAt(list, ["05:00"])).toEqual(list.slice(2));
    expect(timersAt(list, ["21:00", "23:00"])).toEqual(list.slice(0, 2));
    expect(timersAt(list, ["03:00"])).toEqual([]);
  });
  it("a second timer does not stop the first from being sent again; removing all does", () => {
    expect(supersedes({ type: "TIMER" }, "TIMER")).toBe(false);
    expect(supersedes({ type: "TIMER_CANCEL" }, "TIMER")).toBe(true);
    expect(supersedes({ type: "TIMER_CANCEL", at: [5] }, "TIMER")).toBe(false);
    expect(supersedes({ type: "TIMER_CANCEL", at: [5] }, "TIMER_CANCEL")).toBe(false);
  });
});
