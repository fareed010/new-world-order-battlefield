/**
 * What the United Kingdom builds: tough, steady, sees first (section 1 of docs/loops/263-native-weapons-and-fpv.md). Base numbers:
 * national bonuses, longer guns and bigger fights come on top, so no text here names a number of tiles or a price. The prices are
 * measured: `npm run fights -- --only=slots --with=nativeArms` stays within 15 points of the same table without it.
 */

import type { NationalArms } from './types';

export const united_kingdom: NationalArms = {
  units: {
    rifleman: {
      name: 'L85A3 Rifleman',
      trait: 'Sees furthest',
      description: 'Finds the enemy before it is found, then fires steady single shots. A little slower on its feet.',
      cost: 99,
      hp: 130,
      speed: 14,
      sightTiles: 7,
      weapon: { damage: 17, cooldownTicks: 22 },
    },
    rocket_trooper: {
      name: 'NLAW and Starstreak Trooper',
      trait: 'Aircraft hunter',
      description: 'Starstreak darts hit aircraft from very far. NLAW has to come close to vehicles, but strikes the roof, so it does not matter which side it meets.',
      cost: 280,
      speed: 16,
      sightTiles: 8,
      hp: 93,
      weapon: { damage: 52, cooldownTicks: 49, rangeTiles: 5, rangeVs: { air: 8 }, topAttack: true },
    },
    highland_ranger: {
      name: 'L115A3 Sniper',
      trait: 'Outranges tanks',
      description: 'One man and a long rifle. Hits soldiers and vehicles from afar; keep others in front of him.',
    },
    recon_buggy: {
      name: 'Jackal 2',
      trait: 'Fastest scout',
      description: 'Open patrol car with a heavy machine gun. Sees furthest and gets away, but nothing covers its crew.',
      cost: 410,
      hp: 185,
      armor: 8,
      speed: 52,
      sightTiles: 10,
      weapon: { damage: 20, cooldownTicks: 16 },
    },
    light_tank: {
      name: 'Warrior',
      trait: 'Toughest',
      description: 'Heavy fighting vehicle behind bar armour. Its cannon fires slow, hard beats: it wins by lasting.',
      cost: 790,
      hp: 480,
      armor: 28,
      speed: 27,
      weapon: { damage: 30, cooldownTicks: 21 },
    },
    heavy_tank: {
      name: 'Challenger 2',
      trait: 'Thickest armour',
      description: 'Slow, and very hard to stop from the front. Its squash-head shells break buildings.',
      cost: 1390,
      hp: 800,
      armor: 42,
      speed: 16,
      weapon: { damage: 74, cooldownTicks: 43, vs: { structure: 125 } },
    },
    artillery: {
      name: 'Archer 155 mm Gun',
      trait: 'Fires and leaves',
      description: 'Swedish gun on a lorry, in British service. Quick rounds, then away. Shortest reach of its kind, and it needs a spotter near the target.',
      cost: 960,
      hp: 260,
      armor: 14,
      speed: 26,
      weapon: { damage: 68, cooldownTicks: 54, rangeTiles: 10 },
    },
    air_guard: {
      name: 'Stormer HVM',
      trait: 'Longest reach',
      description: 'Fast darts that hit aircraft hard from far away, then a pause. It cannot fire at anything on the ground.',
      cost: 660,
      buildTimeTicks: 190,
      hp: 340,
      speed: 32,
      sightTiles: 9,
      weapon: { damage: 74, cooldownTicks: 48, rangeTiles: 9 },
    },
    attack_helicopter: {
      name: 'Wildcat with Martlet',
      plural: 'Wildcats with Martlet',
      trait: 'Hits aircraft too',
      description: 'Light, quick helicopter with many small missiles, for targets on the ground and in the air.',
      cost: 1090,
      hp: 330,
      speed: 45,
      weapon: { damage: 23, cooldownTicks: 11, targets: ['ground', 'air'] },
    },
    gunboat: {
      name: 'River-class Patrol Ship',
      trait: 'Slow but tough',
      description: 'A small ship among boats: toughest of them, and it sees far. Its cannon hits the shore and aircraft.',
      cost: 690,
      hp: 520,
      armor: 22,
      speed: 24,
      sightTiles: 10,
      weapon: { damage: 30, cooldownTicks: 22 },
    },
    destroyer: {
      name: 'Type 45 Destroyer',
      trait: 'Guards the sky',
      description: 'Its missiles reach aircraft far beyond its gun. Weaker against the shore, and it needs a spotter to fire at full range.',
      cost: 1640,
      hp: 1020,
      speed: 17,
      // Matches with `navies` add two tiles to every range of a large ship: two less here than the plan's table says for aircraft.
      weapon: { damage: 80, cooldownTicks: 52, rangeVs: { air: 9 }, targets: ['ground', 'air'] },
    },
  },
  // Names and words alone: the numbers are everybody's.
  structures: { missile_emplacement: { name: 'Sky Sabre Battery', description: 'Eight slim missiles in one block. Fires at enemy aircraft and armour, weak against infantry.' } },
  superweapon: { name: 'Storm Shadow Salvo', description: 'Cruise missiles come in low from one side and strike a wide area.' },
};
