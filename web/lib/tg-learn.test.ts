import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ComfortLearner } from "./tg-learn";
import { Controller, type Inputs } from "./tg-logic";

// Mirrors firmware/test_learn.cpp.
describe("personal comfort learning (port of tg_learn.h)", () => {
  it("no examples: plan as it is", () => expect(new ComfortLearner().offset(27, 60, 20 * 60)).toBe(0));

  it("one choice already counts most of the way, repeats move further, never past the choice", () => {
    const L = new ComfortLearner();
    L.learn(28, 60, 21 * 60, -2);
    const one = L.predict(28, 60, 21 * 60);
    L.learn(28, 60, 21 * 60, -2);
    L.learn(28, 60, 21 * 60, -2);
    const three = L.predict(28, 60, 21 * 60);
    expect(one).toBeLessThan(0);
    expect(one).toBeGreaterThan(-2);
    expect(one).toBeLessThanOrEqual(-1.5); // learns fast: one tap is felt at once
    expect(three).toBeLessThan(one);
    expect(three).toBeGreaterThanOrEqual(-2.05);
    expect(L.offset(28, 60, 21 * 60)).toBeLessThanOrEqual(-1);
  });

  it("learns cooler when humid, plan when dry", () => {
    const L = new ComfortLearner();
    for (let i = 0; i < 12; i++) {
      L.learn(28, 80, 21 * 60, -2);
      L.learn(28, 45, 21 * 60, 0);
    }
    expect(L.offset(28, 80, 21 * 60)).toBeLessThanOrEqual(-1);
    expect(L.offset(28, 45, 21 * 60)).toBe(0);
  });

  it("learns day and evening apart", () => {
    const L = new ComfortLearner();
    for (let i = 0; i < 12; i++) {
      L.learn(26, 60, 13 * 60, 1);
      L.learn(26, 60, 21 * 60, -1);
    }
    expect(L.offset(26, 60, 13 * 60)).toBe(1);
    expect(L.offset(26, 60, 21 * 60)).toBe(-1);
  });

  it("follows a family that changed its mind", () => {
    const L = new ComfortLearner();
    for (let i = 0; i < 15; i++) L.learn(27, 60, 21 * 60, -2);
    for (let i = 0; i < 25; i++) L.learn(27, 60, 21 * 60, 0);
    expect(L.offset(27, 60, 21 * 60)).toBe(0);
  });

  const run = (pref: number, minute: number, room: number, event: boolean) => {
    const k = new Controller(1);
    let o = k.step({ roomC: room, roomRH: 50, acWanted: true, userSet: -1, eventSignal: event, minuteOfDay: minute, prefOffset: pref } as Inputs);
    for (let m = 1; m < 30; m++)
      o = k.step({ roomC: room, roomRH: 50, acWanted: true, userSet: -1, eventSignal: event, minuteOfDay: minute + m, prefOffset: pref });
    return o.setC;
  };
  it("limits per mode match the firmware", () => {
    expect(run(-4, 13 * 60, 26, false)).toBe(23);
    expect(run(3, 13 * 60, 26, false)).toBe(30);
    expect(run(-6, 13 * 60, 26, false)).toBe(23);
    expect(run(6, 13 * 60, 26, false)).toBe(30);
    expect(run(-2, 20 * 60, 26, false)).toBe(27);
    expect(run(3, 20 * 60, 26, false)).toBe(30);
    expect(run(-2, 20 * 60, 26, true)).toBe(27);
    expect(run(3, 20 * 60, 26, true)).toBe(30);
    expect(run(2, 17 * 60 + 40, 28, false)).toBe(25);
    expect(run(0, 20 * 60, 26, false)).toBe(28);
  });

  it("the family app uses an exact copy", () => {
    const norm = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
    expect(norm(join(__dirname, "../../family-app/src/lib/tg-learn.ts"))).toBe(norm(join(__dirname, "tg-learn.ts")));
  });
});
