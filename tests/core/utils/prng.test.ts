import { describe, expect, it } from "vitest";
import { createPrng, mulberry32, shuffleWithSeed } from "../../../src/core/utils/prng.js";

describe("PrngUtility", () => {
  describe("mulberry32", () => {
    it("produces identical sequences for the same seed", () => {
      const rngA = mulberry32(42);
      const rngB = mulberry32(42);

      const seqA = Array.from({ length: 20 }, () => rngA());
      const seqB = Array.from({ length: 20 }, () => rngB());

      expect(seqA).toEqual(seqB);
    });

    it("produces different sequences for different seeds", () => {
      const rngA = mulberry32(42);
      const rngB = mulberry32(43);

      const seqA = Array.from({ length: 10 }, () => rngA());
      const seqB = Array.from({ length: 10 }, () => rngB());

      expect(seqA).not.toEqual(seqB);
    });

    it("produces values strictly within [0, 1) across edge seeds", () => {
      for (const seed of [0, 1, -1, 42, 0xffffffff]) {
        const rng = mulberry32(seed);
        for (let i = 0; i < 500; i += 1) {
          const value = rng();
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThan(1);
        }
      }
    });

    it("exposes createPrng producing the same deterministic sequence as mulberry32", () => {
      const a = mulberry32(1337);
      const b = createPrng(1337);

      expect(Array.from({ length: 10 }, () => a())).toEqual(
        Array.from({ length: 10 }, () => b()),
      );
    });

    it("rejects non-finite seeds", () => {
      expect(() => mulberry32(Number.NaN)).toThrow(RangeError);
      expect(() => mulberry32(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    });
  });

  describe("shuffleWithSeed", () => {
    it("is deterministic for a given seed and does not mutate the original array", () => {
      const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
      const snapshot = [...input];

      const shuffled1 = shuffleWithSeed(input, 2025);
      const shuffled2 = shuffleWithSeed(input, 2025);

      expect(shuffled1).toEqual(shuffled2);
      expect(input).toEqual(snapshot);
      expect(shuffled1).not.toBe(input);
    });

    it("preserves all elements and varies permutation across distinct seeds", () => {
      const input = Array.from({ length: 20 }, (_, idx) => `item-${idx}`);

      const shuffledA = shuffleWithSeed(input, 100);
      const shuffledB = shuffleWithSeed(input, 200);

      expect([...shuffledA].sort()).toEqual([...input].sort());
      expect([...shuffledB].sort()).toEqual([...input].sort());
      expect(shuffledA).not.toEqual(input);
      expect(shuffledA).not.toEqual(shuffledB);
    });

    it("handles empty and single-element arrays", () => {
      expect(shuffleWithSeed([], 99)).toEqual([]);
      expect(shuffleWithSeed(["only"], 99)).toEqual(["only"]);
    });

    it("accepts a PRNG function as well as a numeric seed", () => {
      const input = ["A", "B", "C", "D"];
      const bySeed = shuffleWithSeed(input, 77);
      const byFn = shuffleWithSeed(input, mulberry32(77));

      expect(byFn).toEqual(bySeed);
    });
  });
});
