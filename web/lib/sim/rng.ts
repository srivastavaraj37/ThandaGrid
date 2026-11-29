// Small seeded random generator (mulberry32) so simulation results are repeatable.
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const uniform = (rng: Rng, lo: number, hi: number, n: number): Float64Array =>
  Float64Array.from({ length: n }, () => lo + (hi - lo) * rng());

export const choice = (rng: Rng, options: readonly number[], n: number): Float64Array =>
  Float64Array.from({ length: n }, () => options[Math.floor(rng() * options.length)]);
