/**
 * Skirmish AI regressions (polish loop 13):
 * - an enemy unit inside the AI's base that no AI unit can engage (an attack helicopter over a
 *   light-tank army) does not freeze the AI's attack waves;
 * - an AI that lost its construction yard and MCV keeps producing from its factories and queues an
 *   MCV at its war factory to rebuild;
 * - the AI never fires a damaging superweapon onto its own siege army.
 * Polish loop 66: damaging powers aim only at enemy structures on tiles the AI has explored.
 * Polish loop 67: ... only at structures it has seen (a tile explored once while empty hides what is
 * built there later under fog).
 * Polish loop 15 (SIM_VERSION 18):
 * - a spawn power aimed at a staging point on rock moves to the nearest open visible tile and fires;
 * - a hard AI saves the full price of its next structure (the 5000-credit superweapon site)
 *   instead of spending everything above a 1500 reserve on combat units.
 * Polish loop 16 (SIM_VERSION 19):
 * - the AI does not send its waves at a surrendered nation's inert structures while a live enemy
 *   remains (random map, 3 nations, seed 11: the first hard wave went to the empty yard).
 * Polish loop 17 (SIM_VERSION 21):
 * - a Normal AI's first wave is firstWave units, not its whole home army (it sent 34-38);
 * - idle units do not auto-acquire a surrendered nation's inert husks;
 * - an unarmed unit under fire (an MCV shelled by artillery) alerts its idle own neighbours.
 * Polish loop 18 (SIM_VERSION 23):
 * - STOP drops move / attack orders and waypoints; the units hold where they stand;
 * - idle artillery does not auto-acquire a target beyond its own sight on a tile its owner cannot
 *   see (it shelled tanks from black fog), but does once a spotter sees it;
 * - an armed victim that cannot hit its attacker (a light tank under a helicopter) alerts idle
 *   neighbours that can (a rocket trooper);
 * - an AI with refineries but no harvester and no money sells a spare structure and buys one.
 * Playtest 4 batch 2 (SIM_VERSION 25):
 * - Easy stops producing at maxArmy combat units in all (home plus wave attackers);
 * - an AI allied with a human-led nation, build order done and credits to spare, spends them on
 *   units despite the Easy caps; the same AI next to a hostile human (or none) does not.
 * Polish loop 23 (SIM_VERSION 30):
 * - several idle factories queuing in one think keep the reserve: their combat buys together stay
 *   within the credits above the next structure's price.
 * Polish loop 27 (SIM_VERSION 36):
 * - REPAIR spends only above the build-order reserve; after RESERVE_RELAX_TICKS saving for the same
 *   structure, half its price is released for combat units;
 * - a hostile unit shelling an AI structure from beyond the base radius draws the home army;
 * - a wave wiped to the last unit shrinks the next wave (it only grew, so a crippled AI turtled).
 * Polish loop 34 (SIM_VERSION 42):
 * - Easy builds no combat unit outranging the Gun Turret;
 * - a collapsed AI sells its superweapon site (or a spare refinery) for a harvester;
 * - an AI without a yard sells a spare structure to afford the MCV that rebuilds it.
 * Polish loop 44 (SIM_VERSION 54):
 * - a healthy AI's wiped wave does not shrink the next; a large home army goes out after the first
 *   wave; a wave is not re-ordered by the retarget step in the same think.
 * Polish loop 48 (SIM_VERSION 59):
 * - a collapsed AI with an unpaid harvester queued buys no combat unit until the harvester is paid;
 * - a wave firing at a target its repair outheals moves on;
 * - a vital crew started below the reserve is not toggled off and on around 40% hp.
 * Polish loop 49 (SIM_VERSION 60):
 * - an AI without a yard defends its base (raiders at the war factory draw the home army);
 * - Emergency Repair goes to the tile covering the most hurt own entities, only when it covers 2+.
 */

import { TICK_RATE_HZ, compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { FOG_UPDATE_INTERVAL_TICKS } from '../constants';
import { Simulation } from '../Simulation';
import { spotted } from './spotted';
import { AI_BASE_RADIUS_TILES, AI_DIFFICULTIES, FINAL_AI_DIFFICULTIES } from '@/config/ai';
import { AI_ALLY_HINT, AI_DIFFICULTY_HINT } from '@/config/aiLabels';
import { AIController } from '../ai/AIController';
import { Terrain, isTerrainPassable, type Entity, type PlayerState } from '../types';
import type { TilePos } from '@/shared/types';

function fail(msg: string): never {
  console.error(`FAIL: aiRules: ${msg}`);
  process.exit(1);
}

/** An AI offensive order: an explicit ATTACK, or (waves, SIM_VERSION 37) an attack-move. */
function isOffensive(c: GameCommand): boolean {
  return c.type === 'ATTACK' || (c.type === 'MOVE' && c.attackMove === true);
}

/** What an offensive order aims at: the ATTACK target, or the structure / unit on an attack-move's tile. */
function offensiveTarget(sim: Simulation, c: GameCommand): Entity | undefined {
  if (c.type === 'ATTACK') return sim.getEntity(c.targetId);
  if (c.type !== 'MOVE') return undefined;
  const st = sim.state;
  const id = st.structureGrid[c.target.y * st.width + c.target.x];
  if (id) return sim.getEntity(id);
  return st.entities.find((e) => e.hp > 0 && Math.floor(e.x / S) === c.target.x && Math.floor(e.y / S) === c.target.y);
}

/** Private Simulation helpers the scenarios use to set up a position directly. */
type SimPrivate = {
  footprintError: (p: PlayerState, x: number, y: number, w: number, h: number, ignoreId: number) => string | null;
  placeStructure: (p: PlayerState, def: unknown, x: number, y: number, complete: boolean) => Entity;
  spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity;
  st: { tick: number };
};

function make(countryB = 'russia'): { sim: Simulation; priv: SimPrivate } {
  const cfg: MatchConfig = {
    matchId: 'AIRULES',
    matchSeed: 7,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'b', name: 'B', slot: 1, countryId: countryB },
    ],
  };
  const sim = new Simulation(cfg);
  return { sim, priv: sim as unknown as SimPrivate };
}

function yardOf(sim: Simulation, owner: string): Entity {
  return sim.state.entities.find((e) => e.ownerId === owner && e.typeId === 'construction_yard') ?? fail(`${owner} has no yard`);
}

function placeNear(sim: Simulation, priv: SimPrivate, p: PlayerState, id: string, near: Entity): Entity {
  const def = p.techTree.structures[id] ?? fail(`${p.id} cannot build ${id}`);
  const x0 = Math.floor(near.x / S);
  const y0 = Math.floor(near.y / S);
  for (let r = 1; r <= 9; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (priv.footprintError(p, x0 + dx, y0 + dy, def.footprint.w, def.footprint.h, -1) === null) {
          return priv.placeStructure(p, def, x0 + dx, y0 + dy, true);
        }
      }
  return fail(`no room for ${id}`);
}

/** Steps `ticks` ticks with B driven by `ai`; returns every command it issued. */
/**
 * The hard build order's structures before its superweapon site, plus a power plant: since polish loop
 * 57 Ruthless uses Seasoned's order, whose base placed all at once runs short of power, and a power
 * shortage rightly comes before saving for the site.
 */
function baseBeforeSite(order: readonly string[]): string[] {
  return [...order.slice(0, order.indexOf('superweapon_site')), 'power_plant'];
}

function drive(sim: Simulation, ai: AIController, ticks: number): GameCommand[] {
  const all: GameCommand[] = [];
  for (let t = 0; t < ticks; t++) {
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    all.push(...cmds);
    sim.step(cmds.sort(compareCommands));
  }
  return all;
}

function checkUnengageableIntruder(): void {
  const { sim, priv } = make();
  const a = sim.getPlayer('a');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  for (let k = 0; k < 12; k++) priv.spawnUnitNear(b, b.techTree.units.light_tank, yard);
  const heli = priv.spawnUnitNear(a, a.techTree.units.attack_helicopter, yard);
  heli.x = yard.x + 10 * S;
  heli.y = yard.y + 2 * S;
  heli.prevX = heli.x;
  heli.prevY = heli.y;
  const tank = sim.state.entities.find((e) => e.ownerId === 'b' && e.typeId === 'light_tank')!;
  if (sim.canEngage(tank, heli)) fail('setup: a light tank can engage a helicopter');
  priv.st.tick = 6000; // past every first-attack tick
  const cmds = drive(sim, new AIController(sim, 'b', 'normal'), 600);
  if (!cmds.some(isOffensive)) fail('a helicopter the army cannot hit, parked in the base, froze the AI waves');
}

function checkNoYard(): void {
  const { sim, priv } = make();
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  for (const id of ['power_plant', 'power_plant', 'barracks', 'war_factory', 'tech_center']) placeNear(sim, priv, b, id, yard);
  b.credits = 20000;
  yard.hp = 0;
  for (const e of sim.state.entities) if (e.ownerId === 'b' && e.typeId === 'mcv') e.hp = 0;
  sim.step([]); // remove the dead
  const cmds = drive(sim, new AIController(sim, 'b', 'normal'), 400);
  const builds = cmds.filter((c) => c.type === 'BUILD_UNIT');
  if (!builds.some((c) => c.type === 'BUILD_UNIT' && c.unitTypeId !== 'mcv')) fail('an AI without a yard stopped producing units');
  const mcvs = builds.filter((c) => c.type === 'BUILD_UNIT' && c.unitTypeId === 'mcv').length;
  if (mcvs !== 1) fail(`an AI without a yard queued ${mcvs} MCVs (expected exactly 1)`);
}

/** Marks every tile explored for `owner` (fogged, as after a scout passed by while it was empty). */
function exploreAll(sim: Simulation, owner: string): void {
  const vis = sim.getVisibility(owner);
  for (let i = 0; i < vis.length; i++) if (vis[i] === 0) vis[i] = 1;
}

/**
 * `ai` sees the tiles `at` keeps right now and notes the enemy structures there (polish loop 67: AI
 * powers aim only at structures seen); the next sim tick fogs the tiles again.
 */
function spot(sim: Simulation, ai: AIController, owner: string, at: (x: number, y: number) => boolean = () => true): void {
  const vis = sim.getVisibility(owner);
  const W = sim.state.width;
  for (let i = 0; i < vis.length; i++) if (at(i % W, Math.floor(i / W))) vis[i] = 2;
  (ai as unknown as { noteSeenStructures: (me: PlayerState) => void }).noteSeenStructures(sim.getPlayer(owner));
}

function checkNoSelfStrike(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yardB = yardOf(sim, 'b');
  const yardA = yardOf(sim, 'a');
  placeNear(sim, priv, b, b.techTree.superweapon.requiresStructure, yardB);
  const tankDef = b.techTree.units.heavy_tank ?? b.techTree.units.light_tank;
  const tanks: Entity[] = [];
  for (let k = 0; k < 6; k++) tanks.push(priv.spawnUnitNear(b, tankDef, yardA));
  b.superweaponCharge = b.superweaponChargeTicks - 1;
  const ai = new AIController(sim, 'b', 'hard');
  spot(sim, ai, 'b');
  const lostBefore = b.unitsLost;
  drive(sim, ai, 200);
  if (b.unitsLost !== lostBefore) fail(`the AI's own power killed ${b.unitsLost - lostBefore} of its siege tanks`);
  if (tanks.some((u) => u.hp * 2 < u.maxHp)) fail('the AI fired a damaging power onto its own siege army');
}

/**
 * Playtest 12 (SIM_VERSION 68): Seasoned (normal) holds a charged superweapon until superweaponFromTick
 * (its Lance razed a newcomer's base at 8:45), then fires it; Ruthless (hard) fires at once.
 */
function checkSeasonedHoldsSuperweapon(): void {
  const from = AI_DIFFICULTIES.normal.superweaponFromTick;
  if (from < TICK_RATE_HZ * 60 * 10) fail(`Seasoned may fire its superweapon from ${from} ticks (want 10+ minutes)`);
  if (AI_DIFFICULTIES.hard.superweaponFromTick !== 0) fail('Ruthless lost its early superweapon');
  const fired = (difficulty: 'normal' | 'hard', tick: number): boolean => {
    const { sim, priv } = make('russia');
    const b = sim.getPlayer('b');
    placeNear(sim, priv, b, b.techTree.superweapon.requiresStructure, yardOf(sim, 'b'));
    priv.st.tick = tick;
    b.superweaponCharge = b.superweaponChargeTicks - 1;
    const ai = new AIController(sim, 'b', difficulty);
    spot(sim, ai, 'b');
    const cmds = drive(sim, ai, 200);
    return cmds.some((c) => c.type === 'USE_POWER' && c.powerId === b.techTree.superweapon.id);
  };
  if (fired('normal', from - 400)) fail('Seasoned fired its superweapon before superweaponFromTick');
  if (!fired('normal', from)) fail('Seasoned never fired its superweapon after superweaponFromTick');
  if (!fired('hard', 2000)) fail('Ruthless held its charged superweapon');
}

