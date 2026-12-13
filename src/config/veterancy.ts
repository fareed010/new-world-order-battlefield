/**
 * Unit veterancy: units promote from kills (enemy units and structures they personally destroy).
 * Pure integer data; the engine indexes ranks by Entity.rank and never names them.
 */

export interface VeterancyRank {
  name: string;
  /** Total kills needed to reach this rank. */
  killsRequired: number;
  /** Weapon damage percent (100 = base). */
  damagePct: number;
  /** Max hp percent of the unit's base hp; current hp rises by the same amount on promotion. */
  hpPct: number;
  /** Weapon cooldown percent (lower = fires faster). */
  cooldownPct: number;
  /** Self-repair in permille of max hp per second (0 = none). */
  healPermillePerSecond: number;
}

export const VETERANCY_RANKS: readonly VeterancyRank[] = [
  { name: 'Rookie', killsRequired: 0, damagePct: 100, hpPct: 100, cooldownPct: 100, healPermillePerSecond: 0 },
  { name: 'Veteran', killsRequired: 3, damagePct: 115, hpPct: 110, cooldownPct: 90, healPermillePerSecond: 0 },
  { name: 'Elite', killsRequired: 7, damagePct: 130, hpPct: 125, cooldownPct: 80, healPermillePerSecond: 10 },
];

/** Highest rank index whose kill requirement is met. */
export function rankForKills(kills: number): number {
  let r = 0;
  for (let i = 1; i < VETERANCY_RANKS.length; i++) if (kills >= VETERANCY_RANKS[i].killsRequired) r = i;
  return r;
}

/** Player-facing boost summary for a rank, e.g. "+15% damage, +10% HP, 10% faster fire". */
export function describeRank(rank: number): string {
  const r = VETERANCY_RANKS[rank];
  if (!r || rank === 0) return '';
  const parts = [`+${r.damagePct - 100}% damage`, `+${r.hpPct - 100}% HP`, `${100 - r.cooldownPct}% faster fire`];
  if (r.healPermillePerSecond > 0) parts.push('self-repair');
  return parts.join(', ');
}
