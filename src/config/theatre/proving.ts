/**
 * A small test field on the ordinary map of Iran: two sides, three states, one of everything. Checks play on it, players never
 * see it; it also proves that a theatre is data only.
 */
import type { TheatreDefinition } from './types';

export const PROVING: TheatreDefinition = {
  id: 'proving',
  name: 'Proving ground',
  blurb: 'A test field.',
  mapId: 'irn',
  sides: [
    {
      countryId: 'usa',
      home: { x: 22, y: 108 },
      offMap: true,
      aims: ['strait', 'disarm', 'blockade', 'coalition', 'foothold'],
      exports: [
        { id: 'convoy_1', name: 'Supply convoy', credits: 25, siteId: null, laneId: 'oman' },
        { id: 'convoy_2', name: 'Supply convoy', credits: 25, siteId: null, laneId: 'oman' },
        { id: 'convoy_3', name: 'Supply convoy', credits: 25, siteId: null, laneId: 'oman' },
      ],
      units: [
        { typeId: 'carrier', x: 30, y: 112, count: 1 },
        { typeId: 'destroyer', x: 26, y: 104, count: 2 },
        { typeId: 'submarine', x: 34, y: 106, count: 1 },
        { typeId: 'landing_group', x: 16, y: 104, count: 1 },
      ],
      stock: { cruise: 16, strike_jet: 10, fighter: 8, recon_drone: 3, drone: 24 },
      arms: ['strike_jet', 'cruise', 'drone', 'fighter', 'recon_drone'],
      reserves: [{ tick: 4_000, stock: { cruise: 4 } }],
      purses: [0, 3_500, 1_500, 1_000, 1_000, 1_000, 1_500, 1_000],
      startGrants: [{ stateId: 'kwt', level: 2 }],
    },
    {
      countryId: 'iran',
      home: { x: 74, y: 50 },
      offMap: false,
      aims: ['strait', 'disarm', 'blockade', 'coalition', 'expel'],
      exports: [
        { id: 'oil_1', name: 'North terminal', credits: 25, siteId: 'oil_1', laneId: 'hormuz' },
        { id: 'oil_2', name: 'South terminal', credits: 25, siteId: 'oil_2', laneId: 'hormuz' },
      ],
      units: [
        { typeId: 'ballistic_launcher', x: 78, y: 62, count: 2 },
        { typeId: 'drone_launcher', x: 60, y: 82, count: 1 },
        { typeId: 'missile_boat', x: 38, y: 88, count: 3 },
        { typeId: 'light_tank', x: 86, y: 76, count: 2 },
        { typeId: 'rifleman', x: 88, y: 78, count: 4 },
      ],
      stock: { ballistic: 14, cruise: 8, drone: 30, strike_jet: 6, fighter: 6, recon_drone: 3 },
      arms: ['ballistic', 'drone', 'cruise', 'fighter', 'recon_drone'],
      reserves: [],
      purses: [0, 3_500, 1_500, 1_000, 1_000, 1_000, 1_500, 1_000],
      startGrants: [{ stateId: 'irq', level: 1 }],
    },
  ],
  states: [
    { id: 'kwt', name: 'Kuwait', standing: [45, 0], laneId: 'hormuz', mapChar: 'k' },
    { id: 'irq', name: 'Iraq', standing: [10, 35], laneId: 'oman', mapChar: 'i' },
    { id: 'omn', name: 'Oman', standing: [20, 25], laneId: 'oman', mapChar: 'o' },
  ],
  sites: [
    { id: 'sea_anchorage', name: 'Fleet Anchorage', typeId: 'fleet_anchorage', x: 20, y: 107, owner: 'usa', stateId: null },
    { id: 'cc_main', name: 'Command Centre', typeId: 'command_centre', x: 73, y: 40, owner: 'iran', stateId: null },
    { id: 'air_main', name: 'Air Base', typeId: 'air_base', x: 84, y: 60, owner: 'iran', stateId: null },
    { id: 'mis_main', name: 'Missile Garrison', typeId: 'missile_garrison', x: 72, y: 60, owner: 'iran', stateId: null },
    { id: 'army_main', name: 'Army Base', typeId: 'army_base', x: 84, y: 74, owner: 'iran', stateId: null },
    { id: 'sea_main', name: 'Naval Base', typeId: 'naval_base', x: 40, y: 88, owner: 'iran', stateId: null },
    { id: 'rad_main', name: 'Early Warning Radar', typeId: 'early_radar', x: 56, y: 86, owner: 'iran', stateId: null },
    { id: 'sam_main', name: 'Medium Battery', typeId: 'sam_medium', x: 78, y: 40, owner: 'iran', stateId: null },
    { id: 'oil_1', name: 'North terminal', typeId: 'oil_terminal', x: 56, y: 90, owner: 'iran', stateId: null },
    { id: 'oil_2', name: 'South terminal', typeId: 'oil_terminal', x: 60, y: 96, owner: 'iran', stateId: null },
    { id: 'post_coast', name: 'Coast Post', typeId: 'sea_post', x: 52, y: 90, owner: 'iran', stateId: null },
    { id: 'kwt_air', name: 'Kuwait air base', typeId: 'air_base', x: 32, y: 68, owner: null, stateId: 'kwt' },
    { id: 'kwt_sea', name: 'Kuwait harbour', typeId: 'naval_base', x: 20, y: 78, owner: null, stateId: 'kwt' },
    { id: 'irq_air', name: 'Iraq air base', typeId: 'air_base', x: 20, y: 34, owner: null, stateId: 'irq' },
    { id: 'omn_air', name: 'Oman air base', typeId: 'air_base', x: 100, y: 106, owner: null, stateId: 'omn' },
    { id: 'omn_bat', name: 'Oman air defence', typeId: 'sam_medium', x: 105, y: 106, owner: null, stateId: 'omn' },
    { id: 'omn_sea', name: 'Oman harbour', typeId: 'naval_base', x: 78, y: 108, owner: null, stateId: 'omn' },
  ],
  lanes: [
    { id: 'hormuz', name: 'The narrows', x: 38, y: 96, radius: 6, convoy: 200 },
    { id: 'oman', name: 'Open sea', x: 40, y: 116, radius: 8, convoy: 120 },
  ],
};

/** Zones as rectangles, later ones over earlier ones. */
export const PROVING_ZONES: readonly { char: string; x: number; y: number; w: number; h: number }[] = [
  { char: 'r', x: 46, y: 30, w: 76, h: 74 },
  { char: 'i', x: 6, y: 12, w: 40, h: 50 },
  { char: 'k', x: 14, y: 62, w: 32, h: 22 },
  { char: 'o', x: 76, y: 104, w: 50, h: 14 },
];
