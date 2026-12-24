// DISCOM event rule: simulated kW effect of the rule now in the comfort rules (option C2, as in the proposal) and
// of the other options.   npx tsx scripts/sim-event-alt.ts
//
// REAL (= C2, now in lib/tg-logic.ts and firmware tg_logic.h): during an event homes hold 28 C from 6:30 PM to
//   midnight, each ending within its own 45 min spread slot; only the ceiling fan goes up (low to medium), the AC
//   stays at 28 C; 28 C wins over pre cool; comfort guard and the family's own choice still win.
// The rows below are local copies of the rules for comparison only (they are not used anywhere else):
//   B   the previous rule: fan to medium inside 7-11 PM only (AC stays 28 C)
//   C   28 C + fan medium 6:30 PM to midnight, every home ending exactly at midnight
//   C2  as C, each home ending within its spread slot (in use, as in the proposal)
//   C3  as C2 with the fan on low (the rule from 2 Dec to 24 Dec)
import { Controller, DEFAULT_CONFIG, Mode, spreadSlotFor } from "../lib/tg-logic";
import { FEEDERS, houseLoadKw, POWER_FACTOR } from "../lib/sim/fleet";
import { makeHomes, roll } from "../lib/sim/feeder";
import * as R from "../lib/sim/room";

const EVENT_FROM = 18 * 60 + 30; // 6:30 PM
const EVENT_TO = 24 * 60; // midnight
const FAN_MED_W = 75;

type Variant = "old" | "C" | "C2" | "C3";

/** Comparison copy of the controller (same state machine as tg-logic.ts), with a selectable event rule. */
class AltController {
  private cfg = DEFAULT_CONFIG;
  private slot: number;
  private lastSet = 27; private lastFan = 0; private lastOn = false;
  private tick = 0; private lastSend = 0; private hotMinutes = 0;
  constructor(id: number, private v: Variant) {
    this.slot = spreadSlotFor(id);
  }
  step(roomC: number, acWanted: boolean, event: boolean, t: number) {
    const c = this.cfg;
    this.tick++;
    const o = { acOn: false, setC: this.lastSet, fanSpeed: 0, mode: Mode.OFF };
    if (!acWanted) {
      this.hotMinutes = 0;
      return this.finish(o);
    }
    o.acOn = true;
    o.fanSpeed = 1;
    this.hotMinutes = roomC > c.guardTemp ? this.hotMinutes + 1 : 0;
    const hot = this.hotMinutes >= c.guardMinutes;
    const inPeak = t >= c.peakStart && t < c.peakEnd + this.slot;
    const preCool = t >= c.preCoolStart && t < c.peakStart && roomC > c.normalSet;
    const te = t < 6 * 60 ? t + 1440 : t;
    const inWindow = event && te >= EVENT_FROM && te < EVENT_TO + (this.v === "C" ? 0 : this.slot);
    if (this.v !== "old" && inWindow && !hot) {
      o.setC = c.peakSet; o.mode = Mode.EVENT; o.fanSpeed = this.v === "C3" ? 1 : 2;
    } else if (preCool) {
      o.setC = c.preCoolSet; o.mode = Mode.PRE_COOL;
    } else if (hot) {
      o.setC = c.normalSet - 1; o.mode = Mode.COMFORT_GUARD; o.fanSpeed = 2;
    } else if (this.v === "old" && inPeak && event) {
      o.setC = c.peakSet; o.mode = Mode.EVENT; o.fanSpeed = 2;
    } else if (inPeak) {
      o.setC = c.peakSet; o.mode = Mode.PEAK;
    } else {
      o.setC = c.normalSet; o.mode = Mode.NORMAL;
    }
    return this.finish(o);
  }
  private finish(o: { acOn: boolean; setC: number; fanSpeed: number; mode: Mode }) {
    const changed = o.acOn !== this.lastOn || (o.acOn && (o.setC !== this.lastSet || o.fanSpeed !== this.lastFan));
    const gapOk = this.tick - this.lastSend >= this.cfg.minGapMin || o.acOn !== this.lastOn || o.mode === Mode.COMFORT_GUARD;
    if (changed && gapOk) {
      this.lastSend = this.tick; this.lastOn = o.acOn; this.lastSet = o.setC; this.lastFan = o.fanSpeed;
    } else {
      o.setC = this.lastSet; o.fanSpeed = this.lastFan;
    }
    return o;
  }
}

