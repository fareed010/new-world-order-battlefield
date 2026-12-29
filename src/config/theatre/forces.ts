/** Units and structures of World Crisis (docs/theatre-design.md, section 8): the same for both sides but for SIDE_NUMBERS and their names (./arms.ts). */
import type { CountryId, StructureTypeId, UnitTypeId } from '@/shared/types';
import { armedAgainstDrones, commonUnits, getCountryTechTree, type CountryTechTree, type ResolvedUnit } from '../countries';
import type { BaseStructureId, StructureDefinition } from '../structures';
import type { BaseUnitId, UnitDefinition, WeaponDefinition } from '../units';
import { THEATRE_ARMS } from './arms';
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_GROUND, CHAIR_NAVY } from './chairs';
import { THEATRE_DRONES, theatreDrones, theatreGuard } from './drones';
import type { TheatreStructureId, TheatreUnitId } from './types';

const GROUND_UNITS = ['rifleman', 'rocket_trooper', 'recon_buggy', 'light_tank', 'heavy_tank', 'artillery'] as const;
const LAUNCHERS = ['ballistic_launcher', 'cruise_launcher', 'drone_launcher'] as const;
const SHIPS = ['missile_boat', 'destroyer', 'submarine', 'landing_group'] as const;

const unit = (u: Omit<UnitDefinition, 'prerequisites'>): UnitDefinition => ({ ...u, prerequisites: [] });

/** Units that only this mode has, and `destroyer`, whose stats differ from the ordinary one's. */
export const THEATRE_UNITS: Readonly<Record<TheatreUnitId | 'destroyer', UnitDefinition>> = {
  ballistic_launcher: unit({
    id: 'ballistic_launcher', name: 'Ballistic Launcher', description: 'Hidden truck with two ballistic missiles: very fast, hard to stop.',
    category: 'vehicle', producedBy: 'war_factory', cost: 900, buildTimeTicks: 400, hp: 260, armor: 10, armorClass: 'light', speed: 22, sightTiles: 4,
    weapon: null, duty: CHAIR_AIR, stealth: true, launches: { ballistic: 2 },
  }),
  cruise_launcher: unit({
    id: 'cruise_launcher', name: 'Cruise Launcher', description: 'Hidden truck with four cruise missiles: low, precise, slow to be seen.',
    category: 'vehicle', producedBy: 'war_factory', cost: 800, buildTimeTicks: 360, hp: 260, armor: 10, armorClass: 'light', speed: 24, sightTiles: 4,
    weapon: null, duty: CHAIR_AIR, stealth: true, launches: { cruise: 4 },
  }),
  drone_launcher: unit({
    id: 'drone_launcher', name: 'Drone Launcher', description: 'Hidden truck with six cheap attack drones.',
    category: 'vehicle', producedBy: 'war_factory', cost: 500, buildTimeTicks: 260, hp: 200, armor: 0, armorClass: 'light', speed: 26, sightTiles: 4,
    weapon: null, duty: CHAIR_AIR, stealth: true, launches: { drone: 6 },
  }),
  missile_boat: unit({
    id: 'missile_boat', name: 'Missile Boat', description: 'Fast, cheap attack boat. Lays mines.',
    category: 'naval', producedBy: 'naval_yard', cost: 500, buildTimeTicks: 240, hp: 380, armor: 15, armorClass: 'light', speed: 38, sightTiles: 7,
    weapon: { warhead: 'ap_rocket', damage: 60, rangeTiles: 7, cooldownTicks: 50, targets: ['ground'], splashTiles: 0 }, movement: 'naval', duty: CHAIR_NAVY,
  }),
  destroyer: unit({
    id: 'destroyer', name: 'Destroyer', description: 'Heavy warship with four cruise missiles, its own air defence and depth charges against submarines.',
    category: 'naval', producedBy: 'naval_yard', cost: 1300, buildTimeTicks: 460, hp: 1300, armor: 45, armorClass: 'heavy', speed: 20, sightTiles: 9,
    weapon: { warhead: 'he_shell', damage: 90, rangeTiles: 9, cooldownTicks: 55, targets: ['ground'], splashTiles: 1 }, movement: 'naval', duty: CHAIR_NAVY,
    launches: { cruise: 4 }, airDefence: 'medium', hunts: { submarine: 270 },
  }),
  submarine: unit({
    id: 'submarine', name: 'Submarine', description: 'Hidden hunter of ships, with two cruise missiles.',
    category: 'naval', producedBy: 'naval_yard', cost: 1000, buildTimeTicks: 420, hp: 520, armor: 25, armorClass: 'heavy', speed: 17, sightTiles: 6,
    weapon: { warhead: 'ap_rocket', damage: 160, rangeTiles: 5, cooldownTicks: 90, targets: ['ground'], splashTiles: 0 }, movement: 'naval', duty: CHAIR_NAVY,
    stealth: true, naturalPrey: 'ships', hunts: { destroyer: 230, carrier: 230 }, launches: { cruise: 2 },
  }),
  carrier: unit({
    id: 'carrier', name: 'Carrier', description: 'A floating air base. It cannot be replaced.',
    category: 'naval', producedBy: 'naval_yard', cost: 8000, buildTimeTicks: 1, hp: 2600, armor: 25, armorClass: 'light', speed: 14, sightTiles: 9,
    weapon: null, movement: 'naval', duty: CHAIR_NAVY, launches: { strike_jet: 6, fighter: 4, recon_drone: 2, drone: 8 }, airDefence: 'long',
  }),
  landing_group: unit({
    id: 'landing_group', name: 'Landing Group', description: 'A transport with two light tanks, two riflemen and a rocket trooper aboard.',
    category: 'naval', producedBy: 'naval_yard', cost: 1800, buildTimeTicks: 600, hp: 550, armor: 25, armorClass: 'light', speed: 32, sightTiles: 6,
    weapon: null, movement: 'naval', transportCapacity: 5, duty: CHAIR_GROUND,
    carries: [{ unitTypeId: 'light_tank', count: 2 }, { unitTypeId: 'rifleman', count: 2 }, { unitTypeId: 'rocket_trooper', count: 1 }],
  }),
};

