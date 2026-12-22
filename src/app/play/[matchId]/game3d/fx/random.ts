/** Random numbers for looks only; the simulation has its own generator. */

let state = 0x1f2e3d4c;

/** 0..1 */
export function rand(): number {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state / 4294967296;
}
export const between = (a: number, b: number): number => a + (b - a) * rand();
/** -1..1 */
export const spread = (): number => rand() * 2 - 1;
