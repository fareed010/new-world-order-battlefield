/**
 * What a unit gains while a player drives it (DRIVE / FIRE_AT). Pure integer data: the engine applies it and
 * the client shows it. Percentages: 100 = unchanged.
 */

import type { WeaponDefinition } from './units';

export const DRIVEN_BONUS = {
  /** Weapon range, rounded to whole tiles and always at least one tile more. */
  rangePct: 140,
  damagePct: 125,
  cooldownPct: 80,
  /** Added to its sight, so that it sees what it can hit. */
  sightTiles: 2,
  /** Damage it takes. */
  damageTakenPct: 85,
  /** Its shots into a vehicle's flank and rear. */
  flankDamagePct: 125,
  rearDamagePct: 150,
} as const;

type Gun = Pick<WeaponDefinition, 'damage' | 'rangeTiles' | 'cooldownTicks'>;
const known = new WeakMap<Gun, Gun>();

/** The weapon as it fires from a unit driven by a player (one object per weapon, reused). */
export function drivenWeapon<W extends Gun>(w: W): W {
  let d = known.get(w);
  if (!d) {
    d = {
      ...w,
      damage: Math.max(1, Math.floor((w.damage * DRIVEN_BONUS.damagePct) / 100)),
      rangeTiles: Math.max(w.rangeTiles + 1, Math.floor((w.rangeTiles * DRIVEN_BONUS.rangePct + 50) / 100)),
      cooldownTicks: Math.max(1, Math.floor((w.cooldownTicks * DRIVEN_BONUS.cooldownPct) / 100)),
    };
    known.set(w, d);
  }
  return d as W;
}