const base = (s: Pick<StructureDefinition, 'id' | 'name' | 'description' | 'cost' | 'hp' | 'armor' | 'footprint' | 'sightTiles'> & Partial<StructureDefinition>): StructureDefinition => ({
  role: 'support', buildable: false, prerequisites: [], buildTimeTicks: 0, power: 0, productionQueue: null, freeUnit: null, duty: CHAIR_DEFENCE, ...s,
});

/** `cost` is the price, or the value of a base that cannot be bought. */
export const THEATRE_STRUCTURES: Readonly<Record<TheatreStructureId, StructureDefinition>> = {
  command_centre: base({ id: 'command_centre', name: 'Command Centre', description: 'Leads the war from here. Losing it hurts the will to fight.', cost: 6000, hp: 3200, armor: 40, footprint: { w: 3, h: 3 }, sightTiles: 7 }),
  air_base: base({
    id: 'air_base', name: 'Air Base', description: 'Jets, drones and helicopters. In a friendly state it also takes in ground forces.', cost: 3000, hp: 2200, armor: 25,
    footprint: { w: 4, h: 3 }, sightTiles: 7, role: 'production', productionQueue: 'airfield', launches: { strike_jet: 6, fighter: 4, recon_drone: 2, drone: 6 },
  }),
  naval_base: base({
    id: 'naval_base', name: 'Naval Base', description: 'Builds and repairs ships.', cost: 2400, hp: 2000, armor: 25, footprint: { w: 3, h: 3 }, sightTiles: 7,
    role: 'production', productionQueue: 'naval_yard', placement: 'water', repairsUnitsTiles: 5,
  }),
  fleet_anchorage: base({
    id: 'fleet_anchorage', name: 'Fleet Anchorage', description: 'Supply ships at anchor: the fleet is built, repaired and fed from here.', cost: 6000, hp: 3600, armor: 30, footprint: { w: 3, h: 3 }, sightTiles: 9,
    repairsUnitsTiles: 5, role: 'production', productionQueue: 'naval_yard', placement: 'water', airDefence: 'long',
  }),
  army_base: base({ id: 'army_base', name: 'Army Base', description: 'Trains and equips ground forces.', cost: 2000, hp: 1800, armor: 25, footprint: { w: 3, h: 2 }, sightTiles: 6, role: 'production', productionQueue: 'war_factory' }),
  missile_garrison: base({ id: 'missile_garrison', name: 'Missile Garrison', description: 'Builds launchers and reloads those nearby faster.', cost: 2400, hp: 2400, armor: 45, footprint: { w: 3, h: 2 }, sightTiles: 5, role: 'production', productionQueue: 'war_factory' }),
  early_radar: base({ id: 'early_radar', name: 'Early Warning Radar', description: 'Sees launches from far away.', cost: 900, buildTimeTicks: 300, hp: 700, armor: 10, footprint: { w: 2, h: 2 }, sightTiles: 8, buildable: true }),
  oil_terminal: base({ id: 'oil_terminal', name: 'Oil Terminal', description: 'Earns money while it stands and its sea lane is open.', cost: 1500, hp: 1200, armor: 10, footprint: { w: 2, h: 2 }, sightTiles: 5 }),
  sea_post: base({
    id: 'sea_post', name: 'Sea Post', description: 'Watches the strait. Hold it with ground units beside it for 20 seconds.', cost: 500, hp: 800, armor: 40, footprint: { w: 1, h: 1 }, sightTiles: 6,
    role: 'tech', tech: { kind: 'territory', radiusTiles: 0, captureRadiusTiles: 3, captureTicks: 400 },
  }),
  sam_point: base({ id: 'sam_point', name: 'Point Defence', description: 'Short range. Cheap shots against drones and cruise missiles.', cost: 500, buildTimeTicks: 200, hp: 500, armor: 25, footprint: { w: 1, h: 1 }, sightTiles: 5, role: 'defense', buildable: true, airDefence: 'point' }),
  sam_medium: base({ id: 'sam_medium', name: 'Medium Battery', description: 'Covers a region against jets and cruise missiles.', cost: 1300, buildTimeTicks: 360, hp: 650, armor: 15, footprint: { w: 2, h: 2 }, sightTiles: 6, role: 'defense', buildable: true, airDefence: 'medium' }),
  sam_long: base({ id: 'sam_long', name: 'Long-Range Battery', description: 'The best answer to ballistic missiles.', cost: 2400, buildTimeTicks: 500, hp: 700, armor: 15, footprint: { w: 2, h: 2 }, sightTiles: 7, role: 'defense', buildable: true, airDefence: 'long' }),
  forward_base: base({
    id: 'forward_base', name: 'Forward Base', description: 'A small base of your own, also in a state that lets you in.', cost: 2200, buildTimeTicks: 500, hp: 1200, armor: 20, footprint: { w: 3, h: 2 }, sightTiles: 6,
    role: 'production', productionQueue: 'war_factory', buildable: true, launches: { strike_jet: 3, fighter: 2, recon_drone: 1, drone: 6 },
  }),
};

