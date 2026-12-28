/**
 * What the USA builds: few, dear, exact (section 1 of docs/loops/263-native-weapons-and-fpv.md). Base numbers: national bonuses,
 * longer guns and bigger fights come on top, so no text here names a number of tiles or a price. The numbers are
 * measured in whole matches (`npm run balance -- --with=nativeArms`): even fights of one slot do not make even matches.
 */

import type { NationalArms } from './types';

export const usa: NationalArms = {
  units: {
    rifleman: {
      name: 'M7 Rifleman',
      trait: 'Longest reach',
      description: 'Slow, hard shots from further away than any other rifle. Keep the distance and let them come.',
      cost: 103,
      weapon: { damage: 19, cooldownTicks: 24, rangeTiles: 5 },
    },
    rocket_trooper: {
      name: 'Javelin and Stinger Trooper',
      trait: 'Hits the roof',
      description: 'Javelin does full damage from every side of a vehicle, Stinger is for aircraft. One heavy hit, then a long reload.',
      cost: 338,
      hp: 108,
      weapon: { damage: 84, cooldownTicks: 72, topAttack: true },
    },
    recon_buggy: {
      name: 'JLTV',
      trait: 'Toughest scout',
      description: 'Tall armoured car with a heavy machine gun. It takes a hit and drives home, but it is the slowest scout.',
      cost: 450,
      hp: 312,
      armor: 15,
      speed: 40,
      weapon: { cooldownTicks: 12 },
    },
    light_tank: {
      name: 'M2A4 Bradley',
      trait: 'Missile for tanks',
      description: 'A chain gun for soldiers and light vehicles, a missile for heavy armour. Fires without a pause.',
      cost: 882,
      hp: 400,
      weapon: { damage: 23, cooldownTicks: 15, vs: { heavy: 110 }, missileAt: ['heavy'] },
    },
    heavy_tank: {
      name: 'M1A2 Abrams',
      plural: 'M1A2 Abrams',
      trait: 'Stops two rockets',
      description: 'Shoots two rockets or drones out of the air; both charges come back once nobody hits it for a while. Shells get through. Dear: bring it home for repairs.',
      cost: 1340,
      hp: 770,
      armor: 40,
      speed: 21,
      weapon: { damage: 88, cooldownTicks: 48 },
      guards: { against: ['rocket', 'drone'], charges: 2, refillTicks: 400 },
    },
    artillery: {
      name: 'M142 HIMARS',
      plural: 'M142 HIMARS',
      trait: 'Fastest launcher',
      description: 'Six rockets on one point, then it drives off. Thin skin, long reload, and it needs a spotter near the target.',
      cost: 1145,
      hp: 240,
      armor: 8,
      speed: 30,
      weapon: { damage: 110, cooldownTicks: 104 },
    },
    air_guard: {
      name: 'Sgt Stout',
      trait: 'Rapid missiles',
      description: 'Small missiles for aircraft, one after the other. It cannot fire at anything on the ground.',
    },
    attack_helicopter: {
      name: 'AH-64E Apache',
      trait: 'Heavy missiles',
      description: 'Few missiles, each a heavy hit, from a safe distance. Only for targets on the ground.',
      cost: 1240,
      hp: 370,
      armor: 18,
      speed: 40,
      weapon: { damage: 56, cooldownTicks: 27, rangeTiles: 6 },
    },
    talon_vtol: {
      name: 'F-35B',
      trait: 'Hunts aircraft',
      description: 'Jet that takes off straight up. Its missiles hit aircraft and targets on the ground.',
      cost: 1540,
    },
    gunboat: {
      name: 'Mark VI Patrol Boat',
      trait: 'Rapid guns',
      description: 'Quick boat with guns fore and aft. They hit the shore and aircraft.',
      cost: 600,
      hp: 390,
      armor: 18,
      speed: 36,
      weapon: { damage: 17, cooldownTicks: 12 },
    },
    destroyer: {
      name: 'Arleigh Burke Destroyer',
      trait: 'Guns and missiles',
      description: 'Good at everything: shells for the shore and ships, missiles for aircraft. It outranges its own sight, so it needs a spotter.',
      cost: 1700,
      hp: 1150,
      // Matches with `navies` add two tiles to every range of a large ship: two less here than the plan's table says for aircraft.
      weapon: { damage: 104, cooldownTicks: 60, rangeTiles: 9, rangeVs: { air: 6 }, targets: ['ground', 'air'] },
    },
  },
  // Names and words alone: the numbers are everybody's.
  structures: { missile_emplacement: { name: 'Patriot Battery', description: 'Four slanted boxes of missiles. Fires at enemy aircraft and armour, weak against infantry.' } },
  superweapon: { name: 'B-2 Strike', description: 'A black flying wing crosses over and lays a row of heavy bombs on a small area.' },
};
