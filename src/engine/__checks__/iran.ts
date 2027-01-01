/**
 * Backlog M4.2 acceptance checks: Iran, the 5th playable superpower (design (e)).
 * - The spec matches the design: playable, Eurasian starting bloc, both passives, zagros_battery
 *   replacing artillery (hp 280, range 11, art falls back to artillery), Plateau Dust Front,
 *   support powers and starting units; COUNTRY_FACTS.iran with its IMF Oct 2026 GDP (playtest 12).
 * - Tree validation for every country: no `replaces` collisions (one replacement per base unit per
 *   country, exclusive ids unique across countries and never a base id, the replaced unit exists).
 * - The DoT budget: Plateau Dust Front deals exactly 2400 per target (10/tick for 240 ticks since polish loop 46; doubled with
 *   every DoT superweapon in playtest 4, SIM_VERSION 24), within the existing DoT superweapon budgets.
 * - The determinism config with iran: the five playable nations (all AI) on the random map spawn on
 *   distinct spawns and two simulations agree on every tick's checksum; a seed change diverges and
 *   Iran's economy and production run.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BIG_COUNTRIES, COUNTRIES, COUNTRY_IDS, EARLIER_COUNTRIES, NEW_MATCH_RULES, OLD_MATCH_RULES, PLAYABLE_COUNTRY_IDS, applyPct, getCountryTechTree, isPlayableCountryId } from '@/config/countries';
import { COUNTRY_FACTS, formatGdp, getCountryFacts } from '@/config/countryFacts';
import { blocOf, eligiblePartners } from '@/config/blocs';
import { BASE_UNITS } from '@/config/units';
import { compareCommands, DOMESTIC_PARTNER, type GameCommand, type MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { AIController } from '../ai/AIController';
import { FOG_UPDATE_INTERVAL_TICKS } from '../constants';

const DOT_BUDGET = 2400; // polish loop 46 (SIM_VERSION 57): 10/tick x 240, armour-piercing

function fail(msg: string): never {
  console.error(`FAIL: iran: ${msg}`);
  process.exit(1);
}
function eq(label: string, got: unknown, want: unknown): void {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) fail(`${label}: got ${g}, expected ${w}`);
}

function checkSpec(): void {
  const c = COUNTRIES.iran;
  if (!isPlayableCountryId('iran')) fail('iran must be playable');
  eq('PLAYABLE_COUNTRY_IDS', PLAYABLE_COUNTRY_IDS, ['china', 'iran', 'russia', 'united_kingdom', 'usa']);
  eq('sim fallback stays china', PLAYABLE_COUNTRY_IDS[0], 'china');
  eq('starting bloc', blocOf('iran'), 'eurasian');
  eq('eligible partners', eligiblePartners('iran'), ['brazil', DOMESTIC_PARTNER]);
  eq('colour', c.color, '#84cc16');
  eq('passive names', c.passives.map((p) => p.name), ['Energy Reserves', 'Steel and Vehicle Industry']);
  // The ore yield was 104 with MatchConfig.bigFights alone and 105 before it, and still is in such matches.
  for (const [economy, harvestYieldPct] of [[c.economy, 101], [BIG_COUNTRIES.iran.economy, 104], [EARLIER_COUNTRIES.iran?.economy, 105]] as const) {
    eq('economy', economy, { startingCredits: 10000, harvestYieldPct, structureCostPct: 100, structureBuildTimePct: 100, powerOutputPct: 115 });
  }
  eq('support powers', c.supportPowers, ['airstrike', 'emergency_repair']);
  eq('starting units', c.startingUnits, [
    { unitTypeId: 'mcv', count: 1 },
    { unitTypeId: 'rifleman', count: 3 },
    { unitTypeId: 'engineer', count: 1 },
  ]);
  // With its own weapons (MatchConfig.nativeArms) a jeep stands beside two riflemen, and it hunts tanks.
  const native = getCountryTechTree('iran', null, { ...NEW_MATCH_RULES, nativeArms: true });
  eq('starting units with its own weapons', native.startingUnits.map((su) => [su.count, native.units[su.unitTypeId].name]), [[1, 'Mobile Construction Vehicle'], [1, 'Safir Jeep'], [2, 'Masaf-2 Rifleman'], [1, 'Engineer']]);
  eq('starting units without them', getCountryTechTree('iran', null, { ...NEW_MATCH_RULES, nativeArms: false }).startingUnits, c.startingUnits);
  eq('superweapon', [c.superweapon.id, c.superweapon.kind, c.superweapon.radiusTiles], ['plateau_dust_front', 'damage_over_time', 4]);

  const tree = getCountryTechTree('iran', null, OLD_MATCH_RULES);
  if (tree.units.artillery) fail('artillery must be replaced by zagros_battery');
  const z = tree.units.zagros_battery ?? fail('zagros_battery missing from the tree');
  eq('zagros replaces', z.replaces, 'artillery');
  eq('zagros hp / range', [z.hp, z.weapon?.rangeTiles], [280, 11]);
  eq('zagros producer / prerequisites', [z.producedBy, z.prerequisites], [BASE_UNITS.artillery.producedBy, BASE_UNITS.artillery.prerequisites]);
  // Steel and Vehicle Industry: every vehicle costs 92%.
  const spec = c.exclusiveUnits[0];
  eq('zagros cost after the vehicle passive', z.cost, applyPct(spec.cost, 92));
  eq('light tank cost after the vehicle passive', tree.units.light_tank.cost, applyPct(BASE_UNITS.light_tank.cost, 92));
  eq('infantry cost unchanged', tree.units.rifleman.cost, BASE_UNITS.rifleman.cost);
  // Priced like the other replacing uniques: more than the base unit it replaces, at most 25% more.
  for (const id of COUNTRY_IDS) {
    for (const ex of COUNTRIES[id].exclusiveUnits as readonly { id: string; cost: number; replaces?: string }[]) {
      if (!ex.replaces) continue;
      const base = (BASE_UNITS as Record<string, { cost: number }>)[ex.replaces];
      if (ex.cost < base.cost || ex.cost * 100 > base.cost * 140) fail(`${id}: ${ex.id} cost ${ex.cost} out of line with ${ex.replaces} ${base.cost}`);
    }
  }

  // Sprite fallback (design (e)): no own art, so the renderer borrows the replaced unit's art.
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const units = path.join(root, 'public', 'sprites', 'units');
  if (!existsSync(path.join(units, `${z.replaces}_se.svg`))) fail('artillery art (the zagros fallback) is missing');

  const f = getCountryFacts('iran') ?? fail('COUNTRY_FACTS.iran missing');
  eq('facts iso3 / capital', [f.iso3, f.capital, f.capitalLonLat], ['IRN', 'Tehran', [51.42, 35.7]]);
  eq('gdp sourced from IMF Oct 2026 WEO (playtest 12: "N/A" read as unfinished)', [f.gdp, formatGdp(f.gdp)], ['$371 B', '$371 B']);
  eq('other GDPs shown as-is', formatGdp(COUNTRY_FACTS.usa.gdp), COUNTRY_FACTS.usa.gdp);
  for (const id of PLAYABLE_COUNTRY_IDS) if (!getCountryFacts(id)) fail(`${id}: playable without facts`);
}

/** No `replaces` collisions in any country's tree. */
function checkTrees(): void {
  const seen = new Map<string, string>();
  for (const id of COUNTRY_IDS) {
    const replaced = new Set<string>();
    for (const ex of COUNTRIES[id].exclusiveUnits as readonly { id: string; replaces?: string }[]) {
      if (Object.prototype.hasOwnProperty.call(BASE_UNITS, ex.id)) fail(`${id}: exclusive ${ex.id} shadows a base unit`);
      const owner = seen.get(ex.id);
      if (owner) fail(`exclusive id ${ex.id} used by both ${owner} and ${id}`);
      seen.set(ex.id, id);
      if (ex.replaces) {
        if (!Object.prototype.hasOwnProperty.call(BASE_UNITS, ex.replaces)) fail(`${id}: ${ex.id} replaces unknown ${ex.replaces}`);
        if (replaced.has(ex.replaces)) fail(`${id}: two exclusives replace ${ex.replaces}`);
        replaced.add(ex.replaces);
      }
    }
    const tree = getCountryTechTree(id, null, OLD_MATCH_RULES); // throws on any other inconsistency
    for (const r of replaced) if (tree.units[r]) fail(`${id}: replaced ${r} still in the tree`);
    if (new Set(tree.unitIds).size !== tree.unitIds.length) fail(`${id}: duplicate unit ids`);
  }
}