/** Who trains ground forces also trains a drone team, in a match with drones. */
const withTeam = (builds: Readonly<Record<StructureTypeId, readonly UnitTypeId[]>>) => Object.fromEntries(Object.entries(builds).map(([id, list]) => [id, list.includes('rifleman') ? [...list, 'drone_team'] : list]));

/** What each kind of base produces. */
export const THEATRE_BUILDS: Readonly<Record<StructureTypeId, readonly UnitTypeId[]>> = {
  army_base: GROUND_UNITS,
  forward_base: [...GROUND_UNITS, ...LAUNCHERS],
  air_base: ['attack_helicopter'],
  missile_garrison: LAUNCHERS,
  naval_base: SHIPS,
  fleet_anchorage: SHIPS,
};
/** An air base in a state that opened it also takes in ground forces. */
export const THEATRE_BUILDS_ABROAD: Readonly<Record<StructureTypeId, readonly UnitTypeId[]>> = { air_base: [...THEATRE_BUILDS.air_base, ...GROUND_UNITS] };

/** The model that stands in for a type that has none of its own yet. */
export const MODEL_FALLBACK: Readonly<Record<TheatreUnitId, BaseUnitId> & Record<TheatreStructureId, BaseStructureId>> = {
  ballistic_launcher: 'artillery',
  cruise_launcher: 'artillery',
  drone_launcher: 'artillery',
  missile_boat: 'gunboat',
  submarine: 'gunboat',
  carrier: 'destroyer',
  landing_group: 'hover_transport',
  command_centre: 'construction_yard',
  air_base: 'airfield',
  naval_base: 'naval_yard',
  fleet_anchorage: 'naval_yard',
  army_base: 'war_factory',
  missile_garrison: 'war_factory',
  early_radar: 'radar',
  oil_terminal: 'refinery',
  sea_post: 'border_checkpoint',
  sam_point: 'missile_emplacement',
  sam_medium: 'missile_emplacement',
  sam_long: 'missile_emplacement',
  forward_base: 'barracks',
};

