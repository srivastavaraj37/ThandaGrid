// Prints the simulation numbers: npx tsx scripts/sim-report.ts
import { feederStats, makeHomes, roll, runFeeder } from "../lib/sim/feeder";
const homes = makeHomes();
const t0 = Date.now();
const base = runFeeder("base", homes), tg = runFeeder("tg", homes), tgn = runFeeder("tg", homes, { stagger: false });
const ms = Date.now() - t0;
const s = feederStats(base, tg, tgn);
console.log("seeded TS fleet:", Object.fromEntries(Object.entries(s).map(([k, v]) => [k, +v.toFixed(1)])), `3 runs in ${ms} ms`);
const logic = runFeeder("tgLogic", homes);
const ev = runFeeder("tgLogic", homes, { event: { start: 19 * 60 + 45, end: 23 * 60 } });
const sl = feederStats(base, logic, logic);
const pk = (a: Float64Array) => Math.max(...roll(a).slice(120, 360));
console.log("firmware rules per home:", { peak: +sl.tgPeak.toFixed(1), cutPct: +sl.cutPct.toFixed(1), rebound11pm: +sl.reboundStagger.toFixed(1) });
console.log("with DISCOM event 7:45-11 PM:", { peak: +pk(ev).toFixed(1), deltaKw: +(pk(ev) - pk(logic)).toFixed(1) });
