// Writes lib/site/evening-curve.json, the curve on the front page: Feeder 1 from our Python simulation
// (simulation/feeder.py), so the front page shows the same numbers as the data page.
//   npx tsx scripts/evening-curve.ts
import { readFileSync, writeFileSync } from "node:fs";
import { roll } from "../lib/sim/feeder";

const STEP = 5; // minutes
const END = 540; // 2 AM, minutes after 5 PM
const py = JSON.parse(readFileSync("lib/__fixtures__/python_feeder.json", "utf8")) as { base: number[]; tg: number[]; help: number[] };

const line = (series: number[]) => {
  const a = roll(series);
  let at = 120;
  for (let i = 120; i < 360; i++) if (a[i] > a[at]) at = i; // 7 to 11 PM
  return { kw: Array.from({ length: END / STEP + 1 }, (_, i) => Math.round(a[i * STEP])), peak: { at, kw: Math.round(a[at]) } };
};

writeFileSync("lib/site/evening-curve.json", `${JSON.stringify({ step: STEP, without: line(py.base), with: line(py.tg), help: line(py.help) })}\n`);
