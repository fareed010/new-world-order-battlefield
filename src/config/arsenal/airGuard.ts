/** The air defence vehicle every nation has with `nativeArms`: as the nations without a row of their own build it. Its numbers are final: no national bonus, no longer guns, no bigger fights. */

import type { UnitDefinition } from '../units';

export const AIR_GUARD: UnitDefinition = {
  id: 'air_guard',
  name: 'Air Defence Vehicle',
  description: 'Small missiles for aircraft, one after the other. It cannot fire at anything on the ground.',
  category: 'vehicle',
  producedBy: 'war_factory',
  prerequisites: ['war_factory', 'radar'],
  cost: 700,
  buildTimeTicks: 200,
  hp: 380,
  armor: 18,
  armorClass: 'light',
  speed: 29,
  sightTiles: 8,
  weapon: { warhead: 'ap_rocket', damage: 40, rangeTiles: 8, cooldownTicks: 26, targets: ['air'], splashTiles: 0, vs: { air: 250 } },
};
