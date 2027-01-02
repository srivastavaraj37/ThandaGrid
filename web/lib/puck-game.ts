// The rules of the small building game on the order page: which part can go in next.
export type PartId = "sensor" | "port" | "board" | "light" | "cover";

export const PARTS: Record<PartId, { name: string; after: PartId[] }> = {
  sensor: { name: "Sensor", after: [] },
  port: { name: "USB-C port", after: [] },
  board: { name: "Circuit board", after: ["sensor", "port"] },
  light: { name: "Light", after: ["board"] },
  cover: { name: "Cover", after: ["light"] },
};
export const PART_IDS = Object.keys(PARTS) as PartId[];

/** The name inside a sentence. */
export const partName = (id: PartId) => PARTS[id].name.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());

/** The parts that must go in before this one and are not in yet. Empty means: it fits now. */
export function missingFor(part: PartId, placed: readonly PartId[]): PartId[] {
  const need = PARTS[part].after.flatMap((p) => [...missingFor(p, placed), p]);
  return [...new Set(need)].filter((p) => !placed.includes(p));
}

export function whyNot(part: PartId, placed: readonly PartId[]): string | null {
  const first = missingFor(part, placed)[0];
  return first ? `Not yet. The ${partName(first)} goes in first.` : null;
}

export const seconds = (ms: number) => {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? `${s} second${s === 1 ? "" : "s"}` : `${Math.floor(s / 60)} min ${s % 60} s`;
};

/**
 * Counts how often the cursor goes left and right. One round is one swing to each side. A swing shorter than `far`
 * does not count, and after a rest of `rest` milliseconds the count starts again.
 */
export function shakeCounter(rest = 900) {
  let turn = 0; // where the cursor turned last
  let way = 0; // -1 left, 1 right, 0 not known yet
  let swings = 0;
  let last = 0;
  const reset = (x = 0) => {
    turn = x;
    way = swings = 0;
  };
  return {
    reset,
    /** Returns the rounds so far, in halves: 0.5 after the first swing. */
    move(x: number, t: number, far: number) {
      if (t - last > rest) reset(x);
      if (way > 0 ? x > turn : way < 0 && x < turn) turn = x;
      const gone = x - turn;
      if (Math.abs(gone) >= far) {
        way = Math.sign(gone);
        turn = x;
        swings++;
        last = t;
      } else if (!swings) last = t;
      return swings / 2;
    },
  };
}