type Scenario = "none" | "real" | Variant;

/** Same physics and homes as lib/sim/feeder.ts "tgLogic"; returns kW per minute 5 PM to 7 AM and comfort counts. */
function run(feederIdx: number, scenario: Scenario) {
  const def = FEEDERS[feederIdx];
  const homes = makeHomes(def.homes, def.seed);
  const c = R.CITIES.Delhi;
  const to = R.outdoor(c.max[1], c.min[1]);
  const N = homes.n;
  const ta = new Float64Array(N).fill(30);
  const tm = new Float64Array(N).fill(31);
  const real = scenario === "none" || scenario === "real";
  const cur = real ? Array.from({ length: N }, (_, i) => new Controller(def.idOffset + i + 1)) : [];
  const alt = real ? [] : Array.from({ length: N }, (_, i) => new AltController(def.idOffset + i + 1, scenario as Variant));
  const keep: Float64Array[] = [];
  let hotMin = 0; let guardMin = 0;
  for (let day = 0; day < 3; day++) {
    const load = new Float64Array(R.STEPS);
    for (let k = 0; k < R.STEPS; k++) {
      const hk = k / 60;
      const qmax = R.Q_MAX * (1 - 0.01 * Math.max(0, to[k] - 35));
      const solar = R.solarGain(hk);
      const dev = hk >= 18 || hk < 0.5 ? 120 : 60;
      // the event runs every evening of the run (6:30 PM to just after midnight), so day 2 is a steady evening
      const eventOn = scenario !== "none" && (k >= EVENT_FROM || k < 60);
      const measure = (day === 1 && k >= 17 * 60) || (day === 2 && k < 7 * 60);
      let total = 0;
      for (let i = 0; i < N; i++) {
        let on = hk >= homes.start[i] || hk < homes.stop[i];
        const pre = hk >= 17.5 && hk < homes.start[i] && homes.start[i] - hk < 1.0;
        const on2 = on || pre;
        let sp = NaN; let fanW = 0; let mode: Mode;
        if (cur.length) {
          const o = cur[i].step({ roomC: ta[i], roomRH: 45, acWanted: on2, userSet: -1, eventSignal: eventOn, minuteOfDay: k });
          if (o.acOn) sp = o.setC;
          fanW = o.fanSpeed === 2 ? FAN_MED_W : o.fanSpeed === 1 ? R.FAN_W : 0;
          mode = o.mode;
        } else {
          const o = alt[i].step(ta[i], on2, eventOn, k);
          if (o.acOn) sp = o.setC;
          fanW = o.fanSpeed === 2 ? FAN_MED_W : o.fanSpeed === 1 ? R.FAN_W : 0;
          mode = o.mode;
        }
        on = on2;
        if (measure && on && (hk >= 18 || hk < 7)) {
          if (ta[i] > (fanW > 0 ? 28.2 : 26.2)) hotMin++;
          if (mode === Mode.COMFORT_GUARD) guardMin++;
        }
        const g = solar + (on ? 150 : 60) + dev;
        const spn = Number.isNaN(sp) ? 99 : sp;
        const need = R.UA_AIR_OUT * homes.scale[i] * (to[k] - ta[i]) + R.H_AIR_MASS * (tm[i] - ta[i]) + 0.7 * g + 2500 * (ta[i] - spn);
        const q = on && ta[i] > spn - 0.5 ? Math.min(qmax, Math.max(R.Q_MIN, need)) : 0;
        const copv = Math.min(6.5, Math.max(1.8, R.COP_REF * (1 - 0.025 * (to[k] - 35)) * (1 + 0.03 * (ta[i] - 27))));
        total += (q > 0 ? (q + 90) / copv : 0) + fanW;
        ta[i] += ((R.UA_AIR_OUT * homes.scale[i] * (to[k] - ta[i]) + R.H_AIR_MASS * (tm[i] - ta[i]) + g * 0.7 - q) / R.C_AIR) * R.DT;
        tm[i] += ((R.UA_MASS_OUT * homes.scale[i] * (to[k] - tm[i]) + R.H_AIR_MASS * (ta[i] - tm[i]) + g * 0.3) / R.C_MASS) * R.DT;
      }
      load[k] = total / 1000;
    }
    keep.push(load);
  }
  const series = new Float64Array(840);
  series.set(keep[1].subarray(1020), 0);
  series.set(keep[2].subarray(0, 420), 420);
  return { series: roll(series), hotHours: hotMin / 60, guardHours: guardMin / 60 };
}

