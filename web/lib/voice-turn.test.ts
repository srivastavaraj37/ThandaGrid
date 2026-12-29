import { describe, expect, it } from "vitest";
import { createInterruptDetector, createNearVoice, createTurnDetector } from "../../family-app/src/lib/voiceTurn";

/** readings of 100 ms: [loudness in dBFS, how much it sounds like a voice] */
type Sound = [number, number][];
const wave = (n: number, level: number, tone: number, swing = 6): Sound => Array.from({ length: n }, (_, i) => [level + (i % 3 === 0 ? -swing : i % 3 === 1 ? 0 : -swing / 2), tone]);
const quiet = (n: number): Sound => wave(n, -62, 0.1, 2);
const me = (n: number): Sound => wave(n, -30, 0.85); // near the phone
const tv = (n: number): Sound => wave(n, -48, 0.8); // people further away
const bang = (n: number): Sound => wave(n, -22, 0.15); // loud, no voice in it

function turn(sound: Sound, near = -46) {
  const hear = createTurnDetector({ near, nothingMs: 30_000 });
  const states = sound.map(([level, tone], i) => hear(level, (i + 1) * 100, tone));
  return { said: states.includes("speaking"), done: states.indexOf("done"), last: states[states.length - 1] };
}
const cutsIn = (sound: Sound, near = -46) => {
  const hear = createInterruptDetector(quiet(40).map(([l]) => l), near);
  return [...wave(8, -72, 0.2), ...sound].findIndex(([level, tone]) => hear(level, tone));
};

describe("talking with Saathi in a noisy room", () => {
  it("hears the person near the phone, also a short yes", () => {
    expect(turn([...quiet(10), ...me(20)]).last).toBe("speaking");
    expect(turn([...quiet(10), ...me(4), ...quiet(14)]).done).toBeGreaterThan(0);
  });
  it("hears somebody who talks from the first moment, and when they stop", () => {
    const r = turn([...me(30), ...quiet(15)]);
    expect(r.said).toBe(true);
    expect(r.done).toBeGreaterThanOrEqual(40);
  });
  it("does not take a TV, people further away or loud bangs for that person", () => {
    expect(turn([...quiet(10), ...tv(80)]).said).toBe(false);
    expect(turn([...quiet(10), ...bang(10), ...quiet(10), ...bang(3), ...quiet(20)]).said).toBe(false);
  });
  it("ends the turn when that person stops, though the TV goes on", () => {
    const r = turn([...quiet(10), ...me(25), ...tv(20)]);
    expect(r.done).toBeGreaterThanOrEqual(45);
    expect(r.done).toBeLessThanOrEqual(50);
  });
  it("still hears somebody who begins at the moment the mic would close", () => {
    const hear = createTurnDetector({ near: -46, nothingMs: 3_000 });
    const states = [...quiet(28), ...me(10)].map(([level, tone], i) => hear(level, (i + 1) * 100, tone));
    expect(states).not.toContain("nothing");
    expect(states[states.length - 1]).toBe("speaking");
  });
  it("does not end it in a short pause for thought", () => {
    expect(turn([...quiet(10), ...me(15), ...quiet(8), ...me(10)]).last).toBe("speaking");
  });
  it("stops Saathi within 0.3 s for a clear voice, with the readings of a real phone", () => {
    const wait: Sound = [[-37, 0.8], [-16, 0.8], [-15, 0.8], [-44, 0.8], [-75, 0.8]]; // "Wait," measured on 28 Dec 2026
    const at = cutsIn(wait, -33) - 8;
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThanOrEqual(2);
    const bangs: Sound = [[-84, 0], [-160, 0], [-62, 0.6], [-84, 0], [-22, 0.6], [-84, 0], [-160, 0], [-16, 0.2], [-16, 0.2], [-160, 0]];
    expect(cutsIn(bangs, -33)).toBe(-1);
  });
  it("lets only a near voice interrupt Saathi, within a second", () => {
    expect(cutsIn(tv(60))).toBe(-1);
    expect(cutsIn(bang(6))).toBe(-1);
    const at = cutsIn(me(15)) - 8;
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThanOrEqual(9);
  });
});

describe("how loud the person talking is", () => {
  const levels = (s: Sound) => s.map(([l]) => l);
  it("is learned from their words: clearly quieter voices no longer count", () => {
    const near = createNearVoice();
    const before = near.line();
    near.words(levels(wave(20, -24, 0.9)));
    expect(near.line()).toBeGreaterThan(before);
    expect(turn([...quiet(10), ...wave(40, -42, 0.8)], near.line()).said).toBe(false);
    expect(turn([...quiet(10), ...wave(20, -30, 0.8)], near.line()).said).toBe(true);
  });
  it("goes above a noise that was no words, but never shuts a soft voice out", () => {
    const near = createNearVoice();
    near.words(levels(wave(20, -38, 0.9)));
    for (let i = 0; i < 5; i++) near.noWords(levels(bang(10)));
    expect(near.line()).toBeLessThanOrEqual(-44);
    expect(turn([...quiet(10), ...wave(20, -38, 0.9)], near.line()).said).toBe(true);
  });
  it("lets softer voices in again after a long silence", () => {
    const near = createNearVoice();
    near.words(levels(wave(20, -20, 0.9)));
    near.relax();
    expect(near.line()).toBe(-46);
  });
});