type Same = 'id' | 'name' | 'category' | 'producedBy' | 'prerequisites' | 'weapon' | 'duty';
/** How a side's own weapon differs from the common one of its slot. */
interface Differs<T> {
  /** On its card, in at most four words, and true: src/app/arsenal/__checks__/crisisArms.ts. */
  trait: string;
  is: T & { description: string };
}
export interface SideNumbers {
  units: Readonly<Partial<Record<(typeof GROUND_UNITS)[number] | TheatreUnitId | 'destroyer', Differs<Partial<Omit<UnitDefinition, Same>>> & { weapon?: Partial<WeaponDefinition> }>>>;
  /** Not its strength: a base that stands from the start has that of THEATRE_STRUCTURES. */
  structures: Readonly<Partial<Record<TheatreStructureId, Differs<Partial<Pick<StructureDefinition, 'cost' | 'buildTimeTicks' | 'airDefence'>>>>>>;
}
/**
 * Pairs of equal worth: what is in one side's row is in the other's as well. Whoever changes a number measures both sides again
 * (engine/__checks__/crisisPairs.ts, `npm run crisis -- --matches=200`): 45 to 55% of the matches each.
 */
export const SIDE_NUMBERS: Readonly<Partial<Record<CountryId, SideNumbers>>> = {
  usa: {
    units: {
      recon_buggy: {
        trait: 'Tougher scout',
        is: { description: 'Tall armoured car with a heavy machine gun. It takes a hit and drives home.', cost: 330, hp: 380, armor: 15, speed: 40 },
        weapon: { cooldownTicks: 12 },
      },
      heavy_tank: {
        trait: 'Stops rockets',
        is: {
          description: 'Shoots two rockets or drones out of the air; both charges come back once nobody hits it for a while. Shells get through.',
          cost: 940, hp: 970, armor: 38, speed: 21, guards: { against: ['rocket', 'drone'], charges: 2, refillTicks: 400 },
        },
        weapon: { damage: 84, cooldownTicks: 48 },
      },
      missile_boat: {
        trait: 'Tougher boat',
        is: { description: 'Patrol boat that stays and fights: slower, with thicker sides. Lays mines.', cost: 570, hp: 425, armor: 17, speed: 35 },
      },
    },
    structures: {
      sam_point: { trait: 'Stops swarms', is: { description: 'Guns and missiles on one vehicle: many shots at once against drones that come close.', cost: 520, airDefence: 'point' } },
    },
  },
  iran: {
    units: {
      recon_buggy: {
        trait: 'Hunts tanks',
        is: { description: 'Open jeep with a rocket tube. Fast and cheap, without armour: strike a tank and drive off.', cost: 235, hp: 165, armor: 0, speed: 52 },
        weapon: { warhead: 'ap_rocket', damage: 40, rangeTiles: 6, aimedRangeTiles: 10, cooldownTicks: 42, vs: { light: 62 } },
      },
      heavy_tank: {
        trait: 'Cheaper tank',
        is: { description: 'A big gun for little money. Let two or three fire at the same target.', cost: 810, hp: 825, armor: 34, speed: 21 },
        weapon: { cooldownTicks: 43 },
      },
      missile_boat: {
        trait: 'Faster boat',
        is: { description: 'Small, quick missile boat with thin sides: strike together and be gone. Lays mines.', cost: 485, hp: 360, armor: 14, speed: 43 },
      },
    },
    structures: {
      sam_point: { trait: 'Longer reach', is: { description: 'Missiles only: fewer at once, but they meet what comes in further out. No use against helicopters.', cost: 480, airDefence: 'point_far' } },
    },
  },
};

