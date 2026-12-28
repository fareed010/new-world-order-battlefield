/** What each weapon looks like, told apart by what the simulation says of it: its warhead, its damage and its barrels. */

import type { WarheadId } from '@/config/units';

export type RoundLook =
  | { kind: 'bullets'; count: number; gap: number; flash: number; length: number; width: number; tint: readonly [number, number, number]; vapour: number; hit: number }
  | { kind: 'shot'; flash: number; length: number; width: number; tint: readonly [number, number, number]; vapour: number; /** It is squashed against what it hits and goes off over a wide patch of it. */ squash?: true }
  /** `climb`: it goes up first and comes down on the roof, this high for each tile of the way. */
  | { kind: 'missile'; size: number; climb?: number }
  /** Three darts side by side out of one missile, far too fast to follow. */
  | { kind: 'darts'; size: number; apart: number }
  /** A gun's shells: one, or several close together. */
  | { kind: 'shell'; count?: number; gap?: number; flash?: number }
  /** Rockets, each out of the next tube. `rest`: so many seconds more after so many of them, while the next pod takes its turn. */
  | { kind: 'salvo'; count: number; gap: number; size?: number; rest?: { after: number; for: number } };

const rhythms = new WeakMap<RoundLook, readonly number[]>();
/** When each round of a shot leaves, in seconds after the first: the picture and the sound both go by it. */
export function rhythmOf(look: RoundLook): readonly number[] {
  let at = rhythms.get(look);
  if (!at) {
    const count = 'count' in look ? (look.count ?? 1) : 1;
    const gap = 'gap' in look ? (look.gap ?? 0) : 0;
    const rest = look.kind === 'salvo' ? look.rest : undefined;
    at = Array.from({ length: count }, (_, i) => i * gap + (rest ? Math.floor(i / rest.after) * rest.for : 0));
    rhythms.set(look, at);
  }
  return at;
}

/** The looks there are. A nation's own weapon may name one of these, or bring one of its own (src/app/arsenal). */
export const RIFLE = { kind: 'bullets', count: 3, gap: 0.075, flash: 0.17, length: 0.9, width: 0.012, tint: [7, 4.6, 1.7], vapour: 0, hit: 1 } satisfies RoundLook;
/** Belt-fed: more rounds, thicker and redder. */
export const MACHINE_GUN = { kind: 'bullets', count: 5, gap: 0.05, flash: 0.26, length: 1.2, width: 0.017, tint: [9, 3.4, 0.9], vapour: 0, hit: 1.35 } satisfies RoundLook;
/** One heavy bullet, and the thread of vapour it draws. */
export const MARKSMAN = { kind: 'bullets', count: 1, gap: 0, flash: 0.3, length: 2.6, width: 0.012, tint: [8, 7, 5], vapour: 0.1, hit: 2 } satisfies RoundLook;
export const LIGHT_GUN = { kind: 'shot', flash: 0.36, length: 0.9, width: 0.016, tint: [10, 4.4, 1.2], vapour: 0.05 } satisfies RoundLook;
export const TANK_GUN = { kind: 'shot', flash: 0.55, length: 1.5, width: 0.022, tint: [10, 5.2, 1.8], vapour: 0.08 } satisfies RoundLook;
/** A dart too fast to follow: white hot, with the air torn behind it. */
export const LONG_ROD = { kind: 'shot', flash: 0.75, length: 3.2, width: 0.02, tint: [9, 9.5, 11], vapour: 0.2 } satisfies RoundLook;

/** What every nation shares: a nation's own shot comes before it (firedAt, ../arms.ts). */
export function lookOf(warhead: WarheadId, damage: number, barrels: number): RoundLook {
  switch (warhead) {
    case 'small_arms':
      return damage >= 50 ? MARKSMAN : damage >= 20 ? MACHINE_GUN : RIFLE;
    case 'cannon':
      return damage >= 90 ? LONG_ROD : damage < 45 ? LIGHT_GUN : TANK_GUN;
    case 'ap_rocket':
      return { kind: 'missile', size: Math.min(1.25, 0.62 + damage * 0.011) };
    case 'he_shell':
      // Howitzers have one barrel, rocket artillery a block of tubes.
      return barrels > 1 ? { kind: 'salvo', count: 3, gap: 0.13 } : { kind: 'shell' };
  }
}
