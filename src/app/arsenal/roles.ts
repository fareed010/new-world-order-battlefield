/** What a slot is for, in the same words for every nation: large on the card, over the weapon's own name. */

import type { SlotId } from './arms';

export const ROLES: Readonly<Record<SlotId, string>> = {
  rifleman: 'Rifle squad',
  rocket_trooper: 'Missile troops',
  jade_guard: 'Grenadier',
  highland_ranger: 'Sniper',
  recon_buggy: 'Scout',
  light_tank: 'Light armour',
  heavy_tank: 'Main tank',
  artillery: 'Long-range fire',
  volna_battery: 'Long-range fire',
  zagros_battery: 'Long-range fire',
  air_guard: 'Air defence',
  attack_helicopter: 'Attack helicopter',
  talon_vtol: 'Strike jet',
  gunboat: 'Patrol boat',
  destroyer: 'Warship',
};

/** The same in an order: of one, and of several. */
const IN_ORDERS: Readonly<Record<SlotId, readonly [one: string, several: string]>> = {
  rifleman: ['rifle squad', 'rifle squads'],
  rocket_trooper: ['missile trooper', 'missile troops'],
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
};
export const inOrders = (id: SlotId, count: number): string => IN_ORDERS[id][count === 1 ? 0 : 1];
