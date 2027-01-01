// "The boss": the cloud model shared by all homes. It learns what families in general are like, so a new home starts well
// and every home's own puck has less to find out by itself.
//
// Each puck keeps a belief about its own family and sends only a summary of it: 13 numbers that say how much extra warmth this
// family seems to accept, and how humid air and late night move their wish (firmware tg_brain.h, vote()). No times, no room
// temperatures, no names. Here the summaries of all homes are put together (expectation maximisation for the mix of families)
// and the result goes back to the pucks as 27 numbers: their new start. The puck's program does not change, and its comfort
// limits (27 C, 26 C with a baby) stay in the puck, out of reach of this model.
//
// It is careful with few homes: it begins at "no opinion" with the weight of 20 homes, says nothing below 20 homes, and says
// nothing if it does not predict homes it has not seen clearly better than "no opinion".

export const NU = 7;
export const NH = 3;
export const NL = 3;
export const VOTE = NU + NH + NL;
export const GROUPS = 3;
export const SHARED_N = GROUPS * NU + NH + NL;
export const MIN_HOMES = 20;
const CARE = 20;
/** better than "no opinion" by at least this much on unseen homes, or the model keeps quiet: rounding alone gives about 0.001 */
const MIN_GAIN = 0.02;

export interface HomeVote {
  /** the family's usual setting, C */
  usual: number;
  nights: number;
  v: number[];
}

/** Families that set it cold, in the middle, or warm accept different amounts of extra warmth. */
export const groupOf = (usual: number) => (usual <= 21 ? 0 : usual <= 24 ? 1 : 2);

export function voteOk(x: unknown): x is HomeVote {
  const h = x as HomeVote;
  return (
    !!h && Number.isFinite(h.usual) && h.usual >= 16 && h.usual <= 30 && Number.isFinite(h.nights) && h.nights >= 0 &&
    Array.isArray(h.v) && h.v.length === VOTE && h.v.every((n) => Number.isFinite(n) && n >= 0 && n <= 100) &&
    [[0, NU], [NU, NU + NH], [NU + NH, VOTE]].every(([a, b]) => { const t = h.v.slice(a, b).reduce((s, n) => s + n, 0); return t >= 90 && t <= 110; })
  );
}

/** The mix of families behind these summaries, starting from `start`, which counts as CARE homes. */
function mix(rows: number[][], start: number[]): number[] {
  let p = start.slice();
  for (let step = 0; step < 60; step++) {
    const sum = start.map((s) => s * CARE);
    for (const r of rows) {
      const q = p.map((x, i) => x * (r[i] + 0.5)); // a rounded 0 is not "impossible"
      const t = q.reduce((a, b) => a + b, 0);
      q.forEach((x, i) => (sum[i] += x / t));
    }
    p = sum.map((x) => x / (rows.length + CARE));
  }
  return p;
}

const flat = (n: number) => new Array<number>(n).fill(1 / n);
const part = (homes: HomeVote[], a: number, b: number) => homes.map((h) => h.v.slice(a, b));

/** One mix for each of the five parts: extra warmth in three groups, humid air, late night. */
function fit(homes: HomeVote[]): number[][] {
  const all = mix(part(homes, 0, NU), flat(NU)); // a group with few homes leans on all homes together
  return [
    ...[0, 1, 2].map((g) => mix(part(homes.filter((h) => groupOf(h.usual) === g), 0, NU), all)),
    mix(part(homes, NU, NU + NH), flat(NH)),
    mix(part(homes, NU + NH, VOTE), flat(NL)),
  ];
}

/** How well a fit foretells homes it has not seen, against "no opinion" (0 = no better). */
function gain(fitted: number[][], homes: HomeVote[]): number {
  const score = (p: number[], r: number[]) => Math.log(p.reduce((s, x, i) => s + x * (r[i] + 0.5), 0) / (r.reduce((s, x) => s + x + 0.5, 0) / r.length));
  return homes.reduce((s, h) => s + score(fitted[groupOf(h.usual)], h.v.slice(0, NU)) + score(fitted[3], h.v.slice(NU, NU + NH)) + score(fitted[4], h.v.slice(NU + NH)), 0) / Math.max(1, homes.length);
}

export interface SharedStart {
  homes: number;
  /** 100 = no opinion, 200 = twice as likely */
  w: number[];
  /** how much better than "no opinion" on homes it had not seen */
  gain: number;
}

/** The start for every puck, or null while the homes are too few or do not agree on anything yet. */
export function sharedStart(votes: HomeVote[], minNights = 10): SharedStart | null {
  const homes = votes.filter((h) => voteOk(h) && h.nights >= minNights);
  if (homes.length < MIN_HOMES) return null;
  let g = 0;
  for (let k = 0; k < 5; k++) g += gain(fit(homes.filter((_, i) => i % 5 !== k)), homes.filter((_, i) => i % 5 === k)) / 5;
  if (g < MIN_GAIN) return null;
  const w = fit(homes).flatMap((p) => p.map((x) => Math.max(20, Math.min(500, Math.round(x * p.length * 100)))));
  return { homes: Math.min(homes.length, 65535), w, gain: Math.round(g * 1000) / 1000 };
}
