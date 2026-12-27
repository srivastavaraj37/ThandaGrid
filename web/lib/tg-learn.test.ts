import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ComfortLearner } from "./tg-learn";
import { Controller, Mode } from "./tg-logic";

// Mirrors firmware/test_learn.cpp.
describe("personal comfort learning (port of tg_learn.h)", () => {
  it("no examples: the 24 C start", () => expect(new ComfortLearner().offset(27, 60, 20 * 60)).toBe(0));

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

  it("a new family that likes it cooler: one choice, and the puck holds it by itself (same as the C++ test)", () => {
    const L = new ComfortLearner();
    const k = new Controller(1);
    const minute = (m: number, user = -1) => {
      const t = m % 1440;
      const o = k.step({ roomC: 24.5, roomRH: 50, acWanted: true, userSet: user, eventSignal: false, minuteOfDay: t, prefOffset: L.offset(24.5, 50, t) });
      if (k.lessonC() >= 0) L.learn(24.5, 50, t, k.lessonC() - k.baseSet());
      return o;
    };
    expect(minute(14 * 60).setC).toBe(24);
    minute(14 * 60 + 1, 21);
    let o = minute(14 * 60 + 2);
    for (let m = 3; m < 130; m++) o = minute(14 * 60 + m);
    expect(o.mode).not.toBe(Mode.USER_HOLD);
    expect(o.setC).toBe(21);
    for (let m = 0; m < 20; m++) o = minute(20 * 60 + m);
    expect(o.setC).toBe(23);
  });

  it("the family app uses an exact copy", () => {
    const norm = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
    for (const f of ["tg-learn.ts", "tg-logic.ts"]) expect(norm(join(__dirname, "../../family-app/src/lib", f))).toBe(norm(join(__dirname, f)));
  });
});
