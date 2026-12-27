// The cloud comfort model. Each day it learns a family's comfort profile from their whole history of choices
// (every "Too cold" / "Too warm" tap, remote press and app setting the puck learned, since their last reset),
// which the family app then hands to the puck (PROFILE command). The puck mixes it with its own recent learning
// (tg_learn.h blendPref), always inside the comfort rules' limits.
//
// What it adds to the puck's own model: the puck keeps only a small fading summary (about the last 10 choices)
// and knows only "evening or not"; the cloud keeps every choice, so it can learn how the wish changes through
// the day in eight 3-hour parts (for example warmer in the early morning while sleeping), and the learning
// comes back after a reset of the puck or on a new puck.
//
//   preference (C against the 24 C start) = w0 + w1 * room + w2 * humidity + band[part of the day]
//
// Fitted by weighted ridge regression: a choice from 30 days ago counts half.

import { features, PROFILE_BANDS, bandOf, type CloudProfile } from "./tg-learn";

export interface Choice {
  ts: number; // unix seconds
  y: number; // the family's own temperature against the 24 C start, in C
  roomC: number;
  rh: number;
  minute: number; // minute of the day at the home
}

const HALF_LIFE_DAYS = 30;
const MIN_CHOICES = 3; // fewer than this: no profile, the puck's own learning is enough
// Pulls toward "no preference": light on the overall wish, heavier on room and humidity, and the parts of the
// day need a couple of choices each before they move.
const RIDGE = [0.1, 1.0, 1.0, ...new Array<number>(PROFILE_BANDS).fill(1.5)];

/** One LEARNED event detail from the puck (firmware 1.1+): "... [y=-1.0 room=24.5 rh=60 min=1290 r=0 v=2]".
 *  r is the room of a puck used in several rooms. Without v=2 the choice was measured against the old 27 / 28 C plan
 *  and is not used. */
export function learnedRoom(detail: string | null | undefined): number {
  const m = / r=(\d) v=2\]/.exec(detail ?? "");
  return m ? Number(m[1]) : 0;
}

export function parseLearned(detail: string | null | undefined, ts: number): Choice | null {
  const m = /\[y=(-?\d+(?:\.\d+)?) room=(-?\d+(?:\.\d+)?) rh=(\d+) min=(\d+)(?: r=\d)? v=2\]/.exec(detail ?? "");
  if (!m) return null;
  const c = { ts, y: Number(m[1]), roomC: Number(m[2]), rh: Number(m[3]), minute: Number(m[4]) };
  const ok = Math.abs(c.y) <= 8 && c.roomC > -10 && c.roomC < 60 && c.rh <= 100 && c.minute < 1440 && Number.isFinite(c.ts);
  return ok ? c : null;
}

function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
    if (Math.abs(m[piv][c]) < 1e-9) return null;
    if (piv !== c) [m[c], m[piv]] = [m[piv], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let j = c; j <= n; j++) m[r][j] -= f * m[c][j];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

const round2 = (v: number) => Math.round(v * 100) / 100 || 0;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** The profile from these choices, or null when there are too few. `now` in unix seconds. */
export function fitProfile(choices: Choice[], now: number): CloudProfile | null {
  const use = choices.filter((c) => c.ts <= now + 300);
  if (use.length < MIN_CHOICES) return null;
  const k = 3 + PROFILE_BANDS;
  const A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? RIDGE[i] : 0)));
  const b = new Array<number>(k).fill(0);
  for (const c of use) {
    const f = features(c.roomC, c.rh, c.minute);
    const x = [1, f[1], f[2], ...new Array<number>(PROFILE_BANDS).fill(0)];
    x[3 + bandOf(c.minute)] = 1;
    const wt = Math.pow(0.5, Math.max(0, now - c.ts) / 86400 / HALF_LIFE_DAYS);
    const y = clamp(c.y, -6, 4);
    for (let i = 0; i < k; i++) {
      b[i] += wt * x[i] * y;
      for (let j = 0; j < k; j++) A[i][j] += wt * x[i] * x[j];
    }
  }
  const w = solve(A, b);
  if (!w) return null;
  return {
    v: 2,
    at: now,
    n: Math.min(use.length, 10000),
    w: [round2(clamp(w[0], -8, 8)), round2(clamp(w[1], -8, 8)), round2(clamp(w[2], -8, 8))],
    band: w.slice(3).map((v) => round2(clamp(v, -6, 6))),
  };
}

/** One room's choices since its last "start learning again", oldest first. A reset from firmware before rooms
 *  (no "[r=n]") clears every room; a newer one only its own room. */
export function choicesSinceReset(events: { ts: string; type: string; detail: string | null }[], room = 0): Choice[] {
  const sorted = [...events].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  let out: Choice[] = [];
  for (const e of sorted) {
    if (e.type === "LEARN_RESET") {
      const m = /\[r=(\d)\]/.exec(e.detail ?? "");
      if (!m || Number(m[1]) === room) out = [];
    } else if (e.type === "LEARNED" && learnedRoom(e.detail) === room) {
      const c = parseLearned(e.detail, Math.floor(Date.parse(e.ts) / 1000));
      if (c) out.push(c);
    }
  }
  return out;
}
