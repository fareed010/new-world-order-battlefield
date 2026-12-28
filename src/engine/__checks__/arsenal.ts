/**
 * Native weapons (MatchConfig.nativeArms, src/config/arsenal):
 * - a nation without a row has the same tree with the setting as without, whatever its partner and the other settings, and the common air defence vehicle;
 * - a row comes before the national bonuses, reaches the nation's exclusive unit, and names only what the nation has;
 * - every real row keeps the rules of section 3 of docs/loops/263-native-weapons-and-fpv.md, on the final numbers (`faults`),
 *   and every computer level orders one unit of every role (`refused`). Both are tried on rows that are wrong.
 * How the names and traits fit a card, and plurals: src/app/arsenal/__checks__/arms.ts.
 */
import assert from 'node:assert/strict';
import { aiProfiles, type AIDifficulty } from '@/config/ai';
import { AIR_GUARD, ARSENALS, DRONE_ROWS, DRONE_TEAM, hasOwnArms, type NationalArms } from '@/config/arsenal';
import { COUNTRIES, COUNTRY_IDS, LONG_GUNS, NEW_MATCH_RULES, OLD_MATCH_RULES, applyPct, buildTechTree, describePassive, getCountryTechTree, isPartnerId, type CountryTechTree, type PlayableCountryId, type ResolvedUnit } from '@/config/countries';
import { ARMY_MODIFIERS } from '@/config/bigFights';
import { arcs } from '@/config/driving';
import { farthestReach, plainReach, reachToBuildings } from '@/config/reach';
import { BASE_UNITS, vsPct, type DamageClass, type UnitDefinition } from '@/config/units';
import { DOMESTIC_PARTNER, type MatchConfig } from '@/shared/types';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';
import type { Entity, PlayerState } from '../types';

const partners = [null, DOMESTIC_PARTNER, ...COUNTRY_IDS.filter(isPartnerId)];
const settings = [OLD_MATCH_RULES, { ...OLD_MATCH_RULES, longGuns: true, bigFights: true }, NEW_MATCH_RULES];
let same = 0;
for (const id of COUNTRY_IDS) {
  if (hasOwnArms(id)) continue;
  for (const partner of partners) for (const rules of settings) {
    const [common, native] = [false, true].map((nativeArms) => getCountryTechTree(id, partner, { ...rules, nativeArms }));
    assert.notEqual(native, common, `${id}: both settings share one cached tree`);
    const { [AIR_GUARD.id]: guard, ...others } = native.units;
    assert.ok(guard && !guard.native, `${id}: no common air defence vehicle`);
    assert.equal(JSON.stringify({ ...native, units: others, unitIds: Object.keys(others) }), JSON.stringify(common), `${id} with ${partner}: another tree without a row of its own`);
    same++;
  }
}

const config: MatchConfig = {
  matchId: 'ARMS', matchSeed: 1, tickRateHz: 20, inputDelayTicks: 1, mapId: 'random', nativeArms: true,
  players: ['usa', 'china'].map((countryId, slot) => ({ id: `n-${slot}`, name: countryId, slot, countryId })),
};
for (const p of new Simulation(config).state.players) assert.equal(p.techTree, getCountryTechTree(p.countryId, null, { ...OLD_MATCH_RULES, nativeArms: true }), 'the match does not pass the setting on');

