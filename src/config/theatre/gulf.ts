/**
 * The Gulf: the USA against Iran (docs/theatre-design.md, section 6). A real conflict (src/lib/realCrisis.ts); what happens in a match is invented.
 *
 * Bases stand near real towns and coasts; standing, forces and money are values of the game, chosen from public treaties and
 * trade and then for a fair start. Tiles are those of the map 'gulf' (src/config/maps/gulf.json), drawn round these sites by
 * `npx tsx scripts/generateTheatreMap.ts`: after moving a site, run it again.
 */
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_ORDER, CHAIR_PRESIDENT, CHAIR_SPECIAL } from './chairs';
import type { SideSpec, SiteSpec, StateSpec, TheatreDefinition, TheatreStructureId } from './types';

const START_MONEY: Readonly<Record<number, number>> = {
  [CHAIR_PRESIDENT]: 0,
  [CHAIR_DEFENCE]: 3_500,
  [CHAIR_FINANCE]: 1_500,
  [CHAIR_GROUND]: 1_000,
  [CHAIR_NAVY]: 1_000,
  [CHAIR_AIR]: 1_000,
  [CHAIR_SPECIAL]: 1_500,
  [CHAIR_INTEL]: 1_000,
};
/** It comes from over the sea: a second landing should not be long in coming. */
const USA_PURSES = CHAIR_ORDER.map((chair) => START_MONEY[chair] + (chair === CHAIR_GROUND ? 400 : 0));
/** Many bases over a wide country: more to repair and to guard. And yards at the strait: boats that are lost there are soon replaced. */
const IRAN_PURSES = CHAIR_ORDER.map((chair) => START_MONEY[chair] + (chair === CHAIR_DEFENCE ? 1_800 : chair === CHAIR_NAVY ? 400 : 0));

const site = (owner: string | null, stateId: string | null) => (id: string, name: string, typeId: TheatreStructureId, x: number, y: number): SiteSpec => ({ id, name, typeId, x, y, owner, stateId });
const iran = site('iran', null);
const usa = site('usa', null);
const usaIn = (stateId: string) => site('usa', stateId);
const of = (stateId: string) => site(null, stateId);