/**
 * Polish loop 66: the AI aims damaging powers only at enemy structures on tiles it has explored (the
 * honesty rule acquireTarget follows); its superweapon landed on bases it had never scouted.
 */
function checkPowersNeedScouting(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  placeNear(sim, priv, b, b.techTree.superweapon.requiresStructure, yardOf(sim, 'b'));
  const yardA = yardOf(sim, 'a');
  const vis = sim.getVisibility('b');
  const W = sim.state.width;
  for (const e of sim.state.entities) {
    if (e.ownerId !== 'a' || e.kind !== 'structure') continue;
    const i = (Math.floor(e.y / S) + (e.tileH >> 1)) * W + Math.floor(e.x / S) + (e.tileW >> 1);
    if (vis[i] !== 0) fail('setup: the AI has already explored a structure of its enemy');
  }
  b.superweaponCharge = b.superweaponChargeTicks - 1;
  const ai = new AIController(sim, 'b', 'hard');
  const swFired = (cmds: GameCommand[]) => cmds.some((c) => c.type === 'USE_POWER' && c.powerId === b.techTree.superweapon.id);
  if (swFired(drive(sim, ai, 200))) fail('the AI fired its superweapon at a base it has never scouted');
  // Polish loop 67: explored (fogged) is not seen. The whole map explored while the AI never saw a
  // building there (an early wave passed an empty area, the base went up later under fog): no target.
  exploreAll(sim, 'b');
  if (swFired(drive(sim, ai, 200))) fail('the AI fired its superweapon at structures on explored tiles it never saw');
  // Seen once (a scout looked at the yard): now a target, also after the tiles fog over again.
  const yx = Math.floor(yardA.x / S);
  const yy = Math.floor(yardA.y / S);
  spot(sim, ai, 'b', (x, y) => x >= yx && x < yx + yardA.tileW && y >= yy && y < yy + yardA.tileH);
  const seen = (ai as unknown as { seenStructures: Set<number> }).seenStructures;
  if (!seen.has(yardA.id)) fail('the AI did not note the enemy yard it saw');
  // A building put up later on explored, fogged ground is not known until it is seen.
  const later = placeNear(sim, priv, sim.getPlayer('a'), 'power_plant', yardA);
  const after = drive(sim, ai, 60);
  if (seen.has(later.id)) fail('the AI noted a structure built under fog on tiles it had only explored');
  if (!swFired([...after, ...drive(sim, ai, 200)])) fail('the AI never fired its superweapon at a base it has seen');
}

function checkSpawnPowerOffRock(): void {
  const { sim, priv } = make('china');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  placeNear(sim, priv, b, 'power_plant', yard);
  placeNear(sim, priv, b, 'radar', yard);
  // A refinery with its harvester: with no income at all the AI would sell the radar (polish loop 21).
  placeNear(sim, priv, b, 'refinery', yard);
  const i = b.techTree.supportPowers.findIndex((sp) => sp.id === 'paratrooper_drop');
  if (i < 0) fail('setup: china has no paratrooper_drop');
  b.powerCooldowns[i] = 0;
  b.credits = 0; // nothing else to do
  const ai = new AIController(sim, 'b', 'hard');
  const anchor = { x: Math.floor(yard.x / S) + (yard.tileW >> 1), y: Math.floor(yard.y / S) + (yard.tileH >> 1) };
  const staging = (ai as unknown as { stagingPoint: (me: PlayerState, a: TilePos) => TilePos }).stagingPoint(b, anchor);
  const st = sim.state;
  // The staging point and its ring sit on rock.
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const x = staging.x + dx;
      const y = staging.y + dy;
      if (x >= 0 && y >= 0 && x < st.width && y < st.height && st.structureGrid[y * st.width + x] === 0) st.tiles[y * st.width + x] = Terrain.Rock;
    }
  const cmds = drive(sim, ai, 120);
  if (!cmds.some((c) => c.type === 'USE_POWER' && c.powerId === 'paratrooper_drop')) fail('the AI never aimed its spawn power');
  if (b.powerCooldowns[i] === 0) fail('the AI aimed its spawn power at rock and it never fired');
}

function checkSavesForSuperweapon(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  // Everything the hard build order places before its superweapon site (incl. the F1 defences).
  const hardOrder = AI_DIFFICULTIES.hard.buildOrder;
  const order = baseBeforeSite(hardOrder);
  for (const id of order) placeNear(sim, priv, b, id, yard);
  const site = b.techTree.structures.superweapon_site ?? fail('setup: no superweapon_site');
  if (site.cost <= 1500) fail('setup: the site is no dearer than the old reserve cap');
  b.credits = site.cost - 1;
  const cmds = drive(sim, new AIController(sim, 'b', 'hard'), 100);
  const combat = cmds.filter((c) => c.type === 'BUILD_UNIT' && b.techTree.units[c.unitTypeId]?.weapon);
  if (combat.length) fail(`with ${site.cost - 1} credits the hard AI spent its superweapon savings on ${combat.length} combat units`);
}

/**
 * Polish loop 23 (SIM_VERSION 30): with several idle factories queuing in one think, the combat buys
 * together stay within the credits above the reserve (each factory used to size its pick against
 * the full surplus, so six factories queued 4500 credits of units out of a 1200 surplus).
 */
function checkReserveAcrossProducers(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const hardOrder = AI_DIFFICULTIES.hard.buildOrder;
  for (const id of baseBeforeSite(hardOrder)) placeNear(sim, priv, b, id, yard);
  placeNear(sim, priv, b, 'barracks', yard);
  placeNear(sim, priv, b, 'war_factory', yard);
  const harvester = b.techTree.units[b.techTree.structures.refinery?.freeUnit ?? ''] ?? fail('setup: no harvester');
  for (let k = 0; k < 6; k++) priv.spawnUnitNear(b, harvester, yard); // not short of harvesters
  const site = b.techTree.structures.superweapon_site ?? fail('setup: no superweapon_site');
  const surplus = 1200;
  b.credits = site.cost + surplus;
  const ai = new AIController(sim, 'b', 'hard');
  let spent = 0;
  for (let t = 0; t < 200; t++) {
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    for (const c of cmds) if (c.type === 'BUILD_UNIT' && b.techTree.units[c.unitTypeId]?.weapon) spent += b.techTree.units[c.unitTypeId].cost;
    // Once the site is ordered the reserve moves on to the next structure.
    if (cmds.some((c) => c.type === 'BUILD_STRUCTURE' && c.structureTypeId === 'superweapon_site')) break;
    sim.step(cmds.sort(compareCommands));
  }
  if (spent > surplus) fail(`with ${surplus} credits above the site's price the hard AI's factories queued ${spent} credits of combat units`);
}

function checkIgnoresDefeatedHusks(): void {
  const cfg: MatchConfig = {
    matchId: 'AIHUSK',
    matchSeed: 11,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
      { id: 'c', name: 'C', slot: 2, countryId: 'china' },
    ],
  };
  const sim = new Simulation(cfg);
  const ai = new AIController(sim, 'b', 'hard');
  let waves = 0;
  // Past Ruthless's first attack tick (4:00 since polish loop 57; it was 2:30).
  const until = AI_DIFFICULTIES.hard.firstAttackTick + 20 * 60;
  for (let t = 0; t < until; t++) {
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    if (sim.tick + 1 === 100) cmds.push({ type: 'SEAT_LEFT', seat: 'c', surrender: true, playerId: '#relay', seq: 0, tick: 100 } as GameCommand);
    for (const c of cmds) {
      if (!isOffensive(c)) continue;
      const e = offensiveTarget(sim, c);
      if (e?.ownerId === 'c') fail(`tick ${sim.tick + 1}: the AI attacked a surrendered nation's ${e.typeId} while nation a is alive`);
      waves++;
    }
    sim.step(cmds.sort(compareCommands));
  }
  if (!sim.getPlayer('c').defeated) fail('setup: c did not surrender');
  if (!sim.state.entities.some((e) => e.ownerId === 'c')) fail('setup: c left no inert structures');
  if (!waves) fail(`the AI sent no wave by tick ${until}`);
}

