/**
 * What Iran builds: cheap swarms (section 1 of docs/loops/263-native-weapons-and-fpv.md). Base numbers: Iran's own discounts on
 * vehicles and aircraft, longer guns and bigger fights come on top. ./russia.ts says how the prices are measured.
 */

import type { NationalArms } from './types';

export const iran: NationalArms = {
  // A jeep instead of the third rifleman: the first look round, and the first rocket, before there is a factory.
  startingUnits: [
    { unitTypeId: 'mcv', count: 1 },
    { unitTypeId: 'recon_buggy', count: 1 },
    { unitTypeId: 'rifleman', count: 2 },
    { unitTypeId: 'engineer', count: 1 },
  ],
  units: {
    rifleman: {
      name: 'Masaf-2 Rifleman',
      trait: 'Hardest hit',
      description: 'A heavy bullet at a slow beat. Every shot counts, so aim all of them at one target.',
      cost: 95,
      hp: 134,
      weapon: { damage: 24, cooldownTicks: 31 },
    },
    rocket_trooper: {
      name: 'Toophan and Misagh Trooper',
      trait: 'Cheap long reach',
      description: 'Toophan missiles stop vehicles from afar, Misagh is for aircraft. Falls quickly; hits from the front do less.',
      cost: 280,
      hp: 95,
      speed: 13,
      sightTiles: 7,
      weapon: { damage: 55, cooldownTicks: 44, rangeTiles: 7, rangeVs: { air: 6, structure: 6 } },
    },
    recon_buggy: {
      name: 'Safir Jeep',
      trait: 'Hunts tanks',
      description: 'Open jeep with a rocket tube. Fast, cheap and without armour: strike a tank from behind and drive off. Poor against soldiers and light cars.',
      cost: 310,
      hp: 130,
      armor: 0,
      speed: 50,
      weapon: { warhead: 'ap_rocket', damage: 40, cooldownTicks: 42, rangeTiles: 5, vs: { light: 62 } },
    },
    light_tank: {
      name: 'Makran',
      trait: 'Cheapest armour',
      description: 'Long, flat carrier with a quick cannon. Thin plates: send several, and keep them moving.',
      cost: 662,
      hp: 340,
      armor: 18,
      speed: 30,
      weapon: { damage: 27, cooldownTicks: 18 },
    },
    heavy_tank: {
      name: 'Karrar',
      trait: 'Cheapest tank',
      description: 'A big gun for little money. It loads slowly, so let two or three fire at the same target.',
      cost: 1125,
      hp: 660,
      armor: 34,
      speed: 21,
      weapon: { damage: 72, cooldownTicks: 45 },
    },
    zagros_battery: {
      name: 'Fajr-5 Rocket Launcher',
      trait: 'Heavy rockets',
      description: 'Four very big rockets, one after another, each a heavy hit. Slow to reload, and it needs a spotter near the target.',
      cost: 1190,
      weapon: { damage: 110, cooldownTicks: 90 },
    },
    air_guard: {
      name: 'Majid',
      trait: 'Cheapest guard',
      description: 'Heat-seeking missiles for aircraft on a light truck. One is weak: send two together. Nothing for the ground.',
      cost: 480,
      buildTimeTicks: 140,
      hp: 290,
      armor: 8,
      speed: 32,
      sightTiles: 7,
      weapon: { damage: 50, cooldownTicks: 38, rangeTiles: 7 },
    },
    attack_helicopter: {
      name: 'Toufan',
      trait: 'Cheapest gunship',
      description: 'Narrow helicopter with light missiles for targets on the ground. Slow and thin: send it in a group.',
      cost: 1030,
      hp: 292,
      armor: 10,
      speed: 36,
      weapon: { damage: 29, cooldownTicks: 15 },
    },
    gunboat: {
      name: 'Seraj Speedboat',
      trait: 'Fastest boat',
      description: 'Open racing boat with a rocket rack, and the cheapest thing afloat. Attack in a swarm: it cannot take a hit, or shoot at the sky.',
      cost: 360,
      hp: 180,
      armor: 5,
      speed: 48,
      weapon: { warhead: 'ap_rocket', damage: 22, cooldownTicks: 40, targets: ['ground'] },
    },
    destroyer: {
      name: 'Moudge Frigate',
      trait: 'Cheapest warship',
      description: 'Small frigate with a quick gun and missiles for aircraft. It shoots further than it sees, so it needs a spotter. Build two.',
      cost: 980,
      hp: 660,
      armor: 36,
      speed: 18,
      // `navies` adds two tiles to every range of a large ship: two less here than the plan's table says for aircraft.
      weapon: { damage: 66, cooldownTicks: 52, rangeTiles: 7, rangeVs: { air: 4 }, targets: ['ground', 'air'] },
    },
  },
  // Names and words alone: the numbers are everybody's.
  structures: { missile_emplacement: { name: '3rd Khordad Battery', description: 'Three missiles on open rails. Fires at enemy aircraft and armour, weak against infantry.' } },
  superweapon: { name: 'Shahed Wave', description: 'Slow, loud drones fall one after another on a wide area and wear down whoever stays in it.' },
};