const SITES: readonly SiteSpec[] = [
  usa('sea_anchorage', 'Fleet anchorage', 'fleet_anchorage', 191, 165),
  usa('sea_logistics', 'Supply anchorage', 'fleet_anchorage', 205, 158),
  usaIn('bhr')('bat_bahrain', 'Bahrain air defence', 'sam_medium', 77, 136),
  usaIn('bhr')('bat_bahrain_port', 'Bahrain port defence', 'sam_point', 77, 134),

  iran('cc_tehran', 'Tehran command centre', 'command_centre', 85, 24),
  iran('cc_isfahan', 'Isfahan command centre', 'command_centre', 88, 58),
  iran('cc_kerman', 'Kerman command centre', 'command_centre', 142, 87),
  iran('air_tehran', 'Tehran air base', 'air_base', 80, 19),
  iran('air_hamadan', 'Hamadan air base', 'air_base', 57, 27),
  iran('air_dezful', 'Dezful air base', 'air_base', 54, 60),
  iran('air_shiraz', 'Shiraz air base', 'air_base', 98, 97),
  iran('air_bandar', 'Bandar Abbas air base', 'air_base', 134, 120),
  iran('air_chabahar', 'Chabahar air base', 'air_base', 173, 139),
  iran('sea_bandar', 'Bandar Abbas naval base', 'naval_base', 138, 124),
  iran('sea_bushehr', 'Bushehr naval base', 'naval_base', 78, 104),
  iran('sea_chabahar', 'Chabahar naval base', 'naval_base', 178, 145),
  iran('army_ahvaz', 'Ahvaz army base', 'army_base', 59, 75),
  iran('army_bandar', 'Hormozgan army base', 'army_base', 140, 117),
  iran('army_tehran', 'Tehran army base', 'army_base', 91, 28),
  iran('mis_khorram', 'Khorramabad garrison', 'missile_garrison', 54, 49),
  iran('mis_kerman', 'Kerman garrison', 'missile_garrison', 134, 97),
  iran('mis_semnan', 'Semnan garrison', 'missile_garrison', 106, 25),
  iran('rad_bushehr', 'Bushehr radar', 'early_radar', 85, 108),
  iran('rad_bandar', 'Hormuz radar', 'early_radar', 143, 122),
  iran('rad_ilam', 'Ilam radar', 'early_radar', 39, 49),
  iran('oil_kharg', 'Kharg terminal', 'oil_terminal', 74, 99),
  iran('oil_abadan', 'Abadan terminal', 'oil_terminal', 56, 85),
  iran('oil_asaluyeh', 'Asaluyeh terminal', 'oil_terminal', 97, 117),
  iran('post_qeshm', 'Qeshm post', 'sea_post', 132, 127),
  iran('post_kish', 'Kish post', 'sea_post', 111, 130),
  iran('post_jask', 'Jask post', 'sea_post', 150, 139),
  iran('bat_tehran', 'Tehran air defence', 'sam_long', 82, 27),
  iran('bat_bandar', 'Bandar Abbas air defence', 'sam_long', 138, 120),
  iran('bat_isfahan', 'Isfahan air defence', 'sam_medium', 92, 60),
  iran('bat_bushehr', 'Bushehr air defence', 'sam_medium', 83, 104),
  iran('bat_kerman', 'Kerman air defence', 'sam_medium', 139, 89),
  iran('bat_kharg', 'Kharg air defence', 'sam_point', 76, 101),
  iran('bat_abadan', 'Abadan air defence', 'sam_point', 58, 84),
  iran('bat_asaluyeh', 'Asaluyeh air defence', 'sam_point', 99, 116),

  of('kwt')('kwt_air', 'Kuwait air base', 'air_base', 44, 97),
  of('kwt')('kwt_sea', 'Kuwait naval base', 'naval_base', 54, 101),
  of('bhr')('bhr_sea', 'Bahrain naval base', 'naval_base', 80, 131),
  of('qat')('qat_air', 'Qatar air base', 'air_base', 84, 145),
  of('are')('are_air', 'Emirates air base', 'air_base', 117, 157),
  of('are')('are_sea', 'Emirates naval base', 'naval_base', 121, 144),
  of('sau')('sau_air', 'Saudi air base', 'air_base', 46, 158),
  of('sau')('sau_sea', 'Saudi naval base', 'naval_base', 73, 129),
  of('omn')('omn_air', 'Oman air base', 'air_base', 146, 166),
  of('omn')('omn_sea', 'Oman naval base', 'naval_base', 157, 160),
  of('irq')('irq_air', 'Iraq air base', 'air_base', 13, 52),
  of('irq')('irq_army', 'Iraq army base', 'army_base', 31, 78),
  of('pak')('pak_air', 'Pakistan air base', 'air_base', 209, 136),
  of('pak')('pak_sea', 'Pakistan naval base', 'naval_base', 197, 147),
  of('afg')('afg_air', 'Afghanistan air base', 'air_base', 196, 52),
  of('tkm')('tkm_air', 'Turkmenistan air base', 'air_base', 178, 5),

  // Each state guards its air base, and lends the battery with it. Bahrain has those of its guest.
  of('kwt')('kwt_bat', 'Kuwait air defence', 'sam_medium', 47, 101),
  of('qat')('qat_bat', 'Qatar air defence', 'sam_medium', 83, 149),
  of('are')('are_bat', 'Emirates air defence', 'sam_medium', 122, 157),
  of('sau')('sau_bat', 'Saudi air defence', 'sam_medium', 51, 158),
  of('omn')('omn_bat', 'Oman air defence', 'sam_medium', 151, 166),
  of('irq')('irq_bat', 'Iraq air defence', 'sam_medium', 18, 51),
  of('pak')('pak_bat', 'Pakistan air defence', 'sam_medium', 214, 136),
  of('afg')('afg_bat', 'Afghanistan air defence', 'sam_medium', 201, 52),
  of('tkm')('tkm_bat', 'Turkmenistan air defence', 'sam_medium', 183, 4),
];

/**
 * Standing towards the USA and towards Iran, moved a little by each match's seed. Kuwait stands about where a base is granted, Iraq an
 * envoy away from it. Qatar, Iraq and Oman can be won by either; Oman and Pakistan would rather mediate than lend their bases.
 */
