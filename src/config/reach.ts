/**
 * How far a weapon reaches, in whole tiles. The one place that reads WeaponDefinition.rangeTiles and rangeVs: the lint rule
 * `frontline/weapon-tables` refuses it elsewhere in the engine and the app. A weapon in a player's hands (drivenWeapon) goes through the same functions.
 */
import type { WeaponDefinition } from './units';

type Ranged = Pick<WeaponDefinition, 'rangeTiles' | 'rangeVs'>;
/** An Entity, or as much of one as is known. */
export interface ReachTarget {
  readonly kind: 'unit' | 'structure';
  readonly layer: 'ground' | 'air';
}

/** At this target. */
export function reachTo(w: Ranged, target: ReachTarget): number {
  const { rangeVs } = w;
  if (!rangeVs) return w.rangeTiles;
  return (target.kind === 'structure' ? rangeVs.structure : target.layer === 'air' ? rangeVs.air : undefined) ?? w.rangeTiles;
}

/**
 * This weapon can hit that. The one question for every weapon and target: a drone (UnitDefinition.flight) flies in the layer
 * `air`, and only a drone gun can hit it. ESLint `frontline/weapon-tables` refuses `targets.includes(x.layer)` elsewhere.
 */
export const mayHit = (w: Pick<WeaponDefinition, 'targets' | 'spares'>, target: Pick<ReachTarget, 'layer'> & { readonly flight?: object; readonly typeId?: string }): boolean =>
  !target.flight && w.targets.includes(target.layer) && !(w.spares && target.typeId !== undefined && w.spares.includes(target.typeId));

/** At a building, before there is one: whether it outranges a defence. */
export const reachToBuildings = (w: Ranged): number => w.rangeVs?.structure ?? w.rangeTiles;

/** At the ground, and what a card calls its range: what it has against no kind of target in particular. */
export const plainReach = (w: Ranged): number => w.rangeTiles;

/** At whatever it reaches furthest: how far to look for targets. */
export const farthestReach = (w: Ranged): number => (w.rangeVs ? Math.max(...reaches(w)) : w.rangeTiles);

/** Each of its ranges. */
export const reaches = (w: Ranged): number[] => [w.rangeTiles, ...Object.values(w.rangeVs ?? {})];

/** The same change to every range of a weapon. */
export function withReach<W extends Ranged>(w: W, change: (tiles: number) => number): W {
  const { rangeVs } = w;
  return {
    ...w,
    rangeTiles: change(w.rangeTiles),
    ...(rangeVs && { rangeVs: Object.fromEntries(Object.entries(rangeVs).map(([kind, tiles]) => [kind, change(tiles)])) }),
  };
}

/** The furthest a player's own aim carries it (WeaponDefinition.aimedRangeTiles); 0 = no further than drivenWeapon says. */
export const farthestAimed = (w: Ranged & Pick<WeaponDefinition, 'aimedRangeTiles'>): number =>
  w.aimedRangeTiles === undefined ? 0 : farthestReach(w) + w.aimedRangeTiles - w.rangeTiles;
