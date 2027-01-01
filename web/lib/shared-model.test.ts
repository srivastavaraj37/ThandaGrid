import { describe, expect, it } from "vitest";
import { MIN_HOMES, SHARED_N, sharedStart, voteOk, type HomeVote } from "./shared-model";

const home = (usual: number, u: number[], nights = 30): HomeVote => ({ usual, nights, v: [...u, 33, 34, 33, 33, 34, 33] });
const flat = [14, 14, 14, 15, 15, 14, 14];

describe("the model shared by all homes", () => {
  it("says nothing below 20 homes, and nothing from homes that are too new", () => {
    const warm = home(24, [2, 3, 5, 20, 40, 20, 10]);
    expect(sharedStart(Array(MIN_HOMES - 1).fill(warm))).toBeNull();
    expect(sharedStart(Array(50).fill({ ...warm, nights: 3 }))).toBeNull();
  });
  it("says nothing when the homes show no pattern", () => expect(sharedStart(Array(60).fill(home(24, flat)))).toBeNull());
  it("learns what homes that set it cold accept, apart from those that set it warm", () => {
    const s = sharedStart([...Array(40).fill(home(20, [1, 2, 4, 13, 50, 20, 10])), ...Array(40).fill(home(26, [50, 30, 10, 4, 3, 2, 1]))])!;
    expect(s.w).toHaveLength(SHARED_N);
    expect(s.w[4]).toBeGreaterThan(200);       // cold setters: 3.5 C more is likely
    expect(s.w[14]).toBeGreaterThan(150);      // warm setters: hardly any
    expect(s.w[18]).toBeLessThan(s.w[4] / 2);
    expect(s.w.every((x) => x >= 20 && x <= 500)).toBe(true); // what the puck accepts (tg_brain.h, SharedStart::valid)
  });
  it("one strange home among many changes little", () => {
    const good = Array(60).fill(home(24, [2, 5, 30, 40, 15, 5, 3]));
    const a = sharedStart(good)!, b = sharedStart([...good, home(24, [100, 0, 0, 0, 0, 0, 0])])!;
    a.w.forEach((x, i) => expect(Math.abs(x - b.w[i])).toBeLessThan(20));
  });
  it("refuses a summary that is not one", () => {
    expect(voteOk(home(24, flat))).toBe(true);
    expect(voteOk(home(40, flat))).toBe(false);
    expect(voteOk({ usual: 24, nights: 5, v: [1, 2] })).toBe(false);
    expect(voteOk(home(24, [100, 100, 0, 0, 0, 0, 0]))).toBe(false);
  });
});