const STATES: readonly StateSpec[] = [
  { id: 'kwt', name: 'Kuwait', mapChar: 'k', standing: [45, 0], laneId: 'hormuz' },
  { id: 'bhr', name: 'Bahrain', mapChar: 'b', standing: [55, -20], laneId: 'hormuz' },
  { id: 'qat', name: 'Qatar', mapChar: 'q', standing: [35, 22], laneId: 'hormuz', swing: true },
  { id: 'are', name: 'United Arab Emirates', mapChar: 'e', standing: [35, 5], laneId: 'hormuz' },
  { id: 'sau', name: 'Saudi Arabia', mapChar: 's', standing: [35, -10], laneId: 'gulf' },
  { id: 'omn', name: 'Oman', mapChar: 'o', standing: [24, 24], laneId: 'oman', wary: 15, swing: true },
  { id: 'irq', name: 'Iraq', mapChar: 'i', standing: [18, 33], laneId: 'gulf', swing: true },
  { id: 'pak', name: 'Pakistan', mapChar: 'p', standing: [10, 15], laneId: 'oman', wary: 20 },
  { id: 'afg', name: 'Afghanistan', mapChar: 'a', standing: [-10, 10], laneId: null },
  { id: 'tkm', name: 'Turkmenistan', mapChar: 't', standing: [0, 20], laneId: null },
];

const USA: SideSpec = {
  countryId: 'usa',
  home: { x: 191, y: 165 },
  offMap: true,
  aims: ['strait', 'disarm', 'blockade', 'coalition', 'foothold'],
  exports: [1, 2, 3].map((n) => ({ id: `convoy_${n}`, name: 'Supply convoy', credits: 25, siteId: null, laneId: 'oman' })),
  units: [
    { typeId: 'carrier', x: 175, y: 157, count: 1 },
    { typeId: 'destroyer', x: 171, y: 154, count: 1 },
    { typeId: 'destroyer', x: 180, y: 154, count: 1 },
    { typeId: 'destroyer', x: 168, y: 151, count: 2 },
    { typeId: 'destroyer', x: 178, y: 160, count: 1 },
    { typeId: 'submarine', x: 183, y: 158, count: 2 },
    { typeId: 'landing_group', x: 187, y: 163, count: 1 },
    { typeId: 'landing_group', x: 86, y: 134, count: 1 },
  ],
  stock: { cruise: 6, strike_jet: 5, fighter: 8, recon_drone: 3, drone: 14 },
  arms: ['strike_jet', 'cruise', 'drone', 'fighter', 'recon_drone'],
  startLoads: { drone: 40, cruise: 50, strike_jet: 67 },
  reserves: [
    { tick: 6_000, stock: { cruise: 4, drone: 8 }, ships: [{ typeId: 'destroyer', x: 187, y: 161, count: 1 }, { typeId: 'submarine', x: 189, y: 160, count: 1 }] },
    { tick: 12_000, stock: { cruise: 6, drone: 12, strike_jet: 1 }, ships: [{ typeId: 'destroyer', x: 187, y: 161, count: 2 }] },
    { tick: 16_800, stock: { cruise: 9, drone: 16, strike_jet: 2 }, ships: [{ typeId: 'destroyer', x: 187, y: 161, count: 1 }, { typeId: 'submarine', x: 189, y: 160, count: 1 }] },
    { tick: 21_600, stock: { cruise: 13, drone: 24, strike_jet: 3 } },
  ],
  // Four of its friends are firm: a coalition is more than those.
  coalition: 5,
  aimWords: { coalition: { name: 'Build a coalition', short: 'Coalition', how: 'Have five neighbours open their bases to you for four minutes', done: 'built a coalition', not: 'too few yet' }, strait: { name: 'Keep the strait open', short: 'Strait', how: 'Hold the Strait of Hormuz with your ships, and nothing of theirs in it, for four minutes', done: 'kept the strait open', not: 'not ours yet' } },
  purses: USA_PURSES,
  startGrants: [
    { stateId: 'bhr', level: 2 },
    { stateId: 'kwt', level: 1 },
  ],
};

const garrison = (x: number, y: number): SideSpec['units'] => [
  { typeId: 'light_tank', x, y, count: 2 },
  { typeId: 'rifleman', x: x + 1, y: y + 1, count: 6 },
  { typeId: 'artillery', x: x - 1, y: y + 1, count: 1 },
];