// A made-up row for the USA: its aircraft are cheaper by a national bonus.
const bonus = COUNTRIES.usa.unitModifiers.find((m) => m.stat === 'cost')!.pct!;
const army = ARMY_MODIFIERS.find((m) => m.stat === 'cost')!.pct!;
const row: NationalArms = {
  units: { attack_helicopter: { name: 'Own Helicopter', trait: 'Own trait', plural: 'Own Helicopter', cost: 1000, weapon: { rangeTiles: 9 } }, talon_vtol: { name: 'Own Jet', trait: 'Fast', hp: 400 } },
  startingUnits: [{ unitTypeId: 'mcv', count: 1 }, { unitTypeId: 'light_tank', count: 1 }],
  structures: { gun_turret: { name: 'Own Turret', description: 'Fires within 7 tiles.' } },
  superweapon: { name: 'Own Lance', description: 'Own words.' },
};
const rules = { ...NEW_MATCH_RULES, nativeArms: true, drones: true };
const tree = buildTechTree('usa', null, rules, row);
const { attack_helicopter: helicopter, talon_vtol: jet, heavy_tank: tank } = tree.units;
assert.deepEqual([helicopter.id, helicopter.name, helicopter.cost], ['attack_helicopter', 'Own Helicopter', applyPct(applyPct(1000, bonus), army)], 'bonuses come on top of the row');
assert.equal(helicopter.weapon!.rangeTiles, 9 + LONG_GUNS.rangeTiles, 'longer guns come on top of the row');
assert.equal(helicopter.weapon!.warhead, BASE_UNITS.attack_helicopter.weapon!.warhead, 'the row keeps the rest of the weapon');
assert.deepEqual([jet.name, jet.hp, jet.exclusive], ['Own Jet', applyPct(400, ARMY_MODIFIERS.find((m) => m.stat === 'hp')!.pct!), true], 'the exclusive unit has its own entry');
assert.deepEqual([helicopter.native, jet.native, tank.native], [{ nation: 'usa', trait: 'Own trait' }, { nation: 'usa', trait: 'Fast' }, undefined], 'a unit knows whose own weapon it is');
assert.ok(!('plural' in helicopter) && !('trait' in helicopter), 'texts of the row are among the numbers of the unit');
assert.equal(tank.name, BASE_UNITS.heavy_tank.name, 'a slot the row leaves out stays common');
assert.deepEqual(tree.startingUnits, row.startingUnits);
assert.equal(tree.structures.gun_turret.name, 'Own Turret');
assert.deepEqual([tree.superweapon.name, tree.superweapon.kind], ['Own Lance', COUNTRIES.usa.superweapon.kind]);
// A passive that sets a number of the common unit adds as much to the nation's own: China's riflemen (125 to 140), Germany's guns (11 to 12).
const plain = { ...OLD_MATCH_RULES, nativeArms: true };
const kit = buildTechTree('china', null, plain, { units: { rifleman: { name: 'Own Rifleman', trait: 'Own trait', hp: 120 } } });
assert.equal(kit.units.rifleman.hp, 135, 'the bonus of a passive comes on top of the row');
assert.deepEqual(kit.country.passives.flatMap((p) => describePassive(p, kit)).filter((line) => /rifle/i.test(line)), ['Own Rifleman HP +15'], 'and its text says so');
assert.equal(buildTechTree('germany', null, plain, { units: { artillery: { trait: 'Own trait', weapon: { rangeTiles: 9 } } } }).units.artillery.weapon!.rangeTiles, 10);
assert.throws(() => buildTechTree('usa', null, rules, { units: { no_such_unit: { trait: '' } } }), /no_such_unit/);
assert.throws(() => buildTechTree('usa', null, rules, { units: {}, structures: { no_such_place: { name: '', description: '' } } }), /no_such_place/);


// ---------------------------------------------------------------------------
// The rules every row keeps
// ---------------------------------------------------------------------------

type Rows = Partial<Record<PlayableCountryId, NationalArms>>;
interface Fielded {
  nation: PlayableCountryId;
  tree: CountryTechTree;
  u: ResolvedUnit;
}
/** Base unit whose place it has: the same for all nations. */
const slotOf = (u: Pick<ResolvedUnit, 'id' | 'replaces'>): string => u.replaces ?? u.id;
const toughness = (u: UnitDefinition) => (u.hp * 100) / (100 - u.armor);
const hits = (u: UnitDefinition, cls: DamageClass) => vsPct(u.weapon!, cls);

