/** The parts of the day in the puck's plan (firmware 1.7.0+, tg_brain.h), by the minute each one starts. */
export const DAY_PARTS = [7 * 60, 19 * 60, 22 * 60, 23 * 60, 60, 2 * 60, 4 * 60];
const DAY_END = 7 * 60;

export interface PlanBlock {
  start: number;
  end: number;
  setC: number;
}

export function partOf(minute: number): number {
  const since = (m: number) => (m - DAY_END + 1440) % 1440;
  let part = 0;
  DAY_PARTS.forEach((start, i) => {
    if (since(minute) >= since(start)) part = i;
  });
  return part;
}

/** The puck's plan as the family reads it, from 7 PM round to 7 PM: parts with the same setting are one block. */
export function planBlocks(day: number[]): PlanBlock[] {
  const blocks: PlanBlock[] = [];
  for (const i of [1, 2, 3, 4, 5, 6, 0]) {
    const end = DAY_PARTS[(i + 1) % DAY_PARTS.length];
    const last = blocks[blocks.length - 1];
    if (last && last.setC === day[i]) last.end = end;
    else blocks.push({ start: DAY_PARTS[i], end, setC: day[i] });
  }
  return blocks;
}

/** The next part of the day with another setting, or null when the plan stays the same. */
export function nextChange(day: number[], minute: number): { at: number; setC: number } | null {
  const now = partOf(minute);
  for (let n = 1; n < DAY_PARTS.length; n++) {
    const i = (now + n) % DAY_PARTS.length;
    if (day[i] !== day[now]) return { at: DAY_PARTS[i], setC: day[i] };
  }
  return null;
}

/** The setting while the family helps the grid, as the puck sets it. */
export function helpSet(wish: number, day?: number[], care?: boolean): number {
  const top = care ? 26 : 27;
  const help = wish >= top ? wish : Math.min(wish + 3, top);
  return day ? Math.max(help, day[1]) : help;
}
