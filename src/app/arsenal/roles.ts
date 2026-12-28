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