const cache = new Map<string, CountryTechTree>();

/** The tree of a side: its own names, no national bonus, no support powers, no prerequisites. Frozen and cached. */
export function theatreTechTree(countryId: CountryId, drones = false): CountryTechTree {
  const key = `${countryId}/${drones}`;
  const known = cache.get(key);
  if (known) return known;
  const usual = getCountryTechTree(countryId, null, { navies: false, longGuns: true, bigFights: true, finalRules: true, nativeArms: false, drones: false });
  const plain = commonUnits([...GROUND_UNITS, 'attack_helicopter', 'hover_transport']);
  const units: Record<UnitTypeId, ResolvedUnit> = {};
  for (const id of Object.keys(plain)) units[id] = { ...plain[id], prerequisites: [], duty: id === 'attack_helicopter' ? CHAIR_AIR : CHAIR_GROUND };
  units.attack_helicopter = { ...units.attack_helicopter, cost: 1000, buildTimeTicks: 320 };
  for (const [id, u] of Object.entries(THEATRE_UNITS)) units[id] = { ...u, exclusive: false, replaces: null, appliedModifiers: [] };
  const differs = SIDE_NUMBERS[countryId];
  for (const [id, { is, weapon }] of Object.entries(differs?.units ?? {})) units[id] = { ...units[id], ...is, weapon: units[id].weapon && { ...units[id].weapon, ...weapon } };
  const own = THEATRE_ARMS[countryId];
  for (const [id, n] of Object.entries(own?.units ?? {})) if (own && n) units[id] = { ...units[id], name: n.name, native: { nation: own.nation, ...(differs?.units[id as TheatreUnitId] && { trait: differs.units[id as TheatreUnitId]!.trait }), ...(n.as && { as: n.as }) } };
  const structures: Record<StructureTypeId, StructureDefinition> = { ...THEATRE_STRUCTURES };
  for (const [id, { is }] of Object.entries(differs?.structures ?? {})) structures[id] = { ...structures[id], ...is };
  for (const [id, { name }] of Object.entries(own?.structures ?? {})) structures[id] = Object.freeze({ ...structures[id], name });
  if (drones) {
    for (const id of Object.keys(units)) units[id] = armedAgainstDrones(units[id], theatreGuard(countryId, id));
    const { team, drone } = theatreDrones(countryId);
    Object.assign(units, { [team.id]: team, [drone.id]: drone });
    structures.sam_point = armedAgainstDrones(structures.sam_point, { jamsTiles: THEATRE_DRONES.jamTiles, says: 'Close by, hostile FPV drones lose their signal.' });
  }
  const unitIds = Object.keys(units).sort();
  const tree: CountryTechTree = {
    countryId: usual.countryId,
    country: usual.country,
    economy: usual.economy,
    units: Object.fromEntries(unitIds.map((id) => [id, Object.freeze(units[id])])),
    unitIds,
    structures: Object.freeze(structures),
    structureIds: Object.keys(structures).sort(),
    superweapon: usual.superweapon,
    supportPowers: [],
    startingUnits: [],
    builds: drones ? withTeam(THEATRE_BUILDS) : THEATRE_BUILDS,
    buildsAbroad: drones ? withTeam(THEATRE_BUILDS_ABROAD) : THEATRE_BUILDS_ABROAD,
  };
  cache.set(key, Object.freeze(tree));
  return tree;
}