/** The drone that a team sends, or the drone itself. */
const droneOf = ({ u, tree: t }: Pick<Fielded, 'u' | 'tree'>): ResolvedUnit => t.units[u.weapon!.sends?.unit ?? u.id];
/** What a card may claim. `most`: more of it than every other nation's in this slot; `is`: true of the unit by itself. */
const CLAIMS: readonly { says: RegExp; most?: (u: ResolvedUnit, x: Fielded) => number; is?: (u: ResolvedUnit, all: readonly Fielded[]) => boolean }[] = [
  { says: /\bsees (?:the )?furthest\b/gi, most: (u) => u.sightTiles },
  { says: /\b(?:trains (?:the )?fastest|quickest to train)\b/gi, most: (u) => -u.buildTimeTicks },
  { says: /\bcheapest to send\b/gi, most: (u) => -u.weapon!.sends!.cost },
  { says: /\bfastest drones?\b/gi, most: (_, x) => droneOf(x).speed },
  { says: /\bfor longer than other radio drones\b/gi, most: (_, x) => droneOf(x).flight!.linkTicks ?? 0 },
  { says: /\b(?:nothing jams it|no jammer stops)\b/gi, is: (u, all) => droneOf(all.find((x) => x.u === u)!).flight!.linkTicks === null },
  { says: /\b(?:sends three|comes in threes)\b/gi, is: (u, all) => all.find((x) => x.u === u)!.tree.units.drone_team.weapon!.sends!.count === 3 },
  { says: /\bcheapest\b/gi, most: (u) => -u.cost },
  { says: /\bdearest\b/gi, most: (u) => u.cost },
  { says: /\b(?:fastest|quickest)\b/gi, most: (u) => u.speed },
  { says: /\bslowest\b/gi, most: (u) => -u.speed },
  { says: /\b(?:longest reach|reaches (?:the )?furthest|from further away than any other)\b/gi, most: (u) => plainReach(u.weapon!) },
  { says: /\bshortest reach\b/gi, most: (u) => -plainReach(u.weapon!) },
  { says: /\btoughest\b/gi, most: toughness },
  { says: /\bfalls sooner\b/gi, most: (u) => -toughness(u) },
  { says: /\bthickest armou?r\b/gi, most: (u) => u.armor },
  { says: /\b(?:hardest (?:single )?hit|biggest gun)\b/gi, most: (u) => u.weapon!.damage },
  { says: /\boutranges tanks\b/gi, is: (u, all) => all.every((t) => slotOf(t.u) !== 'heavy_tank' || plainReach(u.weapon!) > plainReach(t.u.weapon!)) },
  { says: /\bbreaks buildings\b/gi, is: (u) => hits(u, 'structure') >= 100 },
  { says: /\bwide splash\b/gi, is: (u) => u.weapon!.splashTiles >= 2 },
  { says: /\b(?:top attack|roof)\b/gi, is: (u) => u.weapon!.topAttack === true },
  { says: /\bstops two rockets\b/gi, is: (u) => u.guards?.charges === 2 && u.guards.against.includes('rocket') },
  { says: /\baircraft\b/gi, is: (u) => u.weapon!.targets.includes('air') },
];
/** Any other comparison with the rest of the world. */
const UNPROVEN = /\b(?!forest|harvest|rest\b|test\b|west\b)[a-z]{2,}est\b|\bany other\b|\bthan (?:all|most)\b/i;

