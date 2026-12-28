/**
 * What China builds: a fast start and one hard blow (section 1 of docs/loops/263-native-weapons-and-fpv.md). ./russia.ts is the
 * pattern: base numbers, prices measured by `npm run fights -- --only=slots --with=nativeArms`.
 */

import type { NationalArms } from './types';

export const china: NationalArms = {
  units: {
    rifleman: {
      name: 'QBZ-191 Rifleman',
      trait: 'Trains fastest',
      description: 'A light rifle with quick shots. Squads are ready early: send many before the tanks come.',
      cost: 98,
      buildTimeTicks: 60,
      hp: 120,
      weapon: { damage: 12, cooldownTicks: 16 },
    },
    rocket_trooper: {
      name: 'HJ-12 Missile Trooper',
      trait: 'Quick top attack',
      description: 'Missiles that come down on the roof, so thick front plates do not help. Each hits lighter, but the next follows soon. Also for aircraft.',
      cost: 295,
      weapon: { damage: 40, cooldownTicks: 38, topAttack: true },
    },
    jade_guard: {
      name: 'QLU-11 Grenadier',
      trait: 'Armour on foot',
      description: 'Heavy body armour and a repeating grenade launcher: breaks up squads and light vehicles.',
    },
    recon_buggy: {
      name: 'Mengshi CSK-181',
      trait: 'Shoots from afar',
      description: 'Armoured car with a heavy machine gun. It sees far and opens fire early; keep it at a distance.',
      cost: 410,
      hp: 240,
      armor: 12,
      speed: 44,
      sightTiles: 9,
      weapon: { damage: 14, cooldownTicks: 14, rangeTiles: 5 },
    },
    light_tank: {
      name: 'Type 15 Light Tank',
      trait: 'Quickest tank',
      description: 'A full tank gun on a light hull. Drives round the enemy and hits him from the side; do not trade shots head on.',
      cost: 680,
      hp: 360,
      armor: 24,
      speed: 35,
    },
    heavy_tank: {
      name: 'Type 99A Tank',
      trait: 'Longest reach',
      description: 'Opens fire before other main tanks can answer. Keep that distance: close up it is a tank like the others.',
      cost: 1140,
      hp: 650,
      armor: 34,
      speed: 23,
      weapon: { damage: 66, cooldownTicks: 41, rangeTiles: 6 },
    },
    artillery: {
      name: 'PHL-16 Rocket Artillery',
      trait: 'Far and wide',
      description: 'Two pods of rockets with a wide splash, from very far away. Dear and slow, and it needs a spotter near the target.',
      cost: 1350,
      hp: 280,
      speed: 17,
      weapon: { damage: 88, cooldownTicks: 98, rangeTiles: 12, splashTiles: 2 },
    },
    air_guard: {
      name: 'PGZ-09',
      trait: 'Also hits ground',
      description: 'Two quick guns for aircraft that come close, and for soldiers. Its shells do little to armour.',
      cost: 680,
      buildTimeTicks: 195,
      hp: 400,
      armor: 20,
      speed: 26,
      sightTiles: 6,
      weapon: { warhead: 'small_arms', damage: 14, cooldownTicks: 6, rangeTiles: 6, targets: ['ground', 'air'], vs: { air: 175 } },
    },
    attack_helicopter: {
      name: 'Z-10 Attack Helicopter',
      trait: 'Narrow and fast',
      description: 'In, fire, and out again. Light armour: it does not survive long over missile troops. Only for targets on the ground.',
      cost: 1100,
      hp: 295,
      armor: 14,
      speed: 46,
      weapon: { damage: 32, cooldownTicks: 15 },
    },
    gunboat: {
      name: 'Type 022 Missile Boat',
      trait: 'Hardest hit',
      description: 'All its missiles in one blow, with the longest reach of the small boats. Thin skin and a long reload: fire, then turn away.',
      cost: 560,
      hp: 290,
      armor: 10,
      speed: 36,
      weapon: { warhead: 'ap_rocket', damage: 66, cooldownTicks: 104, rangeTiles: 7 },
    },
    destroyer: {
      name: 'Type 055 Destroyer',
      trait: 'Toughest ship',
      description: 'The dearest ship at sea. Its gun outranges its own sight, so it needs a spotter. Missiles for aircraft.',
      cost: 1900,
      hp: 1350,
      armor: 46,
      // Matches with `navies` add two tiles to every range of a large ship: two less here than the plan's table says for aircraft.
      weapon: { damage: 120, cooldownTicks: 66, rangeTiles: 9, rangeVs: { air: 6 }, targets: ['ground', 'air'] },
    },
  },
  // Names and words alone: the numbers are everybody's.
  structures: { missile_emplacement: { name: 'Hongqi-9 Battery', description: 'Four big missiles, thrown straight up. Fires at enemy aircraft and armour, weak against infantry.' } },
  superweapon: { name: 'Y-20 Airborne Drop', description: 'Big transports drop a full infantry company by parachute, anywhere you can see.' },
};
