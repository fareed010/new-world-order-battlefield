/**
 * What Russia builds: mass and reach (section 1 of docs/loops/263-native-weapons-and-fpv.md). Base numbers: national bonuses,
 * longer guns and bigger fights come on top, so no text here names a number of tiles or a price. The numbers are
 * measured in whole matches (`npm run balance -- --with=nativeArms`): even fights of one slot do not make even matches.
 */

import type { NationalArms } from './types';

export const russia: NationalArms = {
  units: {
    rifleman: {
      name: 'AK-12 Rifleman',
      trait: 'Cheapest rifle',
      description: 'Light, quick bursts. Trains fast and comes in numbers, but falls sooner than other riflemen.',
      cost: 80,
      buildTimeTicks: 80,
      hp: 112,
      weapon: { damage: 11, cooldownTicks: 16 },
    },
    rocket_trooper: {
      name: 'Kornet and Verba Trooper',
      trait: 'Outranges tanks',
      description: 'Kornet missiles for vehicles, Verba for aircraft, both from afar. Slow on its feet; hits from the front do less.',
      cost: 308,
      hp: 118,
      speed: 11,
      sightTiles: 7,
      weapon: { damage: 67, cooldownTicks: 60, rangeTiles: 7, rangeVs: { structure: 6 } },
    },
    recon_buggy: {
      name: 'Tigr-M',
      trait: 'Quick gun',
      description: 'Fast armoured car with a remote machine gun. Thin plates: it finds the enemy and leaves.',
      cost: 408,
      hp: 218,
      armor: 8,
      speed: 47,
      weapon: { damage: 10, cooldownTicks: 8 },
    },
    light_tank: {
      name: 'BMP-3',
      trait: 'Breaks buildings',
      description: 'A big gun on a thin hull: heavy shells for walls and vehicles, a quick cannon for soldiers.',
      cost: 648,
      hp: 335,
      armor: 20,
      speed: 30,
      weapon: { damage: 52, cooldownTicks: 31, vs: { structure: 110 } },
    },
    heavy_tank: {
      name: 'T-90M',
      trait: 'Comes in numbers',
      description: 'A full battle tank for less money. One alone is outgunned: send several.',
      cost: 1030,
      hp: 590,
      armor: 32,
      speed: 22,
      weapon: { damage: 60, cooldownTicks: 37 },
    },
    volna_battery: {
      name: 'Tornado-S Rocket Battery',
      plural: 'Tornado-S Rocket Batteries',
      trait: 'Wide splash',
      description: 'Twelve rockets saturate a place from far away. Slow to reload, and it needs a spotter near the target.',
      cost: 1040,
      weapon: { damage: 84, cooldownTicks: 100, rangeTiles: 12 },
    },
    air_guard: {
      name: 'Pantsir-S1',
      trait: 'Heavy missiles',
      description: 'Heavy missiles for aircraft, in quick order. Thin plates and slow: keep it behind the tanks. Nothing for the ground.',
      cost: 740,
      buildTimeTicks: 215,
      hp: 400,
      armor: 10,
      speed: 24,
      weapon: { damage: 54, cooldownTicks: 28 },
    },
    attack_helicopter: {
      name: 'Ka-52',
      trait: 'Longest reach',
      description: 'Heavy missiles from further away than any other helicopter. Slow, and only for targets on the ground.',
      cost: 1190,
      hp: 395,
      armor: 20,
      speed: 37,
      weapon: { damage: 64, cooldownTicks: 32, rangeTiles: 7 },
    },
    gunboat: {
      name: 'Raptor Patrol Boat',
      trait: 'Armoured cabin',
      description: 'Racing boat with a steel cabin. Its machine gun hits the shore and aircraft.',
      cost: 540,
      hp: 340,
      armor: 28,
      speed: 40,
      weapon: { damage: 20, cooldownTicks: 17 },
    },
    destroyer: {
      name: 'Admiral Gorshkov Frigate',
      trait: 'Longest reach',
      description: 'A small hull with the hardest single hit at sea. It outranges its own sight, so it needs a spotter. Missiles for aircraft.',
      cost: 1280,
      hp: 860,
      armor: 42,
      speed: 18,
      // Matches with `navies` add two tiles to every range of a large ship: two less here than the plan's table says for aircraft.
      weapon: { damage: 138, cooldownTicks: 96, rangeTiles: 10, rangeVs: { air: 5 }, targets: ['ground', 'air'] },
    },
  },
  // Names and words alone: the numbers are everybody's.
  structures: { missile_emplacement: { name: 'S-400 Battery', description: 'Four tall tubes under a radar tower. Fires at enemy aircraft and armour, weak against infantry.' } },
  superweapon: { name: 'Iskander Salvo', description: 'Missiles fall steeply on a wide area, two by two. Hits very hard and takes long to charge.' },
};