function faults(rows: Rows): string[] {
  const nations = (Object.entries(rows) as [PlayableCountryId, NationalArms][]).filter(([, arms]) => Object.keys(arms.units).length > 0);
  const drones = (nation: PlayableCountryId) => (DRONE_ROWS[nation] ? { drone_team: DRONE_ROWS[nation].team, fpv_drone: DRONE_ROWS[nation].drone } : {});
  const trees = nations.map(([nation, arms]) => ({ nation, arms, tree: buildTechTree(nation, null, rules, arms) }));
  const all: Fielded[] = trees.flatMap(({ nation, tree: t }) => t.unitIds.map((id) => t.units[id]).filter((u) => u.weapon).map((u) => ({ nation, tree: t, u })));
  const out: string[] = [];
  for (const { nation, arms, tree: t } of trees) {
    for (const [id, own] of Object.entries({ ...arms.units, ...drones(nation) } as NationalArms['units'])) {
      if (/\d+ ?(?:tiles?\b|%|credits|\$|seconds?\b)|\$\d/.test(`${own.description ?? ''} ${own.trait}`)) out.push(`${nation}, ${id}: its text names a number that bonuses change`);
      if (!own.description) out.push(`${nation}, ${id}: has no description, so its card describes the common one`);
      if (!t.units[id].weapon) out.push(`${nation}, ${id}: is unarmed`);
    }
    for (const me of all.filter((x) => x.nation === nation)) {
      const { u } = me;
      const say = (why: string) => out.push(`${nation}, ${u.id}: ${why}`);
      const w = u.weapon!;
      if (!u.native) {
        say('is still the common one: a nation that has weapons of its own has all of them');
        continue;
      }
      // A drone flies further than it sees; its team is told so like a gun that fires in an arc.
      const blind = arcs(w) || !!w.sends;
      if (!u.flight && (blind ? u.sightTiles < farthestReach(w) && !/\bspotter\b|\bsomebody has to see the target\b/i.test(u.description) : u.sightTiles < farthestReach(w))) say(blind ? `shoots ${farthestReach(w)} tiles and sees ${u.sightTiles}: its description has to say that it needs a spotter` : `shoots ${farthestReach(w)} tiles straight and sees only ${u.sightTiles}: raise sightTiles`);
      // Britain's marksman always has: no soldier does who did not.
      const before = buildTechTree(nation, null, { ...rules, nativeArms: false }, undefined).units[u.id]?.weapon;
      const turret = reachToBuildings(t.structures.gun_turret.weapon!);
      if (u.category === 'infantry' && !w.sends && reachToBuildings(w) > Math.max(turret, before ? reachToBuildings(before) : 0)) say(`a soldier who hits buildings from ${reachToBuildings(w)} tiles outranges a Gun Turret (${turret}): give it rangeVs.structure`);
      if (w.rangeVs?.air !== undefined && !w.targets.includes('air')) say('has a range at aircraft and cannot hit them: add air to targets');
      let text = `${u.native.trait}. ${u.description}`;
      const rivals = all.filter((x) => x.nation !== nation && slotOf(x.u) === slotOf(u));
      for (const { says, most, is } of CLAIMS) {
        const claim = text.match(says)?.[0];
        if (!claim) continue;
        text = text.replace(says, '');
        const better = most && rivals.find((x) => most(x.u, x) >= most(u, me));
        if (better) say(`"${claim}" is not true: ${better.nation} has ${better.u.name} (${Math.abs(most(better.u, better))} against ${Math.abs(most(u, me))})`);
        if (is && !is(u, all)) say(`"${claim}" is not true`);
      }
      const unproven = text.match(UNPROVEN)?.[0];
      if (unproven) say(`claims "${unproven}", which nothing here computes: add it to CLAIMS`);
    }
  }
  return out;
}

const LEVELS: readonly AIDifficulty[] = ['easy', 'medium', 'normal', 'hard'];
interface Priv {
  st: { tick: number };
  spawnUnitNear(p: PlayerState, def: unknown, near: Entity): Entity;
  placeStructure(p: PlayerState, def: unknown, x: number, y: number, complete: boolean): Entity;
  footprintError(owner: string, x: number, y: number, w: number, h: number, ignore: number, unitBlocks: undefined, water: boolean): string | null;
}

