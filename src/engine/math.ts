/**
 * Deterministic integer math helpers. Inside the simulation, Math.sqrt is only used
 * through isqrt (IEEE-754 sqrt is correctly rounded, and the result is then corrected
 * to the exact integer floor), and every division goes through Math.floor / Math.trunc.
 */

/** floor(sqrt(n)) for a non-negative integer n (exact for n < 2^52). */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}

export function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function sign(v: number): number {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

/** Integer division truncating toward zero. */
export function idiv(a: number, b: number): number {
  return Math.trunc(a / b);
}

// ---------------------------------------------------------------------------
// 32-bit hashing (checksums)
// ---------------------------------------------------------------------------

export const HASH_SEED = 0x811c9dc5;

/** Mix one 32-bit integer into the running hash. Values outside int32 are folded. */
export function hashInt(h: number, v: number): number {
  const lo = v | 0;
  const hi = Math.floor(v / 4294967296) | 0;
  h = Math.imul(h ^ lo, 0x5bd1e995);
  h ^= h >>> 15;
  if (hi !== 0 && hi !== -1) {
    h = Math.imul(h ^ hi, 0x5bd1e995);
    h ^= h >>> 15;
  }
  return h | 0;
}

export function hashString(h: number, s: string): number {
  h = hashInt(h, s.length);
  for (let i = 0; i < s.length; i++) h = hashInt(h, s.charCodeAt(i));
  return h;
}

export function finalizeHash(h: number): number {
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