// series index 0 = 5 PM
const idx = (h: number, m = 0) => (h < 12 ? h + 24 : h) * 60 + m - 17 * 60;
const max = (a: Float64Array, from: number, to: number) => { let v = 0; for (let i = from; i < to; i++) v = Math.max(v, a[i]); return v; };
const kwh = (a: Float64Array, from: number, to: number) => { let s = 0; for (let i = from; i < to; i++) s += a[i]; return s / 60; };

for (const f of [0, 1]) {
  const def = FEEDERS[f];
  console.log(`\n${def.name} (${def.homes} homes, ${def.transformers}), hot May day, Delhi. Event 6:30 PM to midnight.`);
  const res = Object.fromEntries((["none", "old", "C", "C2", "C3", "real"] as Scenario[]).map((s) => [s, run(f, s)]));
  const row = (label: string, r: (typeof res)[string]) => {
    const s = r.series;
    const load = (from: number, to: number) => {
      let m = 0;
      for (let i = from; i < to; i++) m = Math.max(m, ((s[i] + def.homes * houseLoadKw(i)) / POWER_FACTOR / def.kva) * 100);
      return m;
    };
    return [
      label.padEnd(34),
      max(s, idx(18, 30), idx(19)).toFixed(0).padStart(6),
      max(s, idx(19), idx(23)).toFixed(0).padStart(7),
      max(s, idx(23), idx(0)).toFixed(0).padStart(8),
      max(s, idx(0), idx(1)).toFixed(0).padStart(8),
      kwh(s, idx(18, 30), idx(0)).toFixed(0).padStart(8),
      load(idx(18, 30), idx(1)).toFixed(0).padStart(6) + "%",
      r.hotHours.toFixed(1).padStart(7),
      r.guardHours.toFixed(1).padStart(7),
    ].join(" ");
  };
  console.log(["scenario".padEnd(34), "6:30-7", "7-11 PM", "11-12 PM", "12-1 AM", "kWh 6:30-12", "max load", "hot h", "guard h"].join(" ") + "   (kW = max 9-min mean)");
  console.log(row("A. ThandaGrid, no event", res.none));
  console.log(row("B. previous rule (fan medium 7-11)", res.old));
  console.log(row("C. 28 C + fan medium, end midnight", res.C));
  console.log(row("C2. as C, end spread (in use)", res.C2));
  console.log(row("C3. as C2, fan low (until 24 Dec)", res.C3));
  console.log(row("REAL rules now (tg-logic.ts)", res.real));
  const same = res.real.series.every((v, i) => Math.abs(v - res.C2.series[i]) < 1e-9);
  console.log(same ? "check: REAL rules give exactly the C2 numbers" : "CHECK FAILED: REAL rules differ from C2");
}