/** The armed units of this tree that a computer nation with every building and money never orders, in ten minutes' worth of decisions. */
function ordersNot(level: AIDifficulty, nation: PlayableCountryId, own: CountryTechTree): string[] {
  const sim = new Simulation({
    matchId: 'ORDERS', matchSeed: 5, tickRateHz: 20, inputDelayTicks: 1, mapId: 'gbr', ...rules, players: [nation, 'japan'].map((countryId, slot) => ({ id: `n-${slot}`, name: countryId, slot, countryId })),
  });
  const priv = sim as unknown as Priv;
  const me = sim.getPlayer('n-0');
  me.techTree = own;
  const yard = sim.state.entities.find((e) => e.ownerId === me.id)!;
  const [x0, y0] = [me.spawn.x, me.spawn.y];
  const profile = aiProfiles(sim.config)[level];
  // All it would build itself, so that it saves for nothing, and what two levels never build: they are asked what they would order there.
  for (const id of new Set(['construction_yard', ...profile.buildOrder, 'tech_center', 'airfield', 'naval_yard'])) {
    const def = own.structures[id];
    const { w, h } = def.footprint;
    const spots = Array.from({ length: 81 * 81 }, (_, i) => [(i % 81) - 40, Math.floor(i / 81) - 40]).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    const at = spots.find(([dx, dy]) => priv.footprintError(me.id, x0 + dx, y0 + dy, w, h, -1, undefined, def.placement === 'water') === null);
    assert.ok(at, `setup: no room for ${id}`);
    priv.placeStructure(me, def, x0 + at[0], y0 + at[1], true);
  }
  for (let i = 0; i < 8; i++) priv.spawnUnitNear(me, own.units.harvester, yard);
  // Slot 0 thinks on the multiples of its interval; by now every level may build all it ever does.
  priv.st.tick = profile.thinkIntervalTicks * Math.ceil((20 * 60 * 9) / profile.thinkIntervalTicks);
  const ai = new AIController(sim, me.id, level, new Set());
  const ordered = new Set<string>();
  for (let think = 0; think < 400; think++) {
    // With a full purse the hardest level buys only the dearest.
    me.credits = think % 2 ? 2_900 : 200_000;
    priv.st.tick += profile.thinkIntervalTicks;
    // Its fleet wants an escort beside the first large ship.
    if (think === 200) priv.spawnUnitNear(me, own.units.destroyer, sim.state.entities.find((e) => e.typeId === 'naval_yard')!);
    // An air defence vehicle has to have a reason: see airGuard.ts.
    if (think === 300) Object.assign(ai, { airSeen: true });
    for (const c of ai.update()) if (c.type === 'BUILD_UNIT') ordered.add(c.unitTypeId);
  }
  // Drones come from their team, and that is trained behind an army: droneAi.ts.
  return own.unitIds.filter((id) => own.units[id].weapon && !own.units[id].flight && id !== DRONE_TEAM.id && !ordered.has(id));
}

/** Roles that a level leaves out against its own rules: a Recruit has no navy and no siege guns, everybody else has everything. */
function refused(nation: PlayableCountryId, arms: NationalArms): string[] {
  const own = buildTechTree(nation, null, rules, arms);
  return LEVELS.flatMap((level) => {
    const profile = aiProfiles(rules)[level];
    const leavesOut = (u: ResolvedUnit) => (u.category === 'naval' ? profile.fleetSize === 0 : slotOf(u) === 'artillery' && profile.maxUnitRangeTiles > 0 && !profile.siege);
    return ordersNot(level, nation, own).filter((id) => !leavesOut(own.units[id])).map((id) => `${nation}, ${id}: a computer at level ${level} never orders one`);
  });
}

const real = (Object.entries(ARSENALS) as [PlayableCountryId, NationalArms][]).filter(([nation]) => hasOwnArms(nation));
assert.deepEqual([...faults(ARSENALS), ...real.flatMap(([nation, arms]) => refused(nation, arms))], []);

