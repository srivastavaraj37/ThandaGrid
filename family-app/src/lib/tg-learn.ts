// TypeScript port of firmware/ThandaPuck/tg_learn.h (personal comfort learning). Must behave like the C++:
// the puck runs the C++, the app's demo puck and the web run this copy.
//
// preference (C against the plan) = w0 + w1 * room + w2 * humidity + w3 * evening, fitted by ridge regression
// with fading memory, one example at a time.

const N = 4;
// Pulls toward "no preference". Light on the overall preference, so one tap counts about 80% and the family
// feels it learn at once; heavier on room, humidity and evening, which need a few examples to tell apart.
const RIDGE = [0.25, 2.0, 2.0, 2.0];
const FORGET = 0.93; // an example from about 10 choices ago counts half
const MAX_PREF = 4;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** C's lroundf: halves round away from zero */
const lround = (v: number) => (v < 0 ? -Math.round(-v) : Math.round(v)) || 0; // || 0: never -0

export function features(roomC: number, rh: number, minute: number): number[] {
  return [
    1,
    clamp((roomC - 27) / 3, -2, 2),
    clamp((rh - 60) / 20, -2, 2),
    minute >= 17 * 60 || minute < 2 * 60 ? 1 : 0,
  ];
}

export class ComfortLearner {
  A: number[][] = [];
  b: number[] = [];
  w: number[] = [];
  count = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.A = Array.from({ length: N }, () => new Array<number>(N).fill(0));
    this.b = new Array<number>(N).fill(0);
    this.w = new Array<number>(N).fill(0);
    this.count = 0;
  }

  predict(roomC: number, rh: number, minute: number): number {
    if (!this.count) return 0;
    const x = features(roomC, rh, minute);
    let y = 0;
    for (let i = 0; i < N; i++) y += this.w[i] * x[i];
    return clamp(y, -MAX_PREF, MAX_PREF);
  }

  offset(roomC: number, rh: number, minute: number): number {
    return lround(this.predict(roomC, rh, minute));
  }

  learn(roomC: number, rh: number, minute: number, wanted: number): void {
    if (Number.isNaN(roomC)) return;
    const x = features(roomC, rh, minute);
    const y = clamp(wanted, -4, 4);
    for (let i = 0; i < N; i++) {
      this.b[i] = this.b[i] * FORGET + x[i] * y;
      for (let j = 0; j < N; j++) this.A[i][j] = this.A[i][j] * FORGET + x[i] * x[j];
    }
    if (this.count < 65535) this.count++;
    this.solve();
  }

  examples(): number {
    return this.count;
  }

  private solve(): void {
    const m = this.A.map((row, i) => [...row.map((v, j) => v + (i === j ? RIDGE[i] : 0)), this.b[i]]);
    for (let c = 0; c < N; c++) {
      let piv = c;
      for (let r = c + 1; r < N; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
      if (Math.abs(m[piv][c]) < 1e-6) {
        this.w = new Array<number>(N).fill(0);
        return;
      }
      if (piv !== c) [m[c], m[piv]] = [m[piv], m[c]];
      for (let r = 0; r < N; r++) {
        if (r === c) continue;
        const f = m[r][c] / m[c][c];
        for (let j = c; j <= N; j++) m[r][j] -= f * m[c][j];
      }
    }
    this.w = m.map((row, i) => row[N] / row[i]);
  }
}
