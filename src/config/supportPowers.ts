/**
 * Support powers: targeted country abilities with a cooldown, fired from the left HUD.
 * Pure data (integers, ticks at 20 Hz); each country picks two in countries.ts. The engine
 * resolves effects by `kind` only — never by power or country id.
 */

import type { StructureTypeId, UnitTypeId } from '@/shared/types';

/** Effect payloads shared by support powers and superweapons. */
export type PowerEffect =
  /** Instant damage to everything (both sides) within radius of the target tile. */
  | { kind: 'strike'; radiusTiles: number; damage: number }
  /** A zone that damages everything inside it every tick for durationTicks. */
  | { kind: 'damage_over_time'; radiusTiles: number; damagePerTick: number; durationTicks: number }
  /** Units appear around the target tile (must be visible open ground). */
  | { kind: 'spawn'; radiusTiles: number; units: readonly { unitTypeId: UnitTypeId; count: number }[] }
  /** Temporary vision of the area for the user. */
  | { kind: 'reveal'; radiusTiles: number; durationTicks: number }
  /** Instantly restores permille of max hp to own units and structures in radius. */
  | { kind: 'repair'; radiusTiles: number; permille: number }
  /** One own land unit flies from its nation's land to the target tile (src/engine/airlift.ts has the rules). */
  | {
      kind: 'airlift';
      radiusTiles: number;
      cost: number;
      /** It flies at least this far. */
      minTiles: number;
      /** Not hit for this long: no way out of a fight. */
      quietTicks: number;
      /** No hostile unit in view this near the landing. */
      clearTiles: number;
      /** How far from the wanted place a landing is looked for. */
      searchTiles: number;
      /** A fight this recent marks the front. */
      frontTicks: number;
      /** The landed unit's weapon is ready only after this long. */
      landedTicks: number;
    };

export type PowerEffectKind = PowerEffect['kind'];

export type SupportPowerDefinition = {
  id: string;
  name: string;
  description: string;
  /** Ticks between uses; also the initial wait at match start. */
  cooldownTicks: number;
  /** The cooldown only runs while the player owns this completed structure. */
  requiresStructure: StructureTypeId;
} & PowerEffect;

const SECOND = 20;
const power = (p: SupportPowerDefinition): SupportPowerDefinition => p;

export const SUPPORT_POWERS = {
  recon_drone: power({
    id: 'recon_drone',
    name: 'Recon Drone',
    description: 'Reveals a wide area for 20 seconds.',
    kind: 'reveal',
    cooldownTicks: 90 * SECOND,
    requiresStructure: 'radar',
    radiusTiles: 9,
    durationTicks: 20 * SECOND,
  }),
  airstrike: power({
    id: 'airstrike',
    name: 'Airstrike',
    description: 'A bomber run hits a small area hard.',
    kind: 'strike',
    cooldownTicks: 240 * SECOND,
    requiresStructure: 'airfield',
    radiusTiles: 2,
    damage: 450,
  }),
  paratrooper_drop: power({
    id: 'paratrooper_drop',
    name: 'Paratrooper Drop',
    description: 'Drops a rifle squad onto ground you can see.',
    kind: 'spawn',
    cooldownTicks: 180 * SECOND,
    requiresStructure: 'radar',
    radiusTiles: 2,
    units: [
      { unitTypeId: 'rifleman', count: 4 },
      { unitTypeId: 'rocket_trooper', count: 1 },
    ],
  }),
  emergency_repair: power({
    id: 'emergency_repair',
    name: 'Emergency Repair',
    description: 'Field crews restore 40% health to your units and buildings in the area.',
    kind: 'repair',
    cooldownTicks: 150 * SECOND,
    requiresStructure: 'construction_yard',
    radiusTiles: 4,
    permille: 400,
  }),
  /** Every nation's, on top of its own two, in matches with MatchConfig.airlift. */
  airlift: power({
    id: 'airlift',
    name: 'Airlift',
    description: 'Flies one unit from your land to explored ground outside enemy borders, for 300 credits. The unit you ride goes first.',
    kind: 'airlift',
    cooldownTicks: 75 * SECOND,
    requiresStructure: 'construction_yard',
    radiusTiles: 1,
    cost: 300,
    minTiles: 15,
    quietTicks: 5 * SECOND,
    clearTiles: 5,
    searchTiles: 14,
    frontTicks: 60 * SECOND,
    landedTicks: SECOND,
  }),
} as const satisfies Record<string, SupportPowerDefinition>;

export type SupportPowerId = keyof typeof SUPPORT_POWERS;

type AirliftDefinition = Extract<SupportPowerDefinition, { kind: 'airlift' }>;
export const AIRLIFT: AirliftDefinition = SUPPORT_POWERS.airlift as AirliftDefinition;

export function isSupportPowerId(id: unknown): id is SupportPowerId {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(SUPPORT_POWERS, id);
}
