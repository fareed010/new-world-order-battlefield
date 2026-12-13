/**
 * Mulberry32 seeded PRNG. The only source of randomness allowed inside /src/engine
 * (never Math.random()). Its 32-bit state is part of the simulation state and checksum.
 */
export class Mulberry32 {
  /** Current uint32 state. */
  state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Next uint32 in [0, 2^32). */
  nextU32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** Integer in [0, maxExclusive). Returns 0 when maxExclusive <= 0. */
  nextInt(maxExclusive: number): number {
    if (maxExclusive <= 0) return 0;
    return this.nextU32() % maxExclusive;
  }

  /** Integer in [min, max] inclusive. */
  range(min: number, max: number): number {
    return min + this.nextInt(max - min + 1);
  }
}
