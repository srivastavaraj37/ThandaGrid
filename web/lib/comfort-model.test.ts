import { describe, expect, it } from "vitest";
import { choicesSinceReset, fitProfile, parseLearned, type Choice } from "./comfort-model";
import { blendOffset, ComfortLearner, profilePredict } from "./tg-learn";

const NOW = 1_800_000_000;
const day = 86400;
const ch = (y: number, minute: number, daysAgo = 1, roomC = 25, rh = 60): Choice => ({ ts: NOW - daysAgo * day, y, roomC, rh, minute });

describe("cloud comfort model", () => {
  it("keeps each room of one puck apart", () => {
    const L = (y: number, r?: number) =>
      `family chose ${y} C [y=${y}.0 room=27.0 rh=60 min=600${r === undefined ? "" : ` r=${r}`} v=2]`;
    const list = [
      { ts: "2026-12-01T10:00:00Z", type: "LEARNED", detail: L(-1) },          // no room: the first room
      { ts: "2026-12-02T10:00:00Z", type: "LEARNED", detail: L(2, 1) },
      { ts: "2026-12-03T10:00:00Z", type: "LEARNED", detail: L(-2, 0) },
      { ts: "2026-12-04T10:00:00Z", type: "LEARN_RESET", detail: "cleared [r=1]" }, // only room 1
      { ts: "2026-12-05T10:00:00Z", type: "LEARNED", detail: L(3, 1) },
    ];
    expect(choicesSinceReset(list, 0).map((c) => c.y)).toEqual([-1, -2]);
    expect(choicesSinceReset(list, 1).map((c) => c.y)).toEqual([3]);
    const all = [...list, { ts: "2026-12-06T10:00:00Z", type: "LEARN_RESET", detail: "cleared" }]; // old firmware: all rooms
    expect(choicesSinceReset(all, 0)).toEqual([]);
    expect(choicesSinceReset(all, 1)).toEqual([]);
  });

  it("reads the puck's LEARNED event", () => {
    expect(parseLearned("family chose -1 C against the plan (5 choices learned) [y=-1.0 room=27.5 rh=60 min=1290 r=0 v=2]", NOW)).toEqual({
      ts: NOW, y: -1, roomC: 27.5, rh: 60, minute: 1290,
    });
    expect(parseLearned("family chose -1 C against the plan (5 choices learned)", NOW)).toBeNull(); // older firmware
    expect(parseLearned("x [y=-1.0 room=27.5 rh=60 min=1290 r=0]", NOW)).toBeNull(); // against the old 27 / 28 C plan
    expect(parseLearned("[y=-99 room=27 rh=60 min=10 v=2]", NOW)).toBeNull();
  });

  it("needs a few choices before it makes a profile", () => {
    expect(fitProfile([ch(-1, 1260), ch(-1, 1270)], NOW)).toBeNull();
  });

  it("learns a family that wants it cooler in the evening and warmer while sleeping", () => {
    const choices = [
      ...[1, 2, 3, 4, 5].map((d) => ch(-2, 21 * 60, d)), // 9 PM: 2 C cooler
      ...[1, 2, 3, 4].map((d) => ch(+2, 4 * 60, d)), // 4 AM: 2 C warmer
    ];
    const p = fitProfile(choices, NOW)!;
    expect(p.n).toBe(9);
    const evening = profilePredict(p, 27, 60, 21 * 60);
    const night = profilePredict(p, 27, 60, 4 * 60);
    expect(evening).toBeLessThan(-1);
    expect(night).toBeGreaterThan(1);
  });

  it("old choices count less than new ones", () => {
    const p = fitProfile([...[60, 61, 62].map((d) => ch(+2, 600, d)), ...[1, 2, 3].map((d) => ch(-2, 600, d))], NOW)!;
    expect(profilePredict(p, 27, 60, 600)).toBeLessThan(0);
  });

  it("starts again after the family resets learning", () => {
    const ev = (t: number, type: string, y = -2) => ({
      ts: new Date((NOW - t * day) * 1000).toISOString(),
      type,
      detail: type === "LEARNED" ? `x [y=${y}.0 room=27.0 rh=60 min=1260 v=2]` : null,
    });
    const list = [ev(5, "LEARNED"), ev(4, "LEARNED"), ev(3, "LEARN_RESET"), ev(2, "LEARNED", 1), ev(1, "IR_SENT")];
    const c = choicesSinceReset(list);
    expect(c).toHaveLength(1);
    expect(c[0].y).toBe(1);
  });

  it("on the puck: no profile changes nothing, a profile alone is used", () => {
    const own = new ComfortLearner();
    own.learn(27, 60, 1260, -2);
    expect(blendOffset(own, null, 27, 60, 1260)).toBe(own.offset(27, 60, 1260));
    const p = fitProfile([1, 2, 3, 4].map((d) => ch(-2, 1260, d)), NOW)!;
    expect(blendOffset(new ComfortLearner(), p, 27, 60, 1260)).toBeLessThan(0);
  });
});