function checkNormalWaveSize(): string {
  const sizes: number[] = [];
  for (const seed of [3, 9]) {
    const cfg: MatchConfig = {
      matchId: 'AIWAVE',
      matchSeed: seed,
      tickRateHz: 20,
      inputDelayTicks: 3,
      mapId: 'random',
      players: [
        { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
        { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
      ],
    };
    const sim = new Simulation(cfg);
    const ai = new AIController(sim, 'b', 'normal');
    let first: number | null = null;
    for (let t = 0; t < 6000 && first === null; t++) {
      const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
      for (const c of cmds) if (isOffensive(c) && first === null && 'unitIds' in c) first = c.unitIds.length;
      sim.step(cmds.sort(compareCommands));
    }
    if (first === null) fail(`seed ${seed}: the Normal AI sent no wave by tick 6000`);
    if (first > AI_DIFFICULTIES.normal.firstWave) fail(`seed ${seed}: the Normal AI's first wave had ${first} units (firstWave ${AI_DIFFICULTIES.normal.firstWave})`);
    sizes.push(first);
  }
  return sizes.join('/');
}

function checkHuskNotAutoTargeted(): void {
  const cfg: MatchConfig = {
    matchId: 'HUSK',
    matchSeed: 4242,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: ['usa', 'china', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  const sim = new Simulation(cfg);
  const priv = sim as unknown as SimPrivate;
  let seq = 0;
  const step = (cmds: Record<string, unknown>[] = []) => sim.step(cmds.map((c) => ({ ...c, tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand));
  step();
  step([{ type: 'SEAT_LEFT', playerId: '#relay', seat: 'n-2', surrender: true }]);
  if (!sim.getPlayer('n-2').defeated) fail('setup: n-2 did not surrender');
  const husk = sim.state.entities.find((e) => e.ownerId === 'n-2' && e.kind === 'structure') ?? fail('setup: no husk');
  const usa = sim.getPlayer('n-0');
  const tank = priv.spawnUnitNear(usa, usa.techTree.units.heavy_tank, yardOf(sim, 'n-0'));
  tank.x = tank.prevX = (Math.floor(husk.x / S) - 4) * S + (S >> 1);
  tank.y = tank.prevY = husk.y + (S >> 1);
  tank.order = 'idle';
  const hp0 = husk.hp;
  for (let i = 0; i < 200; i++) step();
  if (tank.targetId === husk.id || husk.hp !== hp0) fail(`an idle tank auto-attacked a surrendered nation's ${husk.typeId} (hp ${hp0} -> ${husk.hp})`);
}

/**
 * Polish loop 32 (SIM_VERSION 40): a unit already shooting a nation's structure on an auto target
 * lets it go once that nation surrenders (its structures become inert husks).
 */
function checkAutoTargetDroppedOnDefeat(): void {
  const cfg: MatchConfig = {
    matchId: 'HUSK2',
    matchSeed: 4242,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: ['usa', 'china', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  const sim = new Simulation(cfg);
  const priv = sim as unknown as SimPrivate;
  let seq = 0;
  const step = (cmds: Record<string, unknown>[] = []) => sim.step(cmds.map((c) => ({ ...c, tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand));
  step();
  const target = sim.state.entities.find((e) => e.ownerId === 'n-2' && e.kind === 'structure') ?? fail('setup: no n-2 structure');
  const usa = sim.getPlayer('n-0');
  const tank = priv.spawnUnitNear(usa, usa.techTree.units.heavy_tank, yardOf(sim, 'n-0'));
  tank.x = tank.prevX = (Math.floor(target.x / S) - 4) * S + (S >> 1);
  tank.y = tank.prevY = target.y + (S >> 1);
  tank.order = 'attack';
  tank.targetId = target.id;
  tank.autoTarget = true;
  for (let i = 0; i < 40; i++) step();
  if (tank.targetId !== target.id) fail('setup: the tank dropped its live auto target');
  step([{ type: 'SEAT_LEFT', playerId: '#relay', seat: 'n-2', surrender: true }]);
  if (!sim.getPlayer('n-2').defeated) fail('setup: n-2 did not surrender');
  const hp0 = target.hp;
  for (let i = 0; i < 200; i++) step();
  if (tank.targetId === target.id || target.hp < hp0) fail(`a tank kept shelling a surrendered nation's ${target.typeId} on an auto target (hp ${hp0} -> ${target.hp})`);
}

/**
 * Polish loop 47 (SIM_VERSION 58): an AI's factory rally follows its staging point. It was sent once
 * per factory, so after the nation it faced fell every new unit still gathered toward the dead base.
 */
function checkRallyFollowsStaging(): void {
  const cfg: MatchConfig = {
    matchId: 'RALLY',
    matchSeed: 4242,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: ['usa', 'china', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  const sim = new Simulation(cfg);
  const priv = sim as unknown as SimPrivate;
  const me = sim.getPlayer('n-0');
  const factory = placeNear(sim, priv, me, 'war_factory', yardOf(sim, 'n-0'));
  const ai = new AIController(sim, 'n-0', 'normal');
  let seq = 0;
  const rallies: TilePos[] = [];
  const run = (ticks: number, extra: Record<string, unknown>[] = []) => {
    for (let t = 0; t < ticks; t++) {
      const cmds = ai.update().map((c) => ({ ...c, playerId: 'n-0' }) as Record<string, unknown>);
      for (const c of cmds) {
        const r = c as unknown as GameCommand;
        if (r.type === 'SET_RALLY' && r.target && r.structureIds.includes(factory.id)) rallies.push(r.target);
      }
      const all = [...cmds, ...(t === 0 ? extra : [])];
      sim.step(all.map((c) => ({ ...c, tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand).sort(compareCommands));
    }
  };
  run(200);
  const sent = (): number => rallies.length;
  if (sent() !== 1) fail(`setup: expected one rally for the war factory, got ${sent()}`);
  const first = rallies[0];
  // The nation the rally faces (the nearest hostile spawn) surrenders.
  const others = sim.state.players.filter((p) => p.id !== me.id);
  const d2 = (p: PlayerState) => (p.spawn.x - me.spawn.x) ** 2 + (p.spawn.y - me.spawn.y) ** 2;
  const nearest = others.reduce((a, b) => (d2(b) < d2(a) ? b : a));
  run(200, [{ type: 'SEAT_LEFT', playerId: '#relay', seat: nearest.id, surrender: true }]);
  if (!sim.getPlayer(nearest.id).defeated) fail(`setup: ${nearest.id} did not surrender`);
  if (sent() !== 2) fail(`the war factory's rally was not re-sent after ${nearest.id} fell (${sent()} rallies)`);
  const after = rallies[1];
  if (after.x === first.x && after.y === first.y) fail('the re-sent rally still faces the fallen nation');
  const facing = others.find((p) => p.id !== nearest.id)!;
  // Aim: how well the rally's direction from home matches the direction to the remaining enemy.
  const aim = (t: TilePos) => {
    const ax = t.x - me.spawn.x;
    const ay = t.y - me.spawn.y;
    const bx = facing.spawn.x - me.spawn.x;
    const by = facing.spawn.y - me.spawn.y;
    return (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
  };
  if (aim(after) <= aim(first)) fail(`the new rally (${after.x},${after.y}) does not turn toward the remaining enemy ${facing.id}`);
}

/**
 * Polish loop 32 (SIM_VERSION 40): below the build-order reserve the AI still starts a crew on a
 * badly hit construction yard (it only kept crews already running before).
 */
function checkVitalRepairBelowReserve(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const hardOrder = AI_DIFFICULTIES.hard.buildOrder;
  for (const id of baseBeforeSite(hardOrder)) placeNear(sim, priv, b, id, yard);
  const harvester = b.techTree.units[b.techTree.structures.refinery?.freeUnit ?? ''] ?? fail('setup: no harvester');
  for (let k = 0; k < 6; k++) priv.spawnUnitNear(b, harvester, yard);
  const site = b.techTree.structures.superweapon_site ?? fail('setup: no superweapon_site');
  const ai = new AIController(sim, 'b', 'hard');
  let started = false;
  for (let t = 0; t < 60 && !started; t++) {
    b.credits = site.cost - 1; // saving for the site: below the reserve
    yard.hp = yard.maxHp / 5;
    yard.repairing = false;
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    for (const c of cmds) if (c.type === 'REPAIR' && c.enabled && c.structureIds.includes(yard.id)) started = true;
    sim.step(cmds.sort(compareCommands));
  }
  if (!started) fail('an AI below its build-order reserve never repaired its yard at 20% hp');
}

/**
 * Polish loop 32 (SIM_VERSION 40): Medium keeps building past its starting cap as the game goes on
 * (it banked $20-35k with ~10 units). Polish loop 56 (SIM_VERSION 64): it no longer buys the dearest
 * unit with a bank, and fields only direct-fire units (range <= maxUnitRangeTiles): it fielded only
 * Artillery / Volna batteries and rocket troopers that outranged a newcomer's Gun Turret.
 */
function checkMediumSpendsBank(): string {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const p = AI_DIFFICULTIES.medium;
  if (p.surplusBuysBest) fail('Medium buys the dearest unit with a bank again (it outclassed Seasoned)');
  if (p.maxUnitRangeTiles <= 0 || p.maxUnitRangeTiles > 6) fail(`Medium's unit range limit is ${p.maxUnitRangeTiles} (want 1..6, the Gun Turret's range)`);
  for (const id of p.buildOrder) placeNear(sim, priv, b, id, yard);
  priv.st.tick = p.firstAttackTick + 20 * 60 * 4; // two growth steps in: cap maxArmy + 2 x growth
  for (let k = 0; k < p.maxArmy; k++) priv.spawnUnitNear(b, b.techTree.units.light_tank, yard);
  const ai = new AIController(sim, 'b', 'medium');
  const picks: string[] = [];
  for (let t = 0; t < 200; t++) {
    b.credits = 20000;
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    for (const c of cmds) if (c.type === 'BUILD_UNIT' && b.techTree.units[c.unitTypeId]?.weapon) picks.push(c.unitTypeId);
    sim.step(cmds.sort(compareCommands));
  }
  if (!picks.length) fail(`a Medium AI with ${p.maxArmy} units and $20000 four minutes after its first attack tick queued no combat unit`);
  for (const id of new Set(picks)) {
    const range = b.techTree.units[id].weapon?.rangeTiles ?? 0;
    if (range > p.maxUnitRangeTiles) fail(`a Medium AI bought ${id} (range ${range}) beyond its ${p.maxUnitRangeTiles}-tile limit`);
  }
  return `Medium with a bank bought ${picks.length} direct-fire units (${[...new Set(picks)].join('/')})`;
}

/**
 * Polish loop 56 (SIM_VERSION 64): a collapsed AI with an unpaid combat unit at the head of its war
 * factory queue spent each sale on that unit (the head is paid as soon as credits cover it), sold
 * everything it could and never bought a harvester again. It now cancels the unpaid combat items.
 */
function checkCollapsedCancelsUnpaid(): string {
  const { sim } = make('usa');
  const b = sim.getPlayer('b');
  const ai = new AIController(sim, 'b', 'normal');
  const wf = () => sim.state.entities.find((e) => e.ownerId === 'b' && e.hp > 0 && e.complete && e.typeId === 'war_factory');
  while (!wf() && sim.tick < 20 * 60 * 6) drive(sim, ai, 20);
  const factory = wf() ?? fail('setup: the AI built no war factory in 6 minutes');
  const harvesterId = b.techTree.structures.refinery?.freeUnit ?? fail('setup: no harvester');
  const combat = b.techTree.units.light_tank ?? fail('setup: no light tank');
  for (const e of sim.state.entities) {
    if (e.ownerId !== 'b') continue;
    if (e.typeId === harvesterId) e.hp = 0;
    if (e.kind === 'structure') {
      e.productionQueue = [];
      e.productionSeats = [];
      e.productionActive = false;
    }
  }
  factory.productionQueue = [combat.id];
  factory.productionSeats = [0];
  b.credits = 600;
  const cmds = drive(sim, ai, 20 * 60 * 3);
  const alive = sim.state.entities.filter((e) => e.ownerId === 'b' && e.hp > 0 && e.typeId === harvesterId).length;
  if (!alive) fail(`a collapsed AI with an unpaid ${combat.id} queued never got a harvester back (credits ${b.credits})`);
  if (!cmds.some((c) => c.type === 'CANCEL_QUEUE_ITEM' && c.producerId === factory.id)) fail('a collapsed AI did not cancel the unpaid combat unit');
  return `collapsed AI cancels an unpaid ${combat.id} and rebuys a harvester`;
}

/**
 * Polish loop 56 (SIM_VERSION 64): Regular (medium) sits below Seasoned (normal). AI-vs-AI, sides
 * swapped: with surplus-buys-best Regular won half its matches against Seasoned.
 * Globe loop 61: every nation against itself (10 games), not two pairs of different nations (4 games): the
 * stronger nation of a pair won from both seats, whichever level played it, and the count said 2 of 4.
 */
function checkMediumBelowNormal(): string {
  let mediumWins = 0;
  let games = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    for (const flip of [false, true]) {
      const diffs = flip ? (['normal', 'medium'] as const) : (['medium', 'normal'] as const);
      const cs = ['usa', 'russia', 'china', 'iran', 'united_kingdom'];
      const sim = new Simulation({
        matchId: 'LADDER',
        matchSeed: seed,
        tickRateHz: 20,
        inputDelayTicks: 1,
        mapId: 'random',
        players: [0, 1].map((i) => ({ id: `p${i}`, name: `P${i}`, slot: i, countryId: cs[seed % 5] })),
      });
      const bots = [new AIController(sim, 'p0', diffs[0]), new AIController(sim, 'p1', diffs[1])];
      const seqs = [0, 0];
      let planned: GameCommand[] = [];
      for (let t = 0; t < 20 * 60 * 20 && sim.state.phase === 'running'; t++) {
        sim.step(planned.sort(compareCommands));
        planned = [];
        bots.forEach((bot, i) => {
          for (const c of bot.update()) planned.push({ ...c, seq: seqs[i]++, playerId: bot.playerId, tick: sim.tick + 1 } as GameCommand);
        });
      }
      games++;
      const w = sim.state.winnerId;
      if ((w === 'p0' && diffs[0] === 'medium') || (w === 'p1' && diffs[1] === 'medium')) mediumWins++;
    }
  }
  if (mediumWins * 2 >= games) fail(`Regular (medium) won ${mediumWins} of ${games} AI-vs-AI matches against Seasoned (normal)`);
  return `Regular won ${mediumWins}/${games} against Seasoned`;
}

/**
 * Polish loop 58: the skirmish help lines state minute figures that must match the profiles (Ruthless
 * kept promising a 2½-minute rush after loop 57 moved its first attack to 4 minutes).
 */
function checkDifficultyHintsMatchProfiles(): void {
  const MIN = TICK_RATE_HZ * 60;
  const minutes = (s: string) => (s.endsWith('½') ? Number(s.slice(0, -1)) + 0.5 : Number(s));
  const fmt = (ticks: number) => `${ticks / MIN} min`;
  for (const id of Object.keys(AI_DIFFICULTIES) as (keyof typeof AI_DIFFICULTIES)[]) {
    // The hints describe new matches, which all have MatchConfig.finalRules.
    const prof = FINAL_AI_DIFFICULTIES[id];
    for (const [kind, hint] of [['enemy', AI_DIFFICULTY_HINT[id]], ['ally', AI_ALLY_HINT[id]]] as const) {
      const where = `${id} ${kind} hint "${hint}"`;
      const first = /(?:attack|attacks|probe|waves)\b[^.]*?\b(?:around|about) (\d+½?) minutes/i.exec(hint);
      if (kind === 'enemy' && !first) fail(`${where} states no first-attack time`);
      if (first && minutes(first[1]) * MIN !== prof.firstAttackTick) fail(`${where} says the first attack comes at ${first[1]} min, the profile at ${fmt(prof.firstAttackTick)}`);
      const every = /(?:every|each) (?:(\d+½?) minutes|minute|(\d+) seconds)/i.exec(hint);
      if (every) {
        const ticks = every[1] ? minutes(every[1]) * MIN : every[2] ? Number(every[2]) * TICK_RATE_HZ : MIN;
        if (ticks !== prof.waveIntervalTicks) fail(`${where} says waves come ${every[0]}, the profile every ${fmt(prof.waveIntervalTicks)}`);
      }
      const tanks = /tanks only from about (\d+½?) minutes/i.exec(hint);
      if (tanks && minutes(tanks[1]) * MIN !== prof.heavyArmorFromTick) fail(`${where} says tanks from ${tanks[1]} min, the profile from ${fmt(prof.heavyArmorFromTick)}`);
      if (/double factories/i.test(hint)) fail(`${where} promises double factories, which no profile builds`);
      const sw = /superweapon strikes from about (\d+½?) minutes/i.exec(hint);
      if (sw && minutes(sw[1]) * MIN !== prof.superweaponFromTick) fail(`${where} says superweapon from ${sw[1]} min, the profile from ${fmt(prof.superweaponFromTick)}`);
      if (!sw && /superweapon/i.test(hint) && prof.superweaponFromTick > 0) fail(`${where} promises a superweapon without its ${fmt(prof.superweaponFromTick)} delay`);
    }
  }
}

/**
 * Polish loop 57 (SIM_VERSION 65): Ruthless (hard) sits above Seasoned (normal). Mirror countries, sides
 * swapped: with all-in waves every 30 s and an early second War Factory / Airfield, Ruthless won 0 of 8.
 * Polish loop 69 (SIM_VERSION 76): eight seeds (16 games), not four. Four sat on the edge at 5 of 8,
 * and one of those wins came from seed 1's extra ore field joining slot 0's home field (the unfair
 * start SIM 76 removes). Ruthless wins 10 of 16 both before and after that map fix.
 */
function checkNormalBelowHard(): string {
  let hardWins = 0;
  let games = 0;
  const cs = ['usa', 'russia', 'china', 'iran', 'united_kingdom'];
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    for (const flip of [false, true]) {
      const diffs = flip ? (['normal', 'hard'] as const) : (['hard', 'normal'] as const);
      const sim = new Simulation({
        matchId: 'LADDER',
        matchSeed: seed,
        tickRateHz: 20,
        inputDelayTicks: 1,
        mapId: 'random',
        players: [0, 1].map((i) => ({ id: `p${i}`, name: `P${i}`, slot: i, countryId: cs[seed % 5] })),
      });
      const bots = [new AIController(sim, 'p0', diffs[0]), new AIController(sim, 'p1', diffs[1])];
      const seqs = [0, 0];
      let planned: GameCommand[] = [];
      for (let t = 0; t < 20 * 60 * 20 && sim.state.phase === 'running'; t++) {
        sim.step(planned.sort(compareCommands));
        planned = [];
        bots.forEach((bot, i) => {
          for (const c of bot.update()) planned.push({ ...c, seq: seqs[i]++, playerId: bot.playerId, tick: sim.tick + 1 } as GameCommand);
        });
      }
      games++;
      const w = sim.state.winnerId;
      if ((w === 'p0' && diffs[0] === 'hard') || (w === 'p1' && diffs[1] === 'hard')) hardWins++;
    }
  }
  if (hardWins * 2 <= games) fail(`Ruthless (hard) won only ${hardWins} of ${games} mirror AI-vs-AI matches against Seasoned (normal)`);
  return `Ruthless won ${hardWins}/${games} mirror matches against Seasoned`;
}

function checkUnarmedAlertsGuards(): void {
  const { sim, priv } = make('china');
  let seq = 0;
  const step = (cmds: Record<string, unknown>[] = []) => sim.step(cmds.map((c) => ({ ...c, tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand));
  step();
  for (const e of sim.state.entities) if (e.kind === 'unit') e.hp = 0;
  step();
  const a = sim.getPlayer('a');
  const b = sim.getPlayer('b');
  const yardA = yardOf(sim, 'a');
  const put = (p: PlayerState, type: string, x: number, y: number): Entity => {
    const u = priv.spawnUnitNear(p, p.techTree.units[type] ?? fail(`no ${type} for ${p.id}`), yardOf(sim, p.id));
    u.x = u.prevX = x * S + (S >> 1);
    u.y = u.prevY = y * S + (S >> 1);
    u.order = 'idle';
    return u;
  };
  const bx = Math.floor(yardA.x / S) + 8;
  const by = Math.floor(yardA.y / S) + 1;
  const mcv = put(a, 'mcv', bx, by);
  if (a.techTree.units.mcv.weapon) fail('setup: the MCV is armed');
  const guards = [put(a, 'heavy_tank', bx - 2, by), put(a, 'heavy_tank', bx, by + 2)];
  const art = put(b, 'artillery', bx + 10, by);
  step([{ type: 'ATTACK', playerId: 'b', unitIds: [art.id], targetId: spotted(sim, 'b', mcv.id) }]);
  let answered = false;
  for (let i = 0; i < 600 && mcv.hp > 0 && art.hp > 0; i++) {
    step();
    if (guards.some((g) => g.targetId === art.id)) answered = true;
  }
  if (!answered) fail(`idle tanks 2 tiles from a shelled MCV never answered the artillery (mcv hp ${mcv.hp}, artillery hp ${art.hp})`);
}

/** A blank battlefield (seed 9, usa vs usa, every starting unit removed) and a unit placer. */
function blankField(): {
  sim: Simulation;
  step: (cmds?: Record<string, unknown>[]) => void;
  put: (owner: string, type: string, x: number, y: number) => Entity;
  open: (x: number, y: number) => boolean;
} {
  const cfg: MatchConfig = {
    matchId: 'AIRULES-18',
    matchSeed: 9,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'b', name: 'B', slot: 1, countryId: 'usa' },
    ],
  };
  const sim = new Simulation(cfg);
  const priv = sim as unknown as SimPrivate;
  let seq = 0;
  const step = (cmds: Record<string, unknown>[] = []) => sim.step(cmds.map((c) => ({ ...c, tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand));
  step();
  for (const e of sim.state.entities) if (e.kind === 'unit') e.hp = 0;
  step();
  const st = sim.state;
  const open = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < st.width && y < st.height && isTerrainPassable(st.tiles[y * st.width + x]) && st.structureGrid[y * st.width + x] === 0;
  const put = (owner: string, type: string, x: number, y: number): Entity => {
    const p = sim.getPlayer(owner);
    const u = priv.spawnUnitNear(p, p.techTree.units[type] ?? fail(`no ${type} for ${owner}`), yardOf(sim, owner));
    u.x = u.prevX = x * S + (S >> 1);
    u.y = u.prevY = y * S + (S >> 1);
    u.order = 'idle';
    return u;
  };
  return { sim, step, put, open };
}

function checkStop(): void {
  const { sim, step, put, open } = blankField();
  let x0 = -1;
  let y0 = -1;
  for (let y = 12; y < sim.state.height - 12 && x0 < 0; y++)
    for (let x = 12; x < sim.state.width - 12; x++) {
      let ok = true;
      for (let d = 0; d <= 10 && ok; d++) ok = open(x + d, y);
      if (ok) {
        x0 = x;
        y0 = y;
        break;
      }
    }
  if (x0 < 0) fail('setup: no open row for STOP');
  const tanks = [put('a', 'light_tank', x0, y0), put('a', 'light_tank', x0 + 1, y0)];
  const ids = tanks.map((t) => t.id);
  step([{ type: 'MOVE', playerId: 'a', unitIds: ids, target: { x: x0 + 10, y: y0 } }]);
  step([{ type: 'MOVE', playerId: 'a', unitIds: ids, target: { x: x0 + 10, y: y0 + 1 }, queue: true }]);
  for (let i = 0; i < 5; i++) step();
  if (!tanks.every((t) => t.order === 'move')) fail('setup: the tanks are not moving');
  step([{ type: 'STOP', playerId: 'b', unitIds: ids }]);
  if (!tanks.every((t) => t.order === 'move')) fail("STOP from another nation stopped A's tanks");
  step([{ type: 'STOP', playerId: 'a', unitIds: ids }]);
  for (const t of tanks) {
    if (t.order !== 'idle' || t.path.length || t.waypoints.length || t.targetId !== null || t.moveTarget !== null)
      fail(`a stopped tank kept its order (order ${t.order}, path ${t.path.length}, waypoints ${t.waypoints.length})`);
  }
  const at = tanks.map((t) => [t.x, t.y]);
  for (let i = 0; i < 40; i++) step();
  if (tanks.some((t, i) => Math.abs(t.x - at[i][0]) > S || Math.abs(t.y - at[i][1]) > S)) fail('stopped tanks kept walking');

  // Hold position (SIM_VERSION 24): an enemy inside sight but out of weapon range is not chased.
  if (!tanks.every((t) => t.holdPosition)) fail('STOP did not set holdPosition');
  const def = sim.getPlayer('a').techTree.units.light_tank;
  const gap = def.sightTiles; // in sight, beyond weapon range
  if (!def.weapon || def.weapon.rangeTiles >= gap) fail('setup: light tank range does not fall short of its sight');
  // In sight (acquire range = sight), beyond weapon reach (range + half a tile), on the tank's row.
  const bx = tanks[1].x + gap * S - (S >> 2);
  const tx = Math.floor(tanks[1].x / S);
  const ty = Math.floor(tanks[1].y / S);
  if (!open(Math.floor(bx / S), ty)) fail('setup: no open tile for the bait');
  const bait = put('b', 'rifleman', Math.floor(bx / S), ty);
  bait.x = bait.prevX = bx;
  bait.y = bait.prevY = tanks[1].y;
  const held = tanks.map((t) => [t.x, t.y]);
  for (let i = 0; i < 80; i++) step();
  if (tanks.some((t, i) => t.x !== held[i][0] || t.y !== held[i][1])) fail('a holding tank chased an enemy out of its weapon range');
  if (bait.hp <= 0) fail('setup: the bait died');
  // Control: the next order ends the hold, and the idle tank then closes on the enemy.
  step([{ type: 'MOVE', playerId: 'a', unitIds: [tanks[1].id], target: { x: tx, y: ty } }]);
  if (tanks[1].holdPosition) fail('a new order did not end the hold');
  let engaged = false;
  for (let i = 0; i < 120 && !engaged; i++) {
    step();
    engaged = tanks[1].targetId === bait.id;
  }
  if (!engaged) fail('control: a free tank ignored the enemy in its sight');
}

function checkNoFogFire(): void {
  const { sim, step, put, open } = blankField();
  const W = sim.state.width;
  let ax = -1;
  let ay = -1;
  // Away from A's structures (the artillery would shell a visible base instead).
  const farFromBases = (x: number, y: number) =>
    sim.state.entities.every((e) => e.kind !== 'structure' || e.ownerId !== 'a' || (Math.floor(e.x / S) - x) ** 2 + (Math.floor(e.y / S) - y) ** 2 > 16 * 16);
  for (let y = 12; y < sim.state.height - 12 && ax < 0; y++)
    for (let x = 14; x < W - 2; x++) {
      let ok = open(x, y) && farFromBases(x, y);
      for (let d = 1; d <= 10 && ok; d++) ok = open(x - d, y);
      if (ok) {
        ax = x;
        ay = y;
        break;
      }
    }
  if (ax < 0) fail('setup: no open row for the artillery');
  const art = put('b', 'artillery', ax, ay);
  const def = sim.getPlayer('b').techTree.units.artillery;
  if (!def.weapon || def.weapon.rangeTiles <= def.sightTiles + 2) fail('setup: artillery does not outrange its sight');
  const tank = put('a', 'light_tank', ax - 9, ay);
  const hp0 = tank.hp;
  for (let i = 0; i < 200; i++) step();
  if (sim.getVisibility('b')[ay * W + ax - 9] === 2) fail('setup: B sees the tank without a spotter');
  if (tank.hp !== hp0 || art.targetId === tank.id) fail(`idle artillery fired into fog at a tank it cannot see (hp ${hp0} -> ${tank.hp})`);
  // A spotter next to the tank: now B sees it, and the artillery may fire.
  put('b', 'rifleman', ax - 7, ay);
  if (sim.getVisibility('a')[ay * W + ax] === 2) fail('setup: A sees the artillery before it fires');
  for (let i = 0; i < 200 && tank.hp === hp0; i++) step();
  if (tank.hp === hp0) fail('idle artillery ignored a tank its spotter sees');
  // Muzzle flash (SIM_VERSION 24): the shot from beyond the tank's sight reveals the artillery to A.
  for (let i = 0; i < 400 && art.lastFireTick < 0 && tank.hp > 0; i++) step();
  if (art.lastFireTick < 0) fail('setup: the artillery never fired at the spotted tank');
  const shotTick = art.lastFireTick;
  for (let i = 0; i < FOG_UPDATE_INTERVAL_TICKS + 1; i++) step();
  const tankTiles = Math.abs(Math.floor(tank.x / S) - ax);
  if (sim.getVisibility('a')[ay * W + ax] !== 2) fail(`the shelled side cannot see the artillery that hit it (tick ${shotTick}, tank ${tankTiles} tiles away)`);
}

function checkArmedVictimAlerts(): void {
  const { sim, step, put, open } = blankField();
  let cx = -1;
  let cy = -1;
  for (let y = 12; y < sim.state.height - 12 && cx < 0; y++)
    for (let x = 12; x < sim.state.width - 12; x++) {
      let ok = true;
      for (let d = -4; d <= 6 && ok; d++) ok = open(x + d, y);
      if (ok) {
        cx = x;
        cy = y;
        break;
      }
    }
  if (cx < 0) fail('setup: no open row for the helicopter');
  const tank = put('a', 'light_tank', cx, cy);
  const trooper = put('a', 'rocket_trooper', cx - 3, cy);
  const heli = put('b', 'attack_helicopter', cx + 5, cy);
  if (sim.canEngage(tank, heli)) fail('setup: the light tank can hit the helicopter');
  step([{ type: 'ATTACK', playerId: 'b', unitIds: [heli.id], targetId: spotted(sim, 'b', tank.id) }]);
  let helped = false;
  for (let i = 0; i < 300 && tank.hp > 0 && !helped; i++) {
    step();
    helped = trooper.targetId === heli.id;
  }
  if (!helped) fail(`an idle rocket trooper 3 tiles away never answered a helicopter killing its tank (tank hp ${tank.hp})`);
}

function checkCollapseSells(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  for (const id of ['power_plant', 'power_plant', 'barracks', 'refinery', 'war_factory', 'radar']) placeNear(sim, priv, b, id, yard);
  sim.step([]);
  const harvesterId = b.techTree.structures.refinery?.freeUnit ?? fail('setup: no harvester');
  for (const e of sim.state.entities) if (e.ownerId === 'b' && e.typeId === harvesterId) e.hp = 0;
  sim.step([]);
  const cost = b.techTree.units[harvesterId].cost;
  b.credits = Math.floor(cost / 3);
  const typeOf = new Map(sim.state.entities.filter((e) => e.ownerId === 'b').map((e) => [e.id, e.typeId]));
  const cmds = drive(sim, new AIController(sim, 'b', 'hard'), 1200);
  const sells = cmds.filter((c) => c.type === 'SELL');
  if (!sells.length) fail(`an AI with no harvester and ${Math.floor(cost / 3)} credits never sold anything`);
  for (const c of sells) {
    const typeId = c.type === 'SELL' ? (typeOf.get(c.structureId) ?? '') : '';
    if (typeId === 'construction_yard' || typeId === 'refinery' || typeId === 'war_factory') fail(`the collapsed AI sold its ${typeId}`);
  }
  const rebuilt = sim.state.entities.some((e) => e.ownerId === 'b' && e.hp > 0 && (e.typeId === harvesterId || e.productionQueue.includes(harvesterId)));
  if (!rebuilt) fail('the collapsed AI sold but never rebuilt a harvester');
}

/**
 * SIM_VERSION 27: an unpaid queued harvester must not stop a collapsed AI from selling (it froze
 * at 995 credits forever), and two idle war factories must not both queue a harvester from one
 * harvester's worth of credits.
 */
function checkCollapseUnpaidHarvester(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  for (const id of ['power_plant', 'power_plant', 'barracks', 'refinery', 'war_factory', 'war_factory', 'radar']) placeNear(sim, priv, b, id, yard);
  sim.step([]);
  const harvesterId = b.techTree.structures.refinery?.freeUnit ?? fail('setup: no harvester');
  for (const e of sim.state.entities) if (e.ownerId === 'b' && e.typeId === harvesterId) e.hp = 0;
  sim.step([]);
  const cost = b.techTree.units[harvesterId].cost;
  const factories = sim.state.entities.filter((e) => e.ownerId === 'b' && e.hp > 0 && e.typeId === 'war_factory');
  if (factories.length < 2) fail('setup: two war factories');

  // Double queue: credits for one harvester, two idle factories, one think.
  b.credits = cost + Math.floor(cost / 2);
  const ai = new AIController(sim, 'b', 'hard');
  const first = drive(sim, ai, 60).filter((c) => c.type === 'BUILD_UNIT' && c.unitTypeId === harvesterId);
  if (first.length !== 1) fail(`two idle factories with credits for one harvester queued ${first.length} harvesters`);

  // Unpaid queued harvester: the AI must still sell to pay for it.
  const { sim: sim2, priv: priv2 } = make('russia');
  const b2 = sim2.getPlayer('b');
  const yard2 = yardOf(sim2, 'b');
  for (const id of ['power_plant', 'power_plant', 'barracks', 'refinery', 'war_factory', 'radar']) placeNear(sim2, priv2, b2, id, yard2);
  sim2.step([]);
  for (const e of sim2.state.entities) if (e.ownerId === 'b' && e.typeId === harvesterId) e.hp = 0;
  sim2.step([]);
  const wf = sim2.state.entities.find((e) => e.ownerId === 'b' && e.hp > 0 && e.typeId === 'war_factory') ?? fail('setup: war factory');
  wf.productionQueue.push(harvesterId);
  wf.productionSeats.push(0);
  wf.productionActive = false;
  b2.credits = cost - 100;
  const cmds = drive(sim2, new AIController(sim2, 'b', 'hard'), 1200);
  if (!cmds.some((c) => c.type === 'SELL')) fail('a collapsed AI with an unpaid harvester queued never sold anything');
  const alive = sim2.state.entities.some((e) => e.ownerId === 'b' && e.hp > 0 && e.typeId === harvesterId);
  const paid = sim2.state.entities.some((e) => e.ownerId === 'b' && e.hp > 0 && e.productionActive && e.productionQueue[0] === harvesterId);
  if (!alive && !paid) fail('a collapsed AI with an unpaid harvester queued sold but never paid for a harvester');
}

/**
 * Polish loop 48 (SIM_VERSION 59): with a cheap next structure (the Gun Turret) and an unpaid
 * harvester queued, reserve() counted the queued harvester as existing and held back no harvester
 * price, so every sale of a collapsed AI went to infantry from its idle barracks (seed 6, aus: it
 * sold its whole base and sat at 609 credits with no harvester). No combat unit may be queued until
 * the harvester is paid for.
 */
function checkCollapseNoCombatBeforeHarvester(): string {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const hardOrder = AI_DIFFICULTIES.hard.buildOrder;
  for (const id of hardOrder.slice(0, hardOrder.indexOf('gun_turret'))) placeNear(sim, priv, b, id, yard);
  sim.step([]);
  const harvesterId = b.techTree.structures.refinery?.freeUnit ?? fail('setup: no harvester');
  for (const e of sim.state.entities) if (e.ownerId === 'b' && e.typeId === harvesterId) e.hp = 0;
  sim.step([]);
  const wf = sim.state.entities.find((e) => e.ownerId === 'b' && e.hp > 0 && e.typeId === 'war_factory') ?? fail('setup: war factory');
  wf.productionQueue.push(harvesterId);
  wf.productionSeats.push(0);
  wf.productionActive = false;
  const cost = b.techTree.units[harvesterId].cost;
  const turret = b.techTree.structures.gun_turret ?? fail('setup: no gun_turret');
  b.credits = cost - 296; // 1104 in the probe: collapsed, yet well above the turret's price
  if (b.credits - turret.cost < 300) fail('setup: credits must leave room above the turret for infantry');
  const ai = new AIController(sim, 'b', 'hard');
  let paidAt = -1;
  let sells = 0;
  for (let t = 0; t < 6000 && paidAt < 0; t++) {
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    for (const c of cmds) {
      if (c.type === 'SELL') sells++;
      if (c.type === 'BUILD_UNIT' && c.unitTypeId !== harvesterId) fail(`a collapsed AI with an unpaid harvester queued bought a ${c.unitTypeId} at tick ${t}`);
    }
    sim.step(cmds.sort(compareCommands));
    const paid = sim.state.entities.some(
      (e) => e.ownerId === 'b' && e.hp > 0 && (e.typeId === harvesterId || (e.productionActive && e.productionQueue[0] === harvesterId)),
    );
    if (paid) paidAt = t;
  }
  if (paidAt < 0) fail(`a collapsed AI with an unpaid harvester queued never paid for it (${sells} sales)`);
  return `collapsed AI pays its queued harvester first (${sells} sale(s), paid at tick ${paidAt})`;
}

/**
 * Polish loop 21: an AI that lost its harvester factory (or every refinery and the factory) froze
 * forever: collapsed() needed both to stand, and buildStructures kept a harvester's price on top of
 * the factory's. It must now rebuild the way back, selling spare structures first when short.
 */
function checkCollapseLostProducer(): void {
  const setup = (lose: string[], credits: number) => {
    const { sim, priv } = make('russia');
    const b = sim.getPlayer('b');
    const yard = yardOf(sim, 'b');
    for (const id of ['power_plant', 'power_plant', 'barracks', 'refinery', 'war_factory', 'radar', 'missile_emplacement', 'gun_turret']) {
      placeNear(sim, priv, b, id, yard);
    }
    sim.step([]);
    const harvesterId = b.techTree.structures.refinery?.freeUnit ?? fail('setup: no harvester');
    for (const e of sim.state.entities) if (e.ownerId === 'b' && (e.typeId === harvesterId || lose.includes(e.typeId))) e.hp = 0;
    sim.step([]);
    if (sim.state.entities.some((e) => e.ownerId === 'b' && e.hp > 0 && (e.typeId === harvesterId || lose.includes(e.typeId)))) fail('setup: losses');
    b.credits = credits;
    return { sim, b, harvesterId };
  };
  const harvesting = (sim: Simulation, harvesterId: string) =>
    sim.state.entities.some((e) => e.ownerId === 'b' && e.hp > 0 && (e.typeId === harvesterId || (e.productionActive && e.productionQueue[0] === harvesterId)));

  // No war factory (the refinery stands), credits for the factory but not factory + harvester.
  const one = setup(['war_factory'], 2500);
  const cmds1 = drive(one.sim, new AIController(one.sim, 'b', 'normal'), 3000);
  if (!cmds1.some((c) => c.type === 'BUILD_STRUCTURE' && c.structureTypeId === 'war_factory')) {
    fail('an AI with a refinery, no war factory, no harvester and 2500 credits never rebuilt the factory');
  }
  if (!harvesting(one.sim, one.harvesterId)) fail('an AI that lost its war factory and harvesters never got a harvester back');

  // No refinery and no war factory, credits below a refinery: sell spare structures, then rebuild.
  const two = setup(['refinery', 'war_factory'], 1500);
  const typeOf = new Map(two.sim.state.entities.filter((e) => e.ownerId === 'b').map((e) => [e.id, e.typeId]));
  const cmds2 = drive(two.sim, new AIController(two.sim, 'b', 'normal'), 3000);
  const sold = cmds2.filter((c) => c.type === 'SELL').map((c) => (c.type === 'SELL' ? typeOf.get(c.structureId) : ''));
  if (!sold.length) fail('an AI with no refinery, no war factory and 1500 credits never sold anything');
  if (sold.includes('construction_yard')) fail('the collapsed AI sold its yard');
  if (!cmds2.some((c) => c.type === 'BUILD_STRUCTURE' && c.structureTypeId === 'refinery')) fail('the collapsed AI sold but never rebuilt a refinery');
  if (!harvesting(two.sim, two.harvesterId)) fail('an AI that lost its refineries never got a harvester back');
}

/**
 * Polish loop 34 (SIM_VERSION 42): Easy builds no combat unit that outranges the Gun Turret
 * (maxUnitRangeTiles): Russia's Volna battery (range 10, splash) and Artillery were its likeliest picks.
 */
function checkEasyRange(): string {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  for (const id of ['power_plant', 'power_plant', 'power_plant', 'barracks', 'refinery', 'war_factory', 'radar', 'tech_center']) placeNear(sim, priv, b, id, yard);
  sim.step([]);
  const limit = AI_DIFFICULTIES.easy.maxUnitRangeTiles;
  if (limit <= 0) fail('setup: Easy has no unit range limit');
  const long = b.techTree.unitIds.filter((id) => (b.techTree.units[id].weapon?.rangeTiles ?? 0) > limit);
  if (!long.includes('volna_battery')) fail(`setup: Russia's Volna battery should outrange ${limit} tiles (${long.join(', ')})`);
  const built: string[] = [];
  for (let round = 0; round < 6; round++) {
    b.credits = 20000;
    const cmds = drive(sim, new AIController(sim, 'b', 'easy'), 400);
    for (const c of cmds) if (c.type === 'BUILD_UNIT') built.push(c.unitTypeId);
    // Free the army cap so production keeps rolling.
    for (const e of sim.state.entities) if (e.ownerId === 'b' && e.kind === 'unit' && e.typeId !== 'mcv' && e.typeId !== b.techTree.structures.refinery?.freeUnit) e.hp = 0;
    sim.step([]);
  }
  const combat = built.filter((id) => b.techTree.units[id]?.weapon);
  if (combat.length < 8) fail(`setup: Easy built only ${combat.length} combat units`);
  const over = combat.filter((id) => long.includes(id));
  if (over.length) fail(`Easy built ${over.length} unit(s) outranging its ${limit}-tile limit: ${[...new Set(over)].join(', ')}`);
  // Normal is unchanged: no range limit.
  if (AI_DIFFICULTIES.normal.maxUnitRangeTiles !== 0 || AI_DIFFICULTIES.hard.maxUnitRangeTiles !== 0) fail('Normal / Hard got a unit range limit');
  return `Easy builds no unit beyond ${limit} tiles (${combat.length} combat units)`;
}

/**
 * Playtest 9 (SIM_VERSION 55): a Recruit probe led by a tank razed a newcomer who followed Field Orders
 * (a Gun Turret and Riflemen barely scratch heavy armour). Easy builds no heavy-armour unit before
 * heavyArmorFromTick, and does once that tick has passed.
 */
function checkEasyLightProbe(): string {
  const { sim, priv } = make('usa');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  for (const id of ['power_plant', 'power_plant', 'power_plant', 'barracks', 'refinery', 'war_factory', 'radar']) placeNear(sim, priv, b, id, yard);
  sim.step([]);
  const from = AI_DIFFICULTIES.easy.heavyArmorFromTick;
  if (from <= 0) fail('setup: Easy has no heavy-armour delay');
  const heavy = (id: string) => b.techTree.units[id]?.armorClass === 'heavy' && !!b.techTree.units[id]?.weapon;
  if (!b.techTree.unitIds.some(heavy)) fail('setup: USA has no armed heavy unit');
  const run = (): string[] => {
    const built: string[] = [];
    const ai = new AIController(sim, 'b', 'easy');
    for (let round = 0; round < 5; round++) {
      b.credits = 20000;
      for (const c of drive(sim, ai, 300)) if (c.type === 'BUILD_UNIT') built.push(c.unitTypeId);
      for (const e of sim.state.entities) if (e.ownerId === 'b' && e.kind === 'unit' && e.typeId !== 'mcv' && e.typeId !== b.techTree.structures.refinery?.freeUnit) e.hp = 0;
      sim.step([]);
    }
    return built.filter((id) => b.techTree.units[id]?.weapon);
  };
  const early = run();
  if (sim.tick >= from) fail(`setup: the early run reached tick ${sim.tick}`);
  if (early.length < 8) fail(`setup: Easy built only ${early.length} combat units early`);
  const earlyHeavy = early.filter(heavy);
  if (earlyHeavy.length) fail(`Easy built ${earlyHeavy.length} heavy unit(s) before tick ${from}: ${[...new Set(earlyHeavy)].join(', ')}`);
  (sim.state as { tick: number }).tick = from;
  const late = run();
  if (!late.some(heavy)) fail(`Easy built no heavy unit after tick ${from} (${late.join(', ')})`);
  if (AI_DIFFICULTIES.medium.heavyArmorFromTick !== 0 || AI_DIFFICULTIES.normal.heavyArmorFromTick !== 0 || AI_DIFFICULTIES.hard.heavyArmorFromTick !== 0)
    fail('only Recruit delays heavy armour');
  return `Easy builds no tanks before ${from / (20 * 60)} min (${early.length} light units), then does`;
}

/**
 * Polish loop 34 (SIM_VERSION 42): a collapsed AI whose only spares are its superweapon site and a
 * second refinery (power too tight to drop a plant, radar / turrets / barracks already sold) sold
 * nothing and froze for good. It must sell (the site first) and buy a harvester.
 */
function checkCollapseSellsSuperweapon(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  for (const id of ['power_plant', 'power_plant', 'power_plant', 'war_factory', 'refinery', 'refinery', 'superweapon_site']) placeNear(sim, priv, b, id, yard);
  sim.step([]);
  const harvesterId = b.techTree.structures.refinery?.freeUnit ?? fail('setup: no harvester');
  for (const e of sim.state.entities) if (e.ownerId === 'b' && (e.typeId === harvesterId || (e.kind === 'unit' && e.typeId !== 'mcv'))) e.hp = 0;
  sim.step([]);
  const margin = b.powerProduced - b.powerConsumed;
  const plant = b.techTree.structures.power_plant.power;
  if (margin < 0 || margin - plant >= 0) fail(`setup: power should be tight (margin ${margin}, plant ${plant})`);
  const cost = b.techTree.units[harvesterId].cost;
  b.credits = cost - 568;
  const typeOf = new Map(sim.state.entities.filter((e) => e.ownerId === 'b').map((e) => [e.id, e.typeId]));
  const cmds = drive(sim, new AIController(sim, 'b', 'normal'), 1200);
  const sells = cmds.filter((c) => c.type === 'SELL').map((c) => (c.type === 'SELL' ? typeOf.get(c.structureId) : ''));
  if (!sells.length) fail('a collapsed AI with a superweapon site and two refineries never sold anything');
  if (sells[0] !== 'superweapon_site') fail(`the collapsed AI sold its ${sells[0]} before the superweapon site`);
  if (sells.includes('construction_yard') || sells.includes('war_factory')) fail(`the collapsed AI sold ${sells.join(', ')}`);
  const sellAt = cmds.findIndex((c) => c.type === 'SELL');
  const buyAt = cmds.findIndex((c) => c.type === 'BUILD_UNIT' && c.unitTypeId === harvesterId);
  if (buyAt < sellAt) fail('the collapsed AI sold its superweapon site but never queued a harvester');
  if (!sim.state.entities.some((e) => e.ownerId === 'b' && e.hp > 0 && e.typeId === 'refinery')) fail('the collapsed AI sold every refinery');
}

/**
 * Polish loop 34 (SIM_VERSION 42): an AI with no construction yard and too few credits for an MCV
 * never sold anything (the selling code only ran with a yard), so the remnant sat idle until razed.
 * With its war factory and tech centre standing, it must sell its superweapon site and queue an MCV.
 */
function checkNoYardSellsForMcv(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  for (const id of ['power_plant', 'power_plant', 'power_plant', 'war_factory', 'tech_center', 'superweapon_site']) placeNear(sim, priv, b, id, yard);
  yard.hp = 0;
  for (const e of sim.state.entities) if (e.ownerId === 'b' && e.kind === 'unit') e.hp = 0;
  sim.step([]);
  const mcvCost = b.techTree.units.mcv.cost;
  b.credits = mcvCost - 1873;
  const typeOf = new Map(sim.state.entities.filter((e) => e.ownerId === 'b').map((e) => [e.id, e.typeId]));
  const cmds = drive(sim, new AIController(sim, 'b', 'normal'), 1200);
  const sellAt = cmds.findIndex((c) => c.type === 'SELL');
  const mcvAt = cmds.findIndex((c) => c.type === 'BUILD_UNIT' && c.unitTypeId === 'mcv');
  if (sellAt < 0) fail('an AI with no yard and too few credits for an MCV never sold anything');
  if (mcvAt < sellAt) fail('the yardless AI sold but never queued an MCV');
  // Sales up to the MCV order (later ones belong to the rebuilt base's own economy).
  const sells = cmds.slice(0, mcvAt).filter((c) => c.type === 'SELL').map((c) => (c.type === 'SELL' ? typeOf.get(c.structureId) : ''));
  if (sells.join() !== 'superweapon_site') fail(`the yardless AI sold ${sells.join(', ')} for its MCV (expected the superweapon site alone)`);
}

/** Easy army cap and the human ally's surplus spending (playtest 4 batch 2). */
function checkEasyCapsAndAllySurplus(): string {
  const run = (humans: ReadonlySet<string> | undefined): number => {
    const cfg: MatchConfig = {
      matchId: 'AIEASY',
      matchSeed: 5,
      tickRateHz: 20,
      inputDelayTicks: 3,
      mapId: 'random',
      diplomacy: 'locked',
      players: [
        { id: 'a', name: 'A', slot: 0, countryId: 'usa', blocId: 'atlantic_pacific' },
        { id: 'b', name: 'B', slot: 1, countryId: 'united_kingdom', blocId: 'atlantic_pacific' },
        { id: 'c', name: 'C', slot: 2, countryId: 'russia', blocId: 'eurasian' },
      ],
    };
    const sim = new Simulation(cfg);
    const priv = sim as unknown as SimPrivate;
    if (!sim.isAllied('a', 'b') || !sim.isHostile('b', 'c')) fail('easy caps: setup alliances');
    const b = sim.getPlayer('b');
    const yard = yardOf(sim, 'b');
    for (const id of AI_DIFFICULTIES.easy.buildOrder) placeNear(sim, priv, b, id, yard);
    const ai = new AIController(sim, 'b', 'easy', humans);
    const attackers = (ai as unknown as { attackers: Set<number> }).attackers;
    const cap = AI_DIFFICULTIES.easy.maxArmy;
    for (let k = 0; k < cap; k++) {
      const u = priv.spawnUnitNear(b, b.techTree.units.light_tank, yard);
      if (k < cap - 2) attackers.add(u.id); // the rest stay home, below Easy's first wave of 3
    }
    b.credits = 20000;
    const cmds = drive(sim, ai, 200);
    return cmds.filter((c) => c.type === 'BUILD_UNIT' && b.techTree.units[c.unitTypeId]?.weapon).length;
  };
  if (!(AI_DIFFICULTIES.easy.maxArmy > 0)) fail('Easy has no maxArmy');
  const capped = run(undefined);
  if (capped) fail(`an Easy AI with ${AI_DIFFICULTIES.easy.maxArmy} combat units still queued ${capped} more`);
  const hostileHuman = run(new Set(['c']));
  if (hostileHuman) fail(`an Easy AI next to a hostile human spent its surplus on ${hostileHuman} units`);
  // Playtest 7 (SIM_VERSION 44): allied with one human and at war with another (open diplomacy), a
  // capped Easy AI keeps its caps, so the hostile newcomer does not face a 37-unit Recruit army.
  const allyAndFoe = run(new Set(['a', 'c']));
  if (allyAndFoe) fail(`an Easy AI allied with one human and hostile to another spent its surplus on ${allyAndFoe} units`);
  const ally = run(new Set(['a']));
  if (!ally) fail("a human's Easy ally with 20000 credits and its build order done bought no units");
  return `Easy capped at ${AI_DIFFICULTIES.easy.maxArmy}, human's ally spent surplus on ${ally} units`;
}

/**
 * Polish loop 27 (SIM_VERSION 36): a hard AI saving for its superweapon site does not REPAIR below
 * the reserve, and after two minutes of saving it releases half the price for combat units.
 */
function checkRepairKeepsReserve(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const hardOrder = AI_DIFFICULTIES.hard.buildOrder;
  let factory: Entity | null = null;
  for (const id of baseBeforeSite(hardOrder)) {
    const e = placeNear(sim, priv, b, id, yard);
    if (id === 'war_factory') factory = e;
  }
  if (!factory) fail('setup: no war factory');
  const harvester = b.techTree.units[b.techTree.structures.refinery?.freeUnit ?? ''] ?? fail('setup: no harvester');
  for (let k = 0; k < 6; k++) priv.spawnUnitNear(b, harvester, yard);
  const site = b.techTree.structures.superweapon_site ?? fail('setup: no superweapon_site');
  const ai = new AIController(sim, 'b', 'hard');
  let repairs = 0;
  let combatAt = -1;
  const start = sim.tick;
  for (let t = 0; t < 3000 && combatAt < 0; t++) {
    b.credits = site.cost - 1; // saving, never enough for the site
    factory.hp = Math.min(factory.hp, factory.maxHp >> 1); // under steady fire
    factory.repairing = false;
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    for (const c of cmds) {
      if (c.type === 'REPAIR' && sim.tick - start < 2000) repairs++; // the relaxed (half) reserve may allow it later
      if (c.type === 'BUILD_UNIT' && b.techTree.units[c.unitTypeId]?.weapon && combatAt < 0) combatAt = sim.tick - start;
    }
    sim.step(cmds.sort(compareCommands));
  }
  if (repairs) fail(`with ${site.cost - 1} credits saved for the superweapon site the hard AI issued ${repairs} REPAIR orders`);
  if (combatAt < 0) fail('a hard AI saving for its superweapon site for 3000 ticks never queued a combat unit');
  if (combatAt < 2000) fail(`the hard AI released its superweapon savings after only ${combatAt} ticks`);
}

/**
 * Polish loop 27 (SIM_VERSION 36): artillery shelling the AI's base from beyond AI_BASE_RADIUS_TILES
 * (it hit the outer war factory from 18 tiles while the army sat idle) draws the home army.
 */
function checkAnswersShelling(): void {
  const { sim, priv } = make('russia');
  const a = sim.getPlayer('a');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  for (let k = 0; k < 4; k++) priv.spawnUnitNear(b, b.techTree.units.light_tank ?? fail('setup: no light tank'), yard);
  const arty = priv.spawnUnitNear(a, a.techTree.units.artillery ?? fail('setup: no artillery'), yard);
  const cx = yard.x + ((yard.tileW * S) >> 1);
  const cy = yard.y + ((yard.tileH * S) >> 1);
  const st = sim.state;
  // A spot 18 tiles from the yard centre, inside the map.
  const dir = cx / S > st.width / 2 ? -1 : 1;
  arty.x = cx + dir * 18 * S;
  arty.y = cy;
  arty.prevX = arty.x;
  arty.prevY = arty.y;
  if ((arty.x - cx) ** 2 + (arty.y - cy) ** 2 <= (AI_BASE_RADIUS_TILES * S) ** 2) fail('setup: artillery inside the base radius');
  const ai = new AIController(sim, 'b', 'hard');
  // Defenders attack-move to the intruder's tile (SIM_VERSION 39), or ATTACK it.
  const artyTile = () => ({ x: Math.floor(arty.x / S), y: Math.floor(arty.y / S) });
  const sees = (cmds: GameCommand[]) =>
    cmds.some(
      (c) =>
        (c.type === 'ATTACK' && c.targetId === arty.id) ||
        (c.type === 'MOVE' && c.attackMove === true && c.target.x === artyTile().x && c.target.y === artyTile().y),
    );
  // Not shelling: not an intruder.
  arty.order = 'idle';
  arty.lastFireTargetId = null;
  const quiet: GameCommand[] = [];
  for (let t = 0; t < 40; t++) {
    arty.x = cx + dir * 18 * S;
    arty.y = cy;
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    quiet.push(...cmds);
    sim.step(cmds.sort(compareCommands));
  }
  if (sees(quiet)) fail('the AI attacked an idle unit outside its base radius');
  const loud: GameCommand[] = [];
  for (let t = 0; t < 40; t++) {
    arty.x = cx + dir * 18 * S;
    arty.y = cy;
    arty.lastFireTick = sim.tick;
    arty.lastFireTargetId = yard.id;
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    loud.push(...cmds);
    sim.step(cmds.sort(compareCommands));
  }
  if (!sees(loud)) fail('artillery shelling the yard from 18 tiles out drew no defenders');
}

/** Polish loop 27 (SIM_VERSION 36): a wave wiped to the last unit shrinks the next one. */
function checkWaveShrinks(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const ai = new AIController(sim, 'b', 'normal');
  const priv2 = ai as unknown as { attackers: Set<number>; waveSize: number };
  const p = AI_DIFFICULTIES.normal;
  priv2.waveSize = p.firstWave + 4 * p.waveGrowth;
  const doomed: Entity[] = [];
  for (let k = 0; k < 3; k++) {
    const u = priv.spawnUnitNear(b, b.techTree.units.light_tank ?? fail('setup: no light tank'), yard);
    priv2.attackers.add(u.id);
    doomed.push(u);
  }
  drive(sim, ai, 40);
  if (priv2.waveSize !== p.firstWave + 4 * p.waveGrowth) fail('the wave size changed while the wave lived');
  for (const u of doomed) u.hp = 0;
  drive(sim, ai, 40);
  if (priv2.waveSize !== p.firstWave + 2 * p.waveGrowth) fail(`a wiped wave left the next at ${priv2.waveSize} (want ${p.firstWave + 2 * p.waveGrowth})`);
  priv2.waveSize = p.firstWave + 1;
  const u = priv.spawnUnitNear(b, b.techTree.units.light_tank!, yard);
  priv2.attackers.add(u.id);
  drive(sim, ai, 40);
  u.hp = 0;
  drive(sim, ai, 40);
  if (priv2.waveSize !== p.firstWave) fail(`a wiped wave shrank the next below firstWave (${priv2.waveSize})`);
}

/**
 * Polish loop 44 (SIM_VERSION 54):
 * - a wiped wave does not shrink the next while the home army can still field it (a Normal AI
 *   ping-ponged 7 -> 9 -> 7 all match with 70+ units idle at home);
 * - after the first wave, a large home army goes out (up to maxWave, keeping a home guard);
 * - the retarget step does not re-order a wave launched in the same think (wave #2 lost its
 *   rotated nation and building target to a per-unit nearest-enemy order).
 */
function checkWaveScaling(): string {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const ai = new AIController(sim, 'b', 'normal');
  const priv2 = ai as unknown as { attackers: Set<number>; waveSize: number; wavesSent: number; thinks: number };
  const p = AI_DIFFICULTIES.normal;
  const size = p.firstWave + 2 * p.waveGrowth;
  priv2.waveSize = size;
  const tank = b.techTree.units.light_tank ?? fail('setup: no light tank');
  for (let k = 0; k < 30; k++) priv.spawnUnitNear(b, tank, yard);
  const doomed: Entity[] = [];
  for (let k = 0; k < 3; k++) {
    const u = priv.spawnUnitNear(b, tank, yard);
    priv2.attackers.add(u.id);
    doomed.push(u);
  }
  drive(sim, ai, 40);
  for (const u of doomed) u.hp = 0;
  drive(sim, ai, 40);
  if (priv2.waveSize !== size) fail(`a wiped wave shrank the next to ${priv2.waveSize} with 30 units at home (want ${size})`);

  priv2.wavesSent = 1;
  priv.st.tick = 6000; // past the first-attack tick
  let wave: number[] | null = null;
  for (let t = 0; t < 400 && wave === null; t++) {
    priv2.thinks = 2; // every think is a retarget think (thinks % AI_RETARGET_INTERVAL_THINKS === 0)
    const before = priv2.wavesSent;
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    if (priv2.wavesSent > before) {
      const at = cmds.findIndex((c) => c.type === 'MOVE' && c.attackMove === true && c.unitIds.length > 0);
      if (at < 0) fail('a wave launched with no attack-move');
      const w = cmds[at] as Extract<GameCommand, { type: 'MOVE' }>;
      wave = w.unitIds;
      const ids = new Set(wave);
      for (const c of cmds.slice(at + 1)) {
        if ('unitIds' in c && c.unitIds.some((id) => ids.has(id))) fail(`the retarget step re-ordered a wave in the same think (${c.type})`);
      }
    }
    sim.step(cmds.sort(compareCommands));
  }
  if (wave === null) fail('the Normal AI sent no second wave with 30 units at home');
  if (wave.length <= size || wave.length > p.maxWave) fail(`a second wave from 30 home units had ${wave.length} (want ${size + 1}..${p.maxWave})`);
  return `wave sizes hold with a full home army, second wave ${wave.length} of 30`;
}

/**
 * Polish loop 28 (SIM_VERSION 37): a shelled hard AI with its build order done calls off running
 * repairs below the reserve and still buys combat units from its income. Before, every repairing
 * structure kept taking credits in small steps under steady fire, so no unit price was ever met.
 */
function checkShelledAIBuildsArmy(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const placed: Entity[] = [yard];
  for (const id of AI_DIFFICULTIES.hard.buildOrder) placed.push(placeNear(sim, priv, b, id, yard));
  const harvester = b.techTree.units[b.techTree.structures.refinery?.freeUnit ?? ''] ?? fail('setup: no harvester');
  for (let k = 0; k < 6; k++) priv.spawnUnitNear(b, harvester, yard);
  for (const e of placed) {
    e.hp = e.maxHp >> 1;
    e.repairing = true; // every structure already has a crew, as after a long fight
  }
  b.credits = 0;
  const known = new Set(sim.state.entities.map((e) => e.id));
  const ai = new AIController(sim, 'b', 'hard');
  let army = 0; // credits' worth of combat units built
  let maxRepairing = 0;
  for (let t = 0; t < 3000; t++) {
    b.credits += 3; // steady income, and the only income: the harvesters deliver nothing
    for (const e of sim.state.entities) if (e.ownerId === 'b' && e.typeId === harvester.id) e.cargo = 0;
    for (const e of placed) if (e.hp > 0) e.hp = Math.min(e.hp, e.maxHp >> 1); // steady fire
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    sim.step(cmds.sort(compareCommands));
    if (t > 200) maxRepairing = Math.max(maxRepairing, placed.filter((e) => e.repairing).length);
    for (const e of sim.state.entities) {
      if (known.has(e.id)) continue;
      known.add(e.id);
      const def = e.ownerId === 'b' && e.kind === 'unit' ? b.techTree.units[e.typeId] : undefined;
      if (def?.weapon) army += def.cost;
    }
  }
  if (army < 3000) fail(`a shelled hard AI with 9000 credits of income (no other) built only ${army} credits of combat units in 3000 ticks`);
  if (maxRepairing > 2) fail(`the AI kept ${maxRepairing} structures repairing at once (cap 2)`);
}

/**
 * Polish loop 28 (SIM_VERSION 37): an AI wave attack-moves to its target, so it fights the defenders
 * it meets. Before, an explicit ATTACK on one building never answered fire: 8 light tanks against a
 * yard guarded by 5 died to a man without killing one defender.
 */
function checkWaveFightsDefenders(): string {
  const { sim, priv } = make('russia');
  const a = sim.getPlayer('a');
  const b = sim.getPlayer('b');
  const yardA = yardOf(sim, 'a');
  const yardB = yardOf(sim, 'b');
  for (const e of sim.state.entities) if (e.kind === 'unit' && e.ownerId !== '' && e.hp > 0) e.hp = 0; // only the tanks below fight
  const tank = (p: PlayerState) => p.techTree.units.light_tank ?? fail('setup: no light tank');
  const wave: Entity[] = [];
  for (let k = 0; k < 8; k++) wave.push(priv.spawnUnitNear(b, tank(b), yardB));
  const guards: Entity[] = [];
  for (let k = 0; k < 5; k++) guards.push(priv.spawnUnitNear(a, tank(a), yardA));
  b.credits = 0;
  priv.st.tick = 6000; // past every first-attack tick
  const ai = new AIController(sim, 'b', 'hard');
  (ai as unknown as { waveSize: number }).waveSize = 8;
  let launched = false;
  for (let t = 0; t < 4000 && guards.some((g) => g.hp > 0) && wave.some((w) => w.hp > 0); t++) {
    b.credits = 0; // no reinforcements
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    if (cmds.some((c) => isOffensive(c) && 'unitIds' in c && c.unitIds.length === 8)) launched = true;
    sim.step(cmds.sort(compareCommands));
  }
  if (!launched) fail('the AI sent no 8-tank wave');
  const guardsDead = guards.filter((g) => g.hp <= 0).length;
  const waveAlive = wave.filter((w) => w.hp > 0).length;
  if (guardsDead < 4) fail(`an 8-tank wave against 5 guards killed only ${guardsDead} (${waveAlive} of the wave alive)`);
  return `wave 8 vs 5 guards: ${guardsDead} guards killed, ${waveAlive} tanks left`;
}

/**
 * Polish loop 48 (SIM_VERSION 59): three wave riflemen fired at a refinery whose repair outhealed
 * them for 268 s (seed 3, random map): they kept firing, so the stuck check never fired. A wave unit
 * firing at a repaired target that loses no hp moves on.
 */
function checkWaveLeavesOuthealedTarget(): string {
  const { sim, priv } = make('russia');
  const a = sim.getPlayer('a');
  const b = sim.getPlayer('b');
  const yardA = yardOf(sim, 'a');
  for (const e of sim.state.entities) if (e.kind === 'unit' && e.ownerId !== '' && e.hp > 0) e.hp = 0;
  const ref = placeNear(sim, priv, a, 'refinery', yardA);
  sim.step([]);
  const cap = ref.maxHp >> 1;
  ref.hp = cap;
  const rifle = b.techTree.units.rifleman ?? fail('setup: no rifleman');
  const wave = [0, 1, 2].map(() => priv.spawnUnitNear(b, rifle, ref));
  const ai = new AIController(sim, 'b', 'hard');
  const attackers = (ai as unknown as { attackers: Set<number> }).attackers;
  for (const u of wave) attackers.add(u.id);
  const ids = wave.map((u) => u.id);
  sim.step([{ type: 'ATTACK', unitIds: ids, targetId: spotted(sim, 'b', ref.id), seq: 0, playerId: 'b', tick: sim.tick + 1 } as GameCommand]);
  let movedAt = -1;
  for (let t = 0; t < 1200 && movedAt < 0; t++) {
    b.credits = 0;
    a.credits = 100000;
    ref.repairing = true; // the owner keeps its crew on; the clamp below stands for a repair that outheals the wave
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    for (const c of cmds) {
      if (!isOffensive(c) || !('unitIds' in c) || !c.unitIds.some((id) => ids.includes(id))) continue;
      if (offensiveTarget(sim, c)?.id !== ref.id) movedAt = t;
    }
    sim.step(cmds.sort(compareCommands));
    ref.hp = Math.min(ref.hp, cap);
    if (ref.hp <= 0) fail('setup: the refinery fell');
  }
  if (!wave.some((u) => u.lastFireTargetId === ref.id)) fail('setup: the riflemen never fired at the refinery');
  if (movedAt < 0) fail('three riflemen firing for 60 s at a refinery that heals as fast as it is hit were never retargeted');
  return `wave leaves an outhealed target after ${movedAt} ticks`;
}

/**
 * Polish loop 48 (SIM_VERSION 59): below the reserve a vital refinery's crew was called off as soon
 * as one heal step lifted it to 40% and restarted after the next hit (237 REPAIR orders in 200 s).
 */
function checkVitalRepairHysteresis(): string {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const hardOrder = AI_DIFFICULTIES.hard.buildOrder;
  let refinery: Entity | null = null;
  for (const id of baseBeforeSite(hardOrder)) {
    const e = placeNear(sim, priv, b, id, yard);
    if (id === 'refinery' && !refinery) refinery = e;
  }
  if (!refinery) fail('setup: no refinery');
  const harvester = b.techTree.units[b.techTree.structures.refinery?.freeUnit ?? ''] ?? fail('setup: no harvester');
  for (let k = 0; k < 6; k++) priv.spawnUnitNear(b, harvester, yard);
  const site = b.techTree.structures.superweapon_site ?? fail('setup: no superweapon_site');
  const ai = new AIController(sim, 'b', 'hard');
  refinery.hp = Math.floor((refinery.maxHp * 385) / 1000); // just below the 40% vital line
  const step = Math.max(1, Math.floor(refinery.maxHp / 100));
  let orders = 0;
  for (let t = 0; t < 800; t++) {
    b.credits = site.cost - 1; // saving for the site: below the reserve
    if (sim.tick % 20 === 7) refinery.hp -= 3 * step; // shelled a little slower than a crew heals (a step per 5 ticks)
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    for (const c of cmds) if (c.type === 'REPAIR' && c.structureIds.includes(refinery.id)) orders++;
    sim.step(cmds.sort(compareCommands));
  }
  if (orders === 0) fail('a shelled refinery at 40% hp below the reserve was never repaired');
  if (orders > 2) fail(`a shelled refinery near 40% hp below the reserve got ${orders} REPAIR orders in 800 ticks`);
  return `vital refinery crew stays on (${orders} REPAIR order(s), hp ${refinery.hp}/${refinery.maxHp})`;
}

/**
 * Playtest 6 (SIM_VERSION 38): idle home units stacked on one tile spread to free tiles nearby, and
 * the staging / rally point never sits on a structure (a partner's 41 units stood on one tile beside
 * its War Factory, whose footprint held the staging point).
 */
function checkSpreadsStack(): string {
  const { sim, priv } = make();
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const tanks: Entity[] = [];
  for (let k = 0; k < 10; k++) tanks.push(priv.spawnUnitNear(b, b.techTree.units.light_tank, yard));
  const t0 = tanks[0];
  for (const t of tanks) {
    t.x = t0.x;
    t.y = t0.y;
    t.prevX = t.x;
    t.prevY = t.y;
  }
  const ai = new AIController(sim, 'b', 'normal');
  const staging = (ai as unknown as { stagingPoint(me: PlayerState, anchor: TilePos): TilePos }).stagingPoint(b, {
    x: Math.floor(yard.x / S) + 1,
    y: Math.floor(yard.y / S) + 1,
  });
  if (sim.state.structureGrid[staging.y * sim.state.width + staging.x] !== 0) fail(`the staging point ${staging.x},${staging.y} is on a structure`);
  drive(sim, ai, 300);
  const tiles = new Set(tanks.filter((t) => t.hp > 0).map((t) => `${Math.floor(t.x / S)},${Math.floor(t.y / S)}`));
  if (tiles.size < 8) fail(`10 idle tanks stacked on one tile still share ${10 - tiles.size + 1}+ tiles (${[...tiles].join(' ')})`);
  return `10 stacked tanks spread to ${tiles.size} tiles`;
}

/**
 * Polish loop 49 (SIM_VERSION 60): an AI whose yard and MCV are gone still defends its base. Three
 * raiders ATTACK the war factory (the MCV producer) while 8 home tanks sit 13 tiles away; the AI must
 * send the tanks at them (it issued no order and lost the factory).
 */
function checkNoYardDefends(): string {
  const { sim, priv } = make();
  const a = sim.getPlayer('a');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const ayard = yardOf(sim, 'a');
  placeNear(sim, priv, b, 'power_plant', yard);
  placeNear(sim, priv, b, 'refinery', yard);
  placeNear(sim, priv, b, 'barracks', yard);
  const wf = placeNear(sim, priv, b, 'war_factory', yard);
  priv.st.tick = 20 * 60 * 2;
  b.credits = 0;
  const home: Entity[] = [];
  const park = { x: yard.x + (yard.x < ayard.x ? 1 : -1) * 13 * S, y: yard.y, tileW: 1, tileH: 1 } as Entity;
  for (let k = 0; k < 8; k++) home.push(priv.spawnUnitNear(b, b.techTree.units.light_tank, park));
  const raiders: Entity[] = [];
  for (let k = 0; k < 3; k++) raiders.push(priv.spawnUnitNear(a, a.techTree.units.light_tank, wf));
  yard.hp = 0;
  for (const e of sim.state.entities) if (e.ownerId === 'b' && e.typeId === 'mcv') e.hp = 0;
  sim.step([{ type: 'ATTACK', playerId: 'a', seq: 0, tick: sim.tick + 1, unitIds: raiders.map((r) => r.id), targetId: spotted(sim, 'a', wf.id) } as GameCommand]);
  const homeIds = new Set(home.map((u) => u.id));
  const cmds = drive(sim, new AIController(sim, 'b', 'hard'), 600);
  const sent = cmds.some((c) => (c.type === 'MOVE' || c.type === 'ATTACK') && c.unitIds.some((id) => homeIds.has(id)));
  if (!sent) fail('an AI without a yard sent no home unit at raiders attacking its war factory');
  const left = raiders.filter((r) => r.hp > 0).length;
  if (wf.hp <= 0) fail(`an AI without a yard lost its war factory to 3 raiders (${left} raiders alive)`);
  if (left > 0) fail(`an AI without a yard left ${left}/3 raiders alive at its war factory`);
  return 'yardless AI defends its war factory';
}

/**
 * Polish loop 49 (SIM_VERSION 60): Emergency Repair lands where it covers the most hurt own entities.
 * The yard at 50% and 5 tanks at a third of their hp 14 tiles away: it went to the yard (lowest id).
 */
function checkRepairPowerCoversMost(): string {
  const { sim, priv } = make('iran');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  const i = b.techTree.supportPowers.findIndex((p) => p.kind === 'repair');
  if (i < 0) fail('setup: iran has no repair power');
  const power = b.techTree.supportPowers[i];
  b.powerCooldowns[i] = 0;
  yard.hp = Math.floor(yard.maxHp / 2);
  const squad: Entity[] = [];
  const spot = { x: yard.x - 14 * S, y: yard.y, tileW: 1, tileH: 1 } as Entity;
  for (let k = 0; k < 5; k++) {
    const u = priv.spawnUnitNear(b, b.techTree.units.light_tank, spot);
    u.hp = Math.floor(u.maxHp / 3);
    squad.push(u);
  }
  sim.step([]);
  const before = squad.reduce((n, u) => n + u.hp, 0);
  const cmds = drive(sim, new AIController(sim, 'b', 'hard'), 40);
  const use = cmds.find((c) => c.type === 'USE_POWER' && c.powerId === power.id);
  if (!use || use.type !== 'USE_POWER') fail('the AI did not fire Emergency Repair over 5 hurt tanks');
  const healed = squad.filter((u) => u.hp > Math.floor(u.maxHp / 3)).length;
  if (healed < 5) fail(`Emergency Repair at ${use.target.x},${use.target.y} healed ${healed}/5 hurt tanks (squad hp ${before} -> ${squad.reduce((n, u) => n + u.hp, 0)})`);
  return 'Emergency Repair covers the hurt squad, not a lone yard';
}

/** The difficulty ladder as its own parts: each plays whole matches, so they run in parallel in check:all. */
export function checkAILadderRegular(): void {
  console.log(`aiLadderRegular: ${checkMediumBelowNormal()}`);
}

export function checkAILadderRuthless(): void {
  console.log(`aiLadderRuthless: ${checkNormalBelowHard()}`);
}

export function checkAIRules(): void {
  const t = Date.now();
  checkUnengageableIntruder();
  checkNoYard();
  checkNoSelfStrike();
  checkPowersNeedScouting();
  checkSpawnPowerOffRock();
  checkSavesForSuperweapon();
  checkReserveAcrossProducers();
  checkRepairKeepsReserve();
  checkAnswersShelling();
  checkWaveShrinks();
  const scaling = checkWaveScaling();
  checkShelledAIBuildsArmy();
  const waveFight = checkWaveFightsDefenders();
  checkIgnoresDefeatedHusks();
  const waves = checkNormalWaveSize();
  checkHuskNotAutoTargeted();
  checkAutoTargetDroppedOnDefeat();
  checkRallyFollowsStaging();
  checkVitalRepairBelowReserve();
  const medium = checkMediumSpendsBank();
  checkDifficultyHintsMatchProfiles();
  checkSeasonedHoldsSuperweapon();
  const unpaid = checkCollapsedCancelsUnpaid();
  checkUnarmedAlertsGuards();
  checkStop();
  checkNoFogFire();
  checkArmedVictimAlerts();
  checkCollapseSells();
  checkCollapseUnpaidHarvester();
  const harvesterFirst = checkCollapseNoCombatBeforeHarvester();
  checkCollapseLostProducer();
  checkCollapseSellsSuperweapon();
  checkNoYardSellsForMcv();
  const easyRange = checkEasyRange();
  const easyLight = checkEasyLightProbe();
  const easy = checkEasyCapsAndAllySurplus();
  const spread = checkSpreadsStack();
  const outhealed = checkWaveLeavesOuthealedTarget();
  const hysteresis = checkVitalRepairHysteresis();
  const noYardDefends = checkNoYardDefends();
  const repairPower = checkRepairPowerCoversMost();
  console.log(`aiRules: ${noYardDefends}, ${repairPower}, ${harvesterFirst}, ${outhealed}, ${hysteresis}, ${easy}, ${easyRange}, ${easyLight}, collapsed AI sells its superweapon site / a spare refinery for a harvester, yardless AI sells for an MCV, ${medium}, ${unpaid}, idle units drop a target whose nation surrendered, rally follows the staging point, yard repaired below the reserve, ${waveFight}, ${spread}, shelled AI calls off repairs below the reserve and builds an army, Normal first wave ${waves} units, idle units skip husks, unarmed victim alerts guards, STOP holds (no chase until the next order), no fire into fog (a shot from the fog reveals the shooter), armed victim alerts AA, collapsed AI sells for a harvester (even with an unpaid one queued; one harvester per credits; rebuilds a lost war factory or refinery), unengageable intruder does not freeze waves, no-yard AI produces + rebuilds an MCV, no self-strike, spawn power off rock, saves for the superweapon site (also across several factories; no REPAIR below the reserve, half released after 2 min), answers shelling from beyond the base radius, a wiped wave shrinks the next, ${scaling}, ignores a surrendered nation's structures (${Date.now() - t} ms)`);
}
