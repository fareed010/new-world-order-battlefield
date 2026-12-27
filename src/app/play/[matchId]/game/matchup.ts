/**
 * Attack matchup for the order hover (polish loop 44): how well the selected units' weapons do against
 * a target, from the same tables the simulation uses (WARHEAD_VS, then the target's armour). Display
 * only: never read by the sim.
 */
import { WARHEAD_VS, type DamageClass, type UnitDefinition, type WarheadId } from '@/config/units';

export type AttackEffect = 'strong' | 'ok' | 'weak';

/** Average effective damage percent at or above this reads 'strong'. */
export const ATTACK_STRONG_PCT = 100;
/** At or below this reads 'weak'. */
export const ATTACK_WEAK_PCT = 40;

/**
 * Grade `warheads` (one per armed selected unit that can hit the target) against a target of class
 * `cls` with `armor` percent: the average of WARHEAD_VS[warhead][cls] * (100 - armor) / 100. `hunts`: percent
 * of its damage that each does to this very type (UnitDefinition.hunts), 100 where it is left out.
 */
export function attackEffect(warheads: readonly WarheadId[], cls: DamageClass, armor: number, hunts: readonly number[] = []): AttackEffect | null {
  if (!warheads.length) return null;
  let sum = 0;
  warheads.forEach((w, i) => (sum += (WARHEAD_VS[w][cls] * (100 - Math.min(100, Math.max(0, armor))) * (hunts[i] ?? 100)) / 10_000));
  const avg = sum / warheads.length;
  return avg >= ATTACK_STRONG_PCT ? 'strong' : avg <= ATTACK_WEAK_PCT ? 'weak' : 'ok';
}

/** One-time hint after a weak matchup: what does beat this class (worded from WARHEAD_VS). */
export const COUNTER_HINT: Readonly<Record<DamageClass, string>> = {
  none: 'rifles, machine guns and tank guns beat infantry',
  light: 'rockets and tank guns beat light vehicles',
  heavy: 'rockets and tank guns beat armour',
  air: 'rockets and anti-air beat aircraft',
  structure: 'artillery and tank guns beat buildings',
};

/** Which of a side's own ships beat a ship, in a sentence, or null: for ships the hint for land has no answer. */
export function hunters(units: Readonly<Partial<Record<string, UnitDefinition>>>, typeId: string, cls: DamageClass, armor: number): string | null {
  const names = Object.values(units).flatMap((u) => (u?.movement === 'naval' && u.weapon?.targets.includes('ground') && attackEffect([u.weapon.warhead], cls, armor, [u.hunts?.[typeId] ?? 100]) === 'strong' ? [`${u.name.toLowerCase()}s`] : []));
  return names.length ? `${names.join(' and ')} beat them` : null;
}

/** "Destroyers barely scratch Submarines. Missile boats beat them." Both names in the plural. */
export const weakText = (units: string, target: string, hint: string): string => `Weak matchup: ${units} barely scratch ${target}. ${hint[0].toUpperCase()}${hint.slice(1)}`;
