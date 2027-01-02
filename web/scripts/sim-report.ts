// Prints every simulated number the website, the deck and the README use:  npx tsx scripts/sim-report.ts
import { ASK_UNTIL, EVENT_FROM, EVENT_TO, eventDelta, FEEDERS, loadingPct, PEAK_FROM, PEAK_TO, simulateFeeder } from "../lib/sim/fleet";
import { CITIES, type CityName, NIGHTS, runCity, TARIFF } from "../lib/sim/room";

const n0 = (v: number) => v.toFixed(0);
const max = (a: ArrayLike<number>, from: number, to: number) => { let v = -Infinity; for (let i = from; i < to; i++) v = Math.max(v, a[i]); return v; };
const mean = (a: ArrayLike<number>, from: number, to: number) => { let s = 0; for (let i = from; i < to; i++) s += a[i]; return s / (to - from); };

console.log("ONE ROOM, 1.5 ton AC, April to September");
for (const c of Object.keys(CITIES) as CityName[])
  for (const baseSet of [18, 22, 24, 26]) {
    const b = runCity(c, "base", { baseSet }), t = runCity(c, "tg", { baseSet });
    console.log(`  ${c.padEnd(10)} sets ${baseSet}: ${n0(b.kwh)} -> ${n0(t.kwh)} kWh (${(100 * (1 - t.kwh / b.kwh)).toFixed(1)}% less, Rs ${n0((b.kwh - t.kwh) * TARIFF)}), a night: ${(t.warmHours / NIGHTS).toFixed(1)} h warmer than they like, too cold ${(b.coldHours / NIGHTS).toFixed(1)} -> ${(t.coldHours / NIGHTS).toFixed(1)} h`);
  }

for (const def of FEEDERS) {
  const r = simulateFeeder(def);
  const load = (s: ArrayLike<number>) => { let m = 0; for (let i = PEAK_FROM; i < PEAK_TO + 60; i++) m = Math.max(m, loadingPct(def, s[i], i)); return m; };
  const d = eventDelta(def, EVENT_FROM, EVENT_TO);
  const help = r.tg.map((v, i) => v + d[i]);
  console.log(`\n${def.name}, ${def.homes} homes, hot May evening in Delhi (kW = 9 minute mean)`);
  console.log(`  peak 7 to 11 PM: ${n0(r.stats.basePeak)} without, ${n0(r.stats.tgPeak)} with ThandaGrid (${r.stats.cutPct.toFixed(1)}% lower), ${n0(max(help, PEAK_FROM, PEAK_TO))} if every home helps (${(100 * (1 - max(help, PEAK_FROM, PEAK_TO) / r.stats.basePeak)).toFixed(1)}% lower)`);
  console.log(`  highest loading: ${n0(load(r.base))}%, ${n0(load(r.tg))}%, ${n0(load(help))}%; mean setting 7 to 11 PM ${r.eveningSet.own.toFixed(1)} -> ${r.eveningSet.tg.toFixed(1)} C`);
  console.log(`  help against the same evening without it: 6:30 to 7 PM ${n0(mean(d, EVENT_FROM, PEAK_FROM))}, 7 to 11 PM ${n0(mean(d, PEAK_FROM, PEAK_TO))}, 11 PM to midnight ${n0(mean(d, PEAK_TO, ASK_UNTIL))} kW on average; highest short rise in the peak ${n0(max(d, PEAK_FROM, PEAK_TO))}, after 12:45 AM ${n0(max(d, EVENT_TO, 840))} kW (load then ${n0(max(help, EVENT_TO, 840))} kW)`);
}