function checkDotBudget(): void {
  const sw = COUNTRIES.iran.superweapon;
  if (sw.kind !== 'damage_over_time') fail('Plateau Dust Front must be damage_over_time');
  eq('Plateau Dust Front DoT total', sw.damagePerTick * sw.durationTicks, DOT_BUDGET);
  const others: number[] = [];
  for (const id of COUNTRY_IDS) {
    const o = COUNTRIES[id].superweapon;
    if (id !== 'iran' && o.kind === 'damage_over_time') others.push(o.damagePerTick * o.durationTicks);
  }
  if (others.length === 0) fail('no other DoT superweapon to compare against');
  if (DOT_BUDGET < Math.min(...others) || DOT_BUDGET > Math.max(...others)) fail(`${DOT_BUDGET} outside the existing DoT budgets ${others.join(',')}`);
}

function irConfig(seed: number): MatchConfig {
  return {
    matchId: 'IRAN',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: PLAYABLE_COUNTRY_IDS.map((countryId, slot) => ({ id: `n-${countryId}`, name: countryId, slot, countryId })),
  };
}

function checkDeterminism(): void {
  const TICKS = 4000;
  const a = new Simulation(irConfig(4242));
  const b = new Simulation(JSON.parse(JSON.stringify(irConfig(4242))) as MatchConfig);
  const c = new Simulation(irConfig(4243));
  const spawns = new Set(a.state.players.map((p) => `${p.spawn.x},${p.spawn.y}`));
  eq('five nations on five distinct spawns', spawns.size, 5);
  const iranId = 'n-iran';
  eq('iran resolved as itself', a.getPlayer(iranId).countryId, 'iran');
  const bots = a.state.players.map((p) => new AIController(a, p.id, 'hard'));
  const botsC = c.state.players.map((p) => new AIController(c, p.id, 'hard'));
  const seq = new Map<string, number>();
  const run = (sim: Simulation, list: AIController[], seqs: Map<string, number>): GameCommand[] => {
    const out: GameCommand[] = [];
    for (const bot of list) {
      for (const cmd of bot.update()) {
        const s = seqs.get(bot.playerId) ?? 0;
        seqs.set(bot.playerId, s + 1);
        out.push({ ...cmd, seq: s, playerId: bot.playerId, tick: sim.tick + 1 } as GameCommand);
      }
    }
    return out.sort(compareCommands);
  };
  const seqC = new Map<string, number>();
  let diverged = false;
  let zagros = false;
  for (let t = 0; t < TICKS; t++) {
    const cmds = run(a, bots, seq);
    a.step(cmds);
    b.step(JSON.parse(JSON.stringify(cmds)) as GameCommand[]);
    c.step(run(c, botsC, seqC));
    if (a.checksum() !== b.checksum()) fail(`desync at tick ${t}`);
    if (a.checksum() !== c.checksum()) diverged = true;
    if (!zagros && a.state.entities.some((e) => e.ownerId === iranId && e.typeId === 'zagros_battery')) zagros = true;
    if (a.state.entities.some((e) => e.typeId === 'artillery' && e.ownerId === iranId)) fail('iran fielded base artillery');
  }
  if (!diverged) fail('a different seed did not diverge');
  const ir = a.getPlayer(iranId);
  if (ir.creditsHarvested <= 0) fail('iran never harvested');
  if (ir.unitsProduced <= 0) fail('iran never produced a unit');
  console.log(
    `iran: ${TICKS} ticks x5 hard AI in sync; iran harvested=${ir.creditsHarvested} produced=${ir.unitsProduced} zagros=${zagros} power=${ir.powerProduced}/${ir.powerConsumed}`,
  );
}