const IRAN: SideSpec = {
  countryId: 'iran',
  home: { x: 86, y: 25 },
  offMap: false,
  aims: ['strait', 'disarm', 'blockade', 'coalition', 'expel'],
  exports: [
    { id: 'kharg', name: 'Kharg oil', credits: 25, siteId: 'oil_kharg', laneId: 'hormuz' },
    { id: 'abadan', name: 'Abadan oil', credits: 25, siteId: 'oil_abadan', laneId: 'hormuz' },
    { id: 'asaluyeh', name: 'Asaluyeh gas', credits: 25, siteId: 'oil_asaluyeh', laneId: 'hormuz' },
  ],
  units: [
    { typeId: 'ballistic_launcher', x: 66, y: 57, count: 3 },
    { typeId: 'drone_launcher', x: 68, y: 59, count: 1 },
    { typeId: 'ballistic_launcher', x: 117, y: 84, count: 4 },
    { typeId: 'drone_launcher', x: 119, y: 86, count: 1 },
    { typeId: 'cruise_launcher', x: 157, y: 113, count: 3 },
    { typeId: 'drone_launcher', x: 159, y: 115, count: 1 },
    { typeId: 'missile_boat', x: 133, y: 131, count: 3 },
    { typeId: 'missile_boat', x: 76, y: 106, count: 3 },
    { typeId: 'submarine', x: 141, y: 131, count: 2 },
    ...garrison(60, 78),
    ...garrison(141, 119),
    ...garrison(92, 31),
  ],
  stock: { ballistic: 30, cruise: 16, drone: 24, strike_jet: 0, fighter: 6, recon_drone: 4 },
  arms: ['ballistic', 'drone', 'cruise', 'fighter', 'recon_drone'],
  startLoads: { drone: 40, cruise: 75, strike_jet: 17 },
  prices: { ballistic: 240, strike_jet: 1_900 },
  reserves: [
    { tick: 6_000, stock: { ballistic: 22, drone: 12 }, ships: [{ typeId: 'missile_boat', x: 79, y: 108, count: 4 }, { typeId: 'submarine', x: 81, y: 109, count: 1 }] },
    { tick: 12_000, stock: { ballistic: 28, drone: 24, cruise: 6 }, ships: [{ typeId: 'missile_boat', x: 79, y: 108, count: 4 }, { typeId: 'submarine', x: 81, y: 109, count: 2 }], launchers: [{ typeId: 'ballistic_launcher', x: 66, y: 57, count: 2 }, { typeId: 'ballistic_launcher', x: 117, y: 84, count: 2 }] },
    { tick: 16_800, stock: { ballistic: 32, drone: 34, cruise: 8 }, ships: [{ typeId: 'missile_boat', x: 79, y: 108, count: 4 }, { typeId: 'submarine', x: 81, y: 109, count: 1 }], launchers: [{ typeId: 'ballistic_launcher', x: 66, y: 57, count: 2 }, { typeId: 'ballistic_launcher', x: 117, y: 84, count: 2 }] },
    { tick: 21_600, stock: { ballistic: 36, drone: 50, cruise: 12 }, launchers: [{ typeId: 'ballistic_launcher', x: 66, y: 57, count: 2 }, { typeId: 'ballistic_launcher', x: 117, y: 84, count: 2 }] },
  ],
  purses: IRAN_PURSES,
  startGrants: [
    { stateId: 'irq', level: 1 },
    { stateId: 'tkm', level: 1 },
  ],
  // It fights at its own door: what the enemy reaches out there shakes its people less.
  aimTaken: 90,
};

export const GULF: TheatreDefinition = {
  id: 'gulf',
  name: 'The Gulf',
  blurb: 'Two nations far apart, one narrow strait, and ten neighbours to win over.',
  mapId: 'gulf',
  sides: [USA, IRAN],
  states: STATES,
  standingSpread: 6,
  sites: SITES,
  lanes: [
    { id: 'hormuz', name: 'Strait of Hormuz', x: 137, y: 131, radius: 6, convoy: 220 },
    { id: 'gulf', name: 'The Gulf', x: 91, y: 128, radius: 8, convoy: 160 },
    { id: 'oman', name: 'Gulf of Oman', x: 173, y: 151, radius: 9, convoy: 120 },
  ],
};
