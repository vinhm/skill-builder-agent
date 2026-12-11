/**
 * Deterministic pseudo-random number generator returning values in `[0, 1)`.
 */
export type Prng = () => number;

/**
 * Creates a deterministic 32-bit Mulberry32 PRNG seeded with `seed`.
 */
export function mulberry32(seed: number): Prng {
  if (!Number.isFinite(seed)) {
    throw new RangeError(`PRNG seed must be a finite number, received: ${String(seed)}`);
  }

  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Alias for `mulberry32` creating a seeded PRNG instance.
 */
export function createPrng(seed: number): Prng {
  return mulberry32(seed);
}

/**
 * Returns a deterministically shuffled shallow copy of `items` using Fisher-Yates
 * without mutating the input array.
 */
export function shuffleWithSeed<T>(items: readonly T[], seedOrPrng: number | Prng): T[] {
  const rng = typeof seedOrPrng === "function" ? seedOrPrng : mulberry32(seedOrPrng);
  const result = [...items];

  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const atI = result[i] as T;
    const atJ = result[j] as T;
    result[i] = atJ;
    result[j] = atI;
  }

  return result;
}