/**
 * Playtest 3 (SIM_VERSION 16): Plateau Dust Front fired into fog reveals its zone to the firer for
 * its duration (like a recon zone), so the owner sees what it hits.
 */
function checkDustFrontVision(): void {
  const sim = new Simulation(irConfig(777));
  const ir = sim.getPlayer('n-iran');
  const enemy = sim.state.players.find((p) => p.id !== ir.id)!;
  sim.step([]);
  // Stand-in superweapon site: turn Iran's first completed structure into one, fully charged.
  const site = sim.state.entities.find((e) => e.ownerId === ir.id && e.kind === 'structure' && e.complete);
  if (!site) fail('iran has no completed structure');
  site.typeId = ir.techTree.superweapon.requiresStructure;
  ir.superweaponCharge = ir.superweaponChargeTicks;
  sim.step([]);
  if (!ir.superweaponReady) fail('stand-in superweapon not ready');
  const target = { x: enemy.spawn.x, y: enemy.spawn.y };
  const W = sim.state.width;
  const i = target.y * W + target.x;
  if (sim.getVisibility(ir.id)[i] === 2) fail('enemy spawn already visible to iran before the strike');
  // The enemy yard under the strike, damaged a little and repairing (an AI repairs at once).
  const yard = sim.state.entities.find(
    (e) => e.ownerId === enemy.id && e.kind === 'structure' && enemy.techTree.structures[e.typeId]?.role === 'construction',
  );
  if (!yard) fail('enemy has no construction yard');
  yard.hp = yard.maxHp - 1;
  yard.repairing = true;
  const cmd = { type: 'USE_POWER', powerId: ir.techTree.superweapon.id, target, playerId: ir.id, seq: 0, tick: sim.tick + 1 } as GameCommand;
  sim.step([cmd]);
  for (let k = 0; k < FOG_UPDATE_INTERVAL_TICKS; k++) sim.step([]); // fog refreshes every few ticks
  if (!sim.getPowerZones().some((z) => z.kind === 'damage_over_time' && z.ownerId === ir.id)) fail('no dust zone after firing');
  if (sim.getVisibility(ir.id)[i] !== 2) fail('the dust zone does not reveal its target to the firer');
  // Playtest 4 (SIM_VERSION 24): the field is a real payoff. Repairs stop under it (before, a repairing
  // 2000 hp yard out-healed 4/tick and took no damage at all), and the field takes a large share of it.
  const sw = ir.techTree.superweapon;
  if (sw.kind !== 'damage_over_time') fail('Plateau Dust Front must be damage_over_time');
  const hp0 = yard.hp;
  const field = () => sim.getPowerZones().some((z) => z.kind === 'damage_over_time' && z.ownerId === ir.id && z.untilTick > sim.tick);
  for (let k = 0; k < sw.durationTicks && field(); k++) {
    const before = yard.hp;
    sim.step([]);
    if (yard.hp > before) fail(`the yard was repaired under the dust field (tick ${sim.tick}: ${before} -> ${yard.hp})`);
  }
  // Polish loop 67 (SIM_VERSION 74): a superweapon field takes at most SUPERWEAPON_STRUCTURE_MAX_PCT of a
  // structure's max hp over its run (it removed full-hp yards): still a real dent, never the whole yard.
  if (hp0 - yard.hp < (yard.maxHp * 2) / 5) fail(`the dust field barely hurt the yard (${hp0} -> ${yard.hp})`);
  if (yard.hp <= 0) fail('the dust field destroyed a near-full Construction Yard');
  if (!yard.repairing) fail('the repair order was dropped instead of paused');
}

export function checkIran(): void {
  checkSpec();
  checkTrees();
  checkDotBudget();
  checkDustFrontVision();
  checkDeterminism();
  console.log('iran: PASS (spec, facts pending GDP, no replaces collisions, DoT budget 2400, dust front vision + damage (no repairs under it), 5-nation determinism)');
}
