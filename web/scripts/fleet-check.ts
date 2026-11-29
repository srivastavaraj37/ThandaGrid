import { FEEDERS, loadingPct, simulateFeeder, eventDelta, PEAK_FROM, PEAK_TO } from "../lib/sim/fleet";
for (const def of FEEDERS) {
  const t0 = Date.now(); const r = simulateFeeder(def);
  let bl = 0, tl = 0;
  for (let i = PEAK_FROM; i < PEAK_TO; i++) { bl = Math.max(bl, loadingPct(def, r.base[i], i)); tl = Math.max(tl, loadingPct(def, r.tg[i], i)); }
  const saved = r.basePeakKwh.reduce((s,x)=>s+x,0) - r.tgPeakKwh.reduce((s,x)=>s+x,0);
  console.log(def.name, { base: r.stats.basePeak.toFixed(0), tg: r.stats.tgPeak.toFixed(0), cut: r.stats.cutPct.toFixed(1), loadBase: bl.toFixed(0)+'%', loadTg: tl.toFixed(0)+'%', peakKwhSaved: saved.toFixed(0), guardHomes: r.comfortGuardHomes, ms: Date.now()-t0 });
}
const d = eventDelta(FEEDERS[0], 165, 360); console.log('event delta F1 max kW', Math.max(...d).toFixed(1));
