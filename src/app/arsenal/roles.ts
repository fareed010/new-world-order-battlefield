/** What a slot is for, in the same words for every nation: large on the card over the weapon's own name, and in every order. */

import type { TheatreUnitId } from '@/config/theatre/types';
import type { SlotId } from './arms';

/** Of one, and of several; the card says the first, unless it shows a troop. */
const WORDS: Readonly<Record<SlotId, readonly [one: string, several: string, card?: 'several']>> = {
  rifleman: ['rifle squad', 'rifle squads'],
  rocket_trooper: ['missile trooper', 'missile troops', 'several'],
  jade_guard: ['grenadier', 'grenadiers'],
  highland_ranger: ['sniper', 'snipers'],
  recon_buggy: ['scout', 'scouts'],
  light_tank: ['light armour', 'light armour'],
  heavy_tank: ['main tank', 'main tanks'],
  artillery: ['artillery', 'artillery'],
  volna_battery: ['artillery', 'artillery'],
  zagros_battery: ['artillery', 'artillery'],
  air_guard: ['air defence', 'air defence'],
  attack_helicopter: ['attack helicopter', 'attack helicopters'],
  talon_vtol: ['strike jet', 'strike jets'],
  gunboat: ['patrol boat', 'patrol boats'],
  destroyer: ['warship', 'warships'],
  drone_team: ['drone team', 'drone teams'],
  fpv_drone: ['drone', 'drones'],
};

export const inOrders = (id: SlotId, count: number): string => WORDS[id][count === 1 ? 0 : 1];
const onCard = (id: SlotId): string => inOrders(id, WORDS[id][2] ? 2 : 1).replace(/^./, (c) => c.toUpperCase());
export const ROLES = Object.fromEntries((Object.keys(WORDS) as SlotId[]).map((id) => [id, onCard(id)])) as Readonly<Record<SlotId, string>>;

/** Of the units that only World Crisis has, where a side has a name for them. */
export const CRISIS_ROLES = {
  missile_boat: 'Missile boat',
  ballistic_launcher: 'Ballistic launcher',
  cruise_launcher: 'Cruise launcher',
  drone_launcher: 'Drone launcher',
} as const satisfies Partial<Record<TheatreUnitId, string>>;
