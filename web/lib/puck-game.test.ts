import { describe, expect, it } from "vitest";
import { missingFor, PART_IDS, type PartId, seconds, shakeCounter, whyNot } from "./puck-game";

describe("the puck building game", () => {
  it("lets the battery and the small parts in, in any order", () => {
    for (const p of ["battery", "sensor", "switch", "socket"] as const) expect(whyNot(p, [])).toBeNull();
  });
  it("says which part goes in first", () => {
    expect(whyNot("board", ["sensor"])).toBe("Not yet. The battery goes in first.");
    expect(whyNot("cover", ["sensor", "switch", "socket", "battery"])).toBe("Not yet. The circuit board goes in first.");
    expect(missingFor("cover", [])).toEqual(["sensor", "switch", "socket", "battery", "board"]);
  });
  it("can always be finished", () => {
    const placed: PartId[] = [];
    while (placed.length < PART_IDS.length) {
      const next = PART_IDS.find((p) => !placed.includes(p) && !whyNot(p, placed));
      expect(next).toBeDefined();
      placed.push(next!);
    }
    expect(placed.at(-1)).toBe("cover");
  });
  it("shows the time in plain words", () => {
    expect([200, 14_200, 75_000].map(seconds)).toEqual(["1 second", "14 seconds", "1 min 15 s"]);
  });
  it("counts left and right as one round", () => {
    const path = (xs: number[], ms: number) => {
      const c = shakeCounter();
      let t = 0;
      let rounds = 0;
      for (let i = 1; i < xs.length; i++)
        for (let k = 1; k <= 10; k++) rounds = c.move(xs[i - 1] + ((xs[i] - xs[i - 1]) * k) / 10, (t += ms / 10), 60);
      return rounds;
    };
    expect(path([0, 400], 200)).toBe(0.5); // one fast move over the puck
    expect(path([0, -150, 150], 300)).toBe(1);
    expect(path([0, -150, 150, -150, 150], 300)).toBe(2);
    expect(path([0, -30, 30, -30, 30, -30], 200)).toBeLessThan(1); // a small tremble
    expect(path([0, -150, 150, -150, 150], 2500)).toBeLessThan(1.5); // slow looking around
  });
});