// The same on rows that are wrong: Russia's with one thing changed, beside a rival who is cheaper, faster and tougher in everything.
const { russia } = ARSENALS;
assert.ok(russia, 'the wrong rows are made from Russia\'s');
const change = (id: string, to: Partial<NationalArms['units'][string]>): NationalArms => {
  const u = russia.units[id];
  return { units: { ...russia.units, [id]: { ...u, ...to, ...(to.weapon && { weapon: { ...u.weapon, ...to.weapon } }) } } };
};
const rival = (id: string, to: Partial<NationalArms['units'][string]>): Rows => {
  const units = Object.fromEntries(getCountryTechTree('iran', null, rules).unitIds.filter((u) => u in BASE_UNITS || u === 'zagros_battery' || u === AIR_GUARD.id).filter((u) => getCountryTechTree('iran', null, rules).units[u].weapon).map((u) => [u, { trait: 'Made up', description: 'Needs a spotter.' }]));
  return { russia, iran: { units: { ...units, [id]: { ...units[id], ...to } } } };
};
const WRONG: readonly [what: string, rows: Rows, fault: RegExp][] = [
  ['a trooper who shoots further than he sees', { russia: change('rocket_trooper', { sightTiles: 5 }) }, /rocket_trooper: shoots 8 tiles straight and sees only/],
  ['a launcher that does not ask for a spotter', { russia: change('volna_battery', { description: 'Rockets.' }) }, /volna_battery: .*needs a spotter/],
  ['a trooper who outranges a Gun Turret', { russia: change('rocket_trooper', { weapon: { rangeVs: {} } }) }, /rocket_trooper: a soldier who hits buildings from 8 tiles/],
  ['a slot left out', { russia: { units: Object.fromEntries(Object.entries(russia.units).filter(([id]) => id !== 'gunboat')) } }, /gunboat: is still the common one/],
  ['a range at aircraft without aircraft', { russia: change('destroyer', { weapon: { targets: ['ground'] } }) }, /destroyer: has a range at aircraft and cannot hit them/],
  ['a cheaper rifle', rival('rifleman', { cost: russia.units.rifleman.cost }), /rifleman: "Cheapest" is not true: iran/],
  ['a "cheapest" that a national discount takes away', { ...rival('heavy_tank', { cost: 1090 }), russia: change('heavy_tank', { trait: 'Cheapest tank' }) }, /heavy_tank: "Cheapest" is not true: iran .*\(744 against \d+\)/],
  ['a helicopter that reaches as far', rival('attack_helicopter', { weapon: { rangeTiles: 7 } }), /attack_helicopter: "Longest reach" is not true/],
  ['a tank with the trooper\'s reach', rival('heavy_tank', { weapon: { rangeTiles: 7 } }), /rocket_trooper: "Outranges tanks" is not true/],
  ['a gun that no longer breaks buildings', { russia: change('light_tank', { weapon: { vs: {} } }) }, /light_tank: "Breaks buildings" is not true/],
  ['a claim that nobody computes', { russia: change('gunboat', { trait: 'Loudest boat' }) }, /gunboat: claims "Loudest"/],
  ['a number in a text', { russia: change('gunboat', { description: 'Reaches 5 tiles.' }) }, /gunboat: its text names a number/],
];
for (const [what, rows, fault] of WRONG) assert.ok(faults(rows).some((f) => fault.test(f)), `${what} passes: ${faults(rows).join('; ') || 'no fault'}`);
// What the level's rule was: a helicopter whose shells fall in an arc, from beyond a Gun Turret.
assert.deepEqual(
  refused('russia', change('attack_helicopter', { weapon: { warhead: 'he_shell' } })).filter((f) => !f.includes('normal') && !f.includes('hard')),
  ['russia, attack_helicopter: a computer at level easy never orders one'],
);

console.log(`arsenal: ${same} trees the same with the setting and no row; a row comes before the bonuses; ${real.map(([n, a]) => `${n}'s ${Object.keys(a.units).length} rows`).join(', ')} keep the rules, every level orders every role it may, ${WRONG.length + 1} wrong rows are found`);
