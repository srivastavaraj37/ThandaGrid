import { describe, expect, it, vi } from "vitest";
import { dayStart, hourUnits, ownSavings, OWN_NIGHTS, type AcHour } from "../../family-app/src/lib/ownSavings";
vi.mock("server-only", () => ({}));
import { acMinute, acRows } from "./server/homes";

/** an hour the AC ran at `set` in a home that sets `usual` */
const hour = (at: Date, set: number, usual: number, min = 60): AcHour => {
  const m = acMinute({ acOn: true, setC: set, usual, mode: "NORMAL" })!;
  return { at: at.getTime(), min, onI: m.onI * min, onF: m.onF * min, saveI: m.saveI * min, saveF: m.saveF * min };
};
const nights = (n: number, year: number, month: number, day: number, set: number) =>
  Array.from({ length: n }, (_, d) => Array.from({ length: 8 }, (_, h) => hour(new Date(year, month, day + d, 22 + h), set, 24))).flat();

describe("one minute of the AC", () => {
  it("counts a saving only for what the puck chose", () => {
    expect(acMinute({ acOn: true, setC: 26, usual: 24, mode: "NORMAL" })!.saveI).toBeCloseTo(1 - 0.92 ** 2);
    expect(acMinute({ acOn: true, setC: 26, usual: 24, mode: "USER_HOLD" })!.saveI).toBe(0);
    expect(acMinute({ acOn: true, setC: 18, usual: 24, mode: "COOL_FAST" })!.saveI).toBe(0);
    expect(acMinute({ acOn: true, setC: 23, usual: 24, mode: "NORMAL" })!.saveI).toBeLessThan(0); // cooler than usual costs, and says so
    expect(acMinute({ acOn: true, setC: 26, mode: "NORMAL" })!.saveI).toBe(0); // usual setting not known yet
  });
  it("counts nothing when the AC is off, in a test or in a demo", () => {
    expect(acMinute({ acOn: false, setC: 26 })).toBeNull();
    expect(acMinute({ acOn: true, setC: 26, test: true })).toBeNull();
    expect(acMinute({ acOn: true, setC: 26, demo: true })).toBeNull();
  });
});

describe("the family's own saving", () => {
  const now = new Date(2027, 4, 20, 9, 0).getTime();
  it("a hot night 2 degrees up saves about 1 unit on an inverter AC", () => {
    const s = ownSavings(nights(1, 2027, 4, 19, 26), now, { kind: "inverter", age: 1 });
    expect(s.day.hours).toBe(8);
    expect(s.day.units).toBeGreaterThan(0.8);
    expect(s.day.units).toBeLessThan(1.1);
    expect(s.day.units).toBeCloseTo(s.week.units);
  });
  it("one night stays in one day, from 7 to 7", () => {
    expect(dayStart(new Date(2027, 4, 20, 3).getTime())).toBe(new Date(2027, 4, 19, 7).getTime());
    const s = ownSavings(nights(1, 2027, 4, 19, 26), now);
    expect(s.week.points.filter((p) => p.hours > 0)).toHaveLength(1);
    expect(s.week.points[5].hours).toBe(8);
  });
  it("a non-inverter AC saves less than half of that; an older AC uses more", () => {
    const h = hour(new Date(2027, 4, 19, 23), 26, 24);
    expect(hourUnits(h, { kind: "fixed" }).saved).toBeLessThan(hourUnits(h, { kind: "inverter" }).saved * 0.6);
    expect(hourUnits(h, { kind: "inverter", age: 10 }).used).toBeGreaterThan(hourUnits(h, { kind: "inverter", age: 1 }).used * 1.1);
  });
  it("without any night: nothing today, and the summer of a typical home", () => {
    const s = ownSavings([], new Date(2027, 0, 2, 12).getTime(), { kind: "inverter", age: 1 });
    expect([s.day.rs, s.week.rs, s.nights]).toEqual([0, 0, 0]);
    expect(s.summer.units).toBeGreaterThan(45);
    expect(s.summer.units).toBeLessThan(65); // about 54 units in the ML document
    expect(s.summer.points[0].at).toBe(new Date(2027, 3, 1).getTime());
  });
  it("after 5 nights the summer follows this home's own habits", () => {
    const jan = new Date(2027, 0, 20, 12).getTime();
    const typical = ownSavings([], jan).summer.units;
    expect(ownSavings(nights(OWN_NIGHTS - 1, 2027, 0, 10, 27), jan).summer.units).toBeCloseTo(typical);
    expect(ownSavings(nights(OWN_NIGHTS, 2027, 0, 10, 27), jan).summer.units).toBeGreaterThan(typical * 2);
    expect(ownSavings(nights(OWN_NIGHTS, 2027, 0, 10, 24), jan).summer.units).toBeCloseTo(0);
  });
  it("in the middle of the summer: counted days stay as they were, only the rest is expected", () => {
    const s = ownSavings(nights(19, 2027, 4, 1, 26), now, { kind: "inverter", age: 1 });
    const may = nights(19, 2027, 4, 1, 26).reduce((t, x) => t + hourUnits(x, { kind: "inverter", age: 1 }).saved, 0);
    expect(s.summer.points[1].units).toBeGreaterThan(may);
    expect(s.summer.points[1].units).toBeLessThan(may * 1.9);
  });
});

describe("the AC the family told about", () => {
  it("keeps only what is a real answer", () => {
    expect(acRows({ devices: [{ id: "TGPUCK-01", ac: { brand: "Samsung", kind: "inverter", age: 3 } }, { id: "tgpuck-01-r1", puckId: "tgpuck-01", puckRoom: 1, ac: { brand: "<b>", kind: "x", age: 900 } }, { id: "a b", ac: {} }, { id: "other" }] })).toEqual([
      { device_id: "tgpuck-01", room: 0, brand: "Samsung", kind: "inverter", age: 3 },
      { device_id: "tgpuck-01", room: 1, brand: null, kind: null, age: null },
    ]);
    expect(acRows(null)).toEqual([]);
  });
});
