/** How much larger than life soldiers and machines are drawn when the player looks down on them from a height. */

const ramp = (x: number, from: number, to: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * What the two climbs add: the first is over where fights are commanded from, the second goes on for as long as single
 * units can still be told apart. A soldier is far smaller than his tank, so he gets more.
 */
const ADDS = { foot: [0.85, 0.6], machine: [0.36, 0.32] } as const;
const COMMAND = [2.5, 9.5] as const;
const HIGH = [12, 36] as const;

/** How far the player is up to where he commands from at `height` tiles over the ground: 0 = life size, 1 = as large as reads from there. */
export const fromAbove = (height: number): number => ramp(height, COMMAND[0], COMMAND[1]);

/** Times life size at `height` tiles over the ground; exactly 1 near the ground, and without a step anywhere. */
export function drawnScale(onFoot: boolean, height: number): number {
  const [near, far] = onFoot ? ADDS.foot : ADDS.machine;
  return 1 + near * ramp(height, COMMAND[0], COMMAND[1]) + far * ramp(height, HIGH[0], HIGH[1]);
}
