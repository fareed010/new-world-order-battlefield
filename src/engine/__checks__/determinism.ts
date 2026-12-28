/**
 * Headless determinism check: `npm run test:determinism`.
 *
 * Builds identical Simulations from the same MatchConfig, drives them with the same
 * scripted command bundles (a simple build/attack bot whose decisions are taken from
 * sim A and fed to every sim), and asserts:
 * - checksums identical every tick (A vs B, B receives JSON round-tripped commands),
 * - a sim with a different seed diverges,
 * - harvesters delivered ore (credits increased), units were produced,
 * - an MCV deploy (BUILD_STRUCTURE construction_yard) works,
 * - malformed commands are ignored without throwing,
 * - the hostility predicates reduce to id equality without alliances (hostility.ts, backlog M1.2),
 * - starting alliances, the cap and the 'diplomacy' hash part (alliances.ts, backlog M1.3),
 * - alliance effects: targeting, damage, fog, territory, checkpoints, victory, placement (allianceEffects.ts, backlog M1.4),
 * - diplomacy commands and updateDiplomacy, in order and shuffled (diplomacy.ts, backlog M1.6),
 * - seats: implicit/partial/invalid configs, SEAT_LEFT only from the relay (seats.ts, backlog M1.7),
 * - roles and duties: effectiveRoles exhaustive, tables, fine rules, role-filter equivalence (roles.ts, backlog M1.8),
 * - seat commands: sim == reduceRoles on random sequences, vacant-claim threshold, abandonment (seatCommands.ts, backlog M1.9),
 * - production and economy guardrails: queue cancel/cap/priority, miningRally, SELL limits (guardrails.ts, backlog M1.10),
 * - the 'derived' hash part: one-tile vis/territory flips, shuffled-run determinism (derived.ts, backlog M1.5),
 * - partners: grant value class, null-partner tree byte-identical, merge per partner, eligibility (partners.ts, backlog M2.9),
 * - Iran: spec, pending GDP, no replaces collisions, DoT budget 2400, dust field damage with no repairs under it, 5-nation determinism (iran.ts, backlog M4.2),
 * - tech rules: checkpoints not engineer-capturable, tech buildings not anchors, unreachable chase throttled (techRules.ts),
 * - a throwing onStepped (HUD) hook never skips a lockstep submission (localAI.ts checkHookThrow, polish loop 43),
 * - an ATTACK skips units that cannot reach the target, and rallied units stop on separate tiles (rallyAttack.ts, polish loop 52),
 * - the refinery placement aid suggests a valid, ore-ward spot without touching the sim (placementHint.ts, polish loop 43),
 * - client identity: localSeatId/localNationId split, seat-stamped skirmish commands (identity.ts, backlog M3.1),
 * - movement: footprint push-out, attack-move, Easy AI first-attack timing (movement.ts, polish loop 5),
 * - base defences: no friendly fire, a turret kills an approaching squad, no tower creep, AI builds 1-2 (defences.ts, backlog F1),
 * - placement never seals a pocket of ground (pockets.ts, playtest 7),
 * - AI alliance awareness: AI-vs-AI blocs never damage allies, 'open' bloc mates ally by think 3, proposal answers, ally assist, power targeting, role mask (aiAlliance.ts, backlog M4.4),
 * - skirmish modes: ffa legacy config, random/partner sides, blocs greyed on 4-spawn maps, balanced levelling, preview == sim, a balanced-blocs SkirmishHost scenario (skirmishModes.ts, backlog M4.5),
 * - AI: unengageable intruders, no-yard production, no self-strike (aiRules.ts, polish loop 13), spawn power off rock, saving for the superweapon site (polish loop 15),
 * - World Crisis, what the chairs decide: the limit on units (theatreChairs.ts, review round 1),
 * - World Crisis, rules that keep a war open: who holds the strait, upkeep, debts, friends, reserves (theatreFair.ts, review round 2),
 * - theatre maps: catalog == data, reachability, fairness, naval access, 5-nation starts on distinct spawns on RUS/CHN/IRN (maps.ts, backlog M5.4),
 * - river banks: no formation slot across a river, harvesters keep to the refinery nearer on foot (riverBanks.ts, polish loop 25),
 *   MOVE onto / LOAD / UNLOAD at a narrow river keep to the group's bank (riverBanks.ts, polish loop 26),
 * - home repair waits while the unit is under fire (homeRepair.ts, polish loop 66),
 * - sell-and-fire: a superweapon cannot fire in the tick its site is sold (sellFire.ts, polish loop 26),
 * - base defence: a chase is refreshed while the attacker keeps firing, a hinted Superweapon Site alerts
 *   the factory exits, rally-bound units attack-move, every superweapon destroys a yard (baseDefence.ts, polish loop 46; strikes capped per structure, polish loop 66),
 * - threat targeting: auto targets that cannot hit back yield to armed attackers, defences prefer armed units,
 *   no A* toward a walled-in refinery, AI defenders attack-move and are recalled (threatTargets.ts, polish loop 30),
 * - A* budget: a 200-unit MOVE and a 200-unit chase stay within PATH_SEARCHES_PER_TICK searches per tick (pathBudget.ts, polish loop 41); an attack-moving unit that switches to attack, or a chaser that drops a harmless auto target for its attacker, heads for its target at once (polish loops 42, 43),
 * - direct control: DRIVE / FIRE_AT / RELEASE_UNIT (directControl.ts, globe loop 7), USE_ABILITY and the
 *   silent brake (globe loop 26); how often a driven unit beats its equal (duels.ts, globe loop 26), cover, hulls and
 *   crushed soldiers (cover.ts, globe loop 27),
 * - attackers do not stand inside each other, a driver is taken round a house (standRoom.ts, loop 35),
 * - the Airlift: who may fly and where to, the driver first, the AI uses it, off by default (airlift.ts, globe loop 45),
 * - early raids: a waiting player meets one enemy about three minutes in, off by default (raids.ts, globe loop 46),
 * - the war at sea: fleets, landings and the ships of a match with navies, nothing without (navies.ts, globe loop 62),
 * - events on the map: each kind plays through, fair sites, the AI competes, off by default (mapEvents.ts, globe loop 28),
 * - the golden baseline (golden.ts / golden.json, backlog M1.0, regenerated once in M1.3 and once in M1.5, re-recorded in polish loops 5/7/10/13/15/16/17/18/20/21/23/25/27/28/30/32/34/36/41/42/43/44/46/48/49/52/53/56/62/66, playtest 9 and backlog F1) is reproduced exactly.
 *
 * `--record-golden` re-records golden.json instead (only when a backlog step regenerates it).
 */

import { compareCommands, type GameCommand, type MatchConfig, type PlayerId, type TilePos } from '@/shared/types';
import { Simulation } from '../Simulation';
import { MCV_UNIT_ID } from '../constants';
import { SUBTILES_PER_TILE } from '@/config/units';
import { COUNTRY_MAP_IDS, getMapCatalogEntry } from '@/config/maps';
import { Terrain } from '../types';
import { checkGolden, recordGolden } from './golden';
import { checkContentHash } from './contentHash';
import { checkTheatreChairs } from './theatreChairs';
import { checkTheatreFair } from './theatreFair';
import { checkTheatreSeats } from './theatreSeats';
import { checkTheatreStates } from './theatreStates';
import { checkTheatreWar } from './theatreWar';
import { checkHostility } from './hostility';
import { checkAlliances } from './alliances';
import { checkAllianceEffects } from './allianceEffects';
import { checkDerived } from './derived';
import { checkDiplomacy } from './diplomacy';
import { checkSeats } from './seats';
import { checkRoles } from './roles';
import { checkSeatCommands } from './seatCommands';
import { checkGuardrails } from './guardrails';
import { checkHookThrow, checkLocalAI } from './localAI';
import { checkPlacementHint } from './placementHint';
import { checkRallyAttack } from './rallyAttack';
import { checkPartners } from './partners';
import { checkPlayable } from './playable';
import { checkIran } from './iran';
import { checkTechRules } from './techRules';
import { checkIdentity } from './identity';
import { checkMovement } from './movement';
import { checkAILadderRegular, checkAILadderRuthless, checkAIRules } from './aiRules';
import { checkAIAlliance } from './aiAlliance';
import { checkTone } from './tone';
import { checkDefences } from './defences';
import { checkParadrop } from './paradrop';
import { checkPockets } from './pockets';
import { checkSkirmishModes } from './skirmishModes';
import { checkMaps } from './maps';
import { checkRemnants } from './remnants';
import { checkRiverBanks } from './riverBanks';
import { checkHomeRepair } from './homeRepair';
import { checkSellFire } from './sellFire';
import { checkBaseDefence } from './baseDefence';
import { checkThreatTargets } from './threatTargets';
import { checkAttackMoveTurnsAround, checkFarBankBudget, checkPathBudget, checkPathTiles } from './pathBudget';
import { checkGuardLeash } from './guardLeash';
import { checkCover } from './cover';
import { checkDirectControl } from './directControl';
import { checkDuels } from './duels';
import { checkStandRoom } from './standRoom';
import { checkAirlift } from './airlift';
import { checkRaids } from './raids';
import { checkNavies } from './navies';
import { checkSteadyWar } from './steadyWar';
import { checkBigFights } from './bigFights';
import { checkFinalRules } from './finalRules';
import { checkLastingOre } from './lastingOre';
import { checkLongGuns } from './longGuns';
import { checkSpacing } from './spacing';
import { checkMapEvents } from './mapEvents';
import { checkObjectives } from './objectives';
import { checkFarBank } from './farBank';
import { checkHarbour } from './harbour';
import { checkRepairPower } from './repairPower';
import { checkRefinerySale } from './refinerySale';
import { checkUnseenTarget } from './unseenTarget';

if (process.argv.includes('--record-golden')) {
  recordGolden();
  process.exit(0);
}

/**
 * `--parts` lists the independent parts; `--part=<name>` runs one of them, so scripts/checkAll.ts can
 * run the suite as parallel processes. Without a flag every part runs in order.
 */
const onlyPart = process.argv.find((a) => a.startsWith('--part='))?.slice('--part='.length) ?? null;
const wants = (part: string) => onlyPart === null || onlyPart === part;

const TICKS = 2000;

const config: MatchConfig = {
  matchId: 'TEST',
  matchSeed: 123456789,
  tickRateHz: 20,
  inputDelayTicks: 3,
  mapId: 'random',
  players: [
    { id: 'p-alpha', name: 'Alpha', slot: 0, countryId: 'usa' },
    { id: 'p-bravo', name: 'Bravo', slot: 1, countryId: 'germany' },
    { id: 'p-charlie', name: 'Charlie', slot: 2, countryId: 'australia' },
  ],
};

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// Bot
// ---------------------------------------------------------------------------

const seqs = new Map<PlayerId, number>();
function mk<T extends Omit<GameCommand, 'seq' | 'tick'>>(tick: number, c: T): GameCommand {
  const seq = seqs.get(c.playerId) ?? 0;
  seqs.set(c.playerId, seq + 1);
  return { ...c, tick, seq } as unknown as GameCommand;
}

function findSpot(sim: Simulation, pid: PlayerId, typeId: string, around: TilePos): TilePos | null {
  for (let d = 2; d <= 9; d++) {
    for (let y = around.y - d; y <= around.y + d; y++) {
      for (let x = around.x - d; x <= around.x + d; x++) {
        if (Math.max(Math.abs(x - around.x), Math.abs(y - around.y)) !== d) continue;
        if (sim.canPlaceStructure(pid, typeId, { x, y })) return { x, y };
      }
    }
  }
  return null;
}

const STRUCTURE_ORDER = ['power_plant', 'refinery', 'barracks', 'power_plant', 'war_factory'];
const built = new Map<PlayerId, number>();
let mcvMoved = false;
let mcvDeployIssued = false;

function botCommands(sim: Simulation, tick: number): GameCommand[] {
  const out: GameCommand[] = [];
  const st = sim.state;
  for (const p of st.players) {
    if (p.defeated) continue;
    const pid = p.id;
    // structures, one at a time
    const k = built.get(pid) ?? 0;
    const underConstruction = sim.getConstructionInfo(pid).length > 0;
    if (k < STRUCTURE_ORDER.length && !underConstruction && tick % 10 === 1) {
      const typeId = STRUCTURE_ORDER[k];
      const spot = findSpot(sim, pid, typeId, p.spawn);
      if (spot) {
        out.push(mk(tick, { type: 'BUILD_STRUCTURE', playerId: pid, structureTypeId: typeId, position: spot }));
        built.set(pid, k + 1);
      }
    }
    // units
    if (tick % 50 === 7) {
      for (const info of sim.getBuildableUnits(pid)) {
        if (!info.available || info.producerId === null) continue;
        if (info.def.weapon === null) continue;
        const q = sim.getProductionQueues(pid).find((x) => x.producerId === info.producerId);
        if (q && q.queue.length >= 3) continue;
        out.push(mk(tick, { type: 'BUILD_UNIT', playerId: pid, producerId: info.producerId, unitTypeId: info.def.id, count: 2 }));
        break;
      }
    }
    const combat = st.entities.filter(
      (e) => e.kind === 'unit' && e.ownerId === pid && e.typeId !== 'harvester' && e.typeId !== MCV_UNIT_ID,
    );
    if (tick === 900 || tick === 1500) {
      out.push(mk(tick, { type: 'MOVE', playerId: pid, unitIds: combat.map((e) => e.id), target: { x: 32, y: 32 } }));
    }
    if (tick === 1200 || tick === 1700) {
      const enemyYard = st.entities.find((e) => e.kind === 'structure' && e.ownerId !== pid);
      if (enemyYard) out.push(mk(tick, { type: 'ATTACK', playerId: pid, unitIds: combat.map((e) => e.id), targetId: enemyYard.id }));
    }
  }

  // MCV deploy for player 0: move it a bit, then deploy where it stands.
  const p0 = st.players[0];
  const mcv = st.entities.find((e) => e.ownerId === p0.id && e.typeId === MCV_UNIT_ID);
  if (!mcvMoved && tick === 20 && mcv) {
    out.push(mk(tick, { type: 'MOVE', playerId: p0.id, unitIds: [mcv.id], target: { x: p0.spawn.x + 7, y: p0.spawn.y + 1 } }));
    mcvMoved = true;
  }
  if (!mcvDeployIssued && tick > 300 && tick % 10 === 0 && mcv && mcv.order === 'idle') {
    const tx = Math.floor(mcv.x / SUBTILES_PER_TILE);
    const ty = Math.floor(mcv.y / SUBTILES_PER_TILE);
    for (const [ox, oy] of [[1, 1], [0, 0], [2, 2], [0, 1], [1, 0], [2, 1], [1, 2], [0, 2], [2, 0]]) {
      const pos = { x: tx - ox, y: ty - oy };
      if (sim.canPlaceStructure(p0.id, 'construction_yard', pos)) {
        out.push(mk(tick, { type: 'BUILD_STRUCTURE', playerId: p0.id, structureTypeId: 'construction_yard', position: pos }));
        mcvDeployIssued = true;
        break;
      }
    }
  }

  // Garbage every 97 ticks: must be ignored, never throw.
  if (tick % 97 === 0) {
    const p1 = st.players[1].id;
    const foreign = st.entities.find((e) => e.ownerId !== p1);
    const junk: unknown[] = [
      { type: 'MOVE', playerId: 'nobody', tick, seq: 0, unitIds: [1], target: { x: 1, y: 1 } },
      { type: 'NUKE', playerId: p1, tick, seq: 1 },
      { type: 'MOVE', playerId: p1, tick, seq: 2, unitIds: foreign ? [foreign.id] : [1], target: { x: 3, y: 3 } },
      { type: 'MOVE', playerId: p1, tick, seq: 3, unitIds: 'abc', target: { x: -5, y: 9999 } },
      { type: 'MOVE', playerId: p1, tick, seq: 4, unitIds: [1.5, null, 'x'], target: null },
      { type: 'BUILD_STRUCTURE', playerId: p1, tick, seq: 5, structureTypeId: 'death_star', position: { x: 1, y: 1 } },
      { type: 'BUILD_STRUCTURE', playerId: p1, tick, seq: 6, structureTypeId: 'power_plant', position: { x: 0.5, y: 1 } },
      { type: 'BUILD_STRUCTURE', playerId: p1, tick, seq: 7, structureTypeId: 'construction_yard', position: { x: 30, y: 30 } },
      { type: 'BUILD_STRUCTURE', playerId: p1, tick, seq: 7, structureTypeId: 'toString', position: { x: 30, y: 30 } },
      { type: 'BUILD_UNIT', playerId: p1, tick, seq: 8, producerId: 1, unitTypeId: 'rifleman', count: 99 },
      { type: 'BUILD_UNIT', playerId: p1, tick, seq: 9, producerId: 'x', unitTypeId: 42 },
      { type: 'ATTACK', playerId: p1, tick, seq: 10, unitIds: [], targetId: -1 },
      null,
      42,
    ];
    out.push(...(junk as GameCommand[]));
  }

  const valid = out.filter((c) => c && typeof c === 'object' && typeof c.playerId === 'string');
  const invalid = out.filter((c) => !(c && typeof c === 'object' && typeof c.playerId === 'string'));
  valid.sort(compareCommands);
  return [...valid, ...invalid];
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

function checkScripted(): void {
  const started = Date.now();
  const a = new Simulation(config);
  const b = new Simulation(config);
  const c = new Simulation({ ...config, matchSeed: config.matchSeed + 1 });

  assert(a.checksum() === b.checksum(), 'initial checksums differ');
  assert(a.tick === -1, 'tick should start at -1');

  let diverged = a.checksum() !== c.checksum();
  let creditIncreases = 0;
  const p0id = config.players[0].id;
  const unitsAtStart = a.state.entities.filter((e) => e.kind === 'unit').length;

  for (let t = 0; t < TICKS; t++) {
    const cmds = botCommands(a, t);
    const before = a.state.players.map((p) => p.credits);
    a.step(cmds);
    b.step(JSON.parse(JSON.stringify(cmds)) as GameCommand[]);
    c.step(cmds);
    assert(a.tick === t && b.tick === t, `tick mismatch at ${t}`);
    const ca = a.checksum();
    const cb = b.checksum();
    assert(ca === cb, `desync at tick ${t}: ${ca} vs ${cb}`);
    if (ca !== c.checksum()) diverged = true;
    a.state.players.forEach((p, i) => {
      if (p.credits > before[i]) creditIncreases++;
    });
  }

  const elapsed = Date.now() - started;
  const st = a.state;
  console.log(`simulated ${TICKS} ticks x3 sims in ${elapsed} ms`);
  for (const p of st.players) {
    const units = st.entities.filter((e) => e.ownerId === p.id && e.kind === 'unit');
    const structs = st.entities.filter((e) => e.ownerId === p.id && e.kind === 'structure');
    console.log(
      `${p.name} (${p.countryId}): credits=${p.credits} harvested=${p.creditsHarvested} produced=${p.unitsProduced} ` +
        `units=${units.length} structures=${structs.map((s) => s.typeId).join(',')} power=${p.powerProduced}/${p.powerConsumed} defeated=${p.defeated}`,
    );
  }
  console.log(`phase=${st.phase} winner=${st.winnerId} entities=${st.entities.length} checksum=${a.checksum()}`);

  assert(diverged, 'different seed did not diverge');
  const harvested = st.players.reduce((s, p) => s + p.creditsHarvested, 0);
  assert(harvested > 0, 'harvesters never delivered ore');
  assert(creditIncreases > 0, 'credits never increased');
  const produced = st.players.reduce((s, p) => s + p.unitsProduced, 0);
  assert(produced > 0, 'no unit was produced');
  assert(st.entities.filter((e) => e.kind === 'unit').length > 0 || unitsAtStart === 0, 'no units left');
  const yards = st.entities.filter((e) => e.ownerId === p0id && e.typeId === 'construction_yard').length;
  const fired = st.entities.some((e) => e.lastFireTick >= 0) || st.players.some((p) => p.defeated);
  assert(mcvDeployIssued && yards >= 2, `MCV deploy failed (issued=${mcvDeployIssued}, yards=${yards})`);
  for (let i = 1; i < st.entities.length; i++) assert(st.entities[i - 1].id < st.entities[i].id, 'entities not sorted');
  const vis = a.getVisibility(p0id);
  assert(vis.some((v) => v === 2) && vis.some((v) => v === 0), 'fog of war looks wrong');
  console.log(`combat observed: ${fired}`);
}

// Country maps: static terrain loads, spawns are on open ground, harvesters work, lockstep stays in sync.
function checkCountryMap(mapId: (typeof COUNTRY_MAP_IDS)[number]): void {
  const cfg: MatchConfig = { ...config, mapId };
  const m1 = new Simulation(cfg);
  const m2 = new Simulation(JSON.parse(JSON.stringify(cfg)) as MatchConfig);
  const ms = m1.state;
  const { width, height } = getMapCatalogEntry(mapId);
  assert(ms.width === width && ms.height === height, `${mapId}: expected ${width}x${height}, got ${ms.width}x${ms.height}`);
  const spawns = new Set<string>();
  for (const p of ms.players) {
    spawns.add(`${p.spawn.x},${p.spawn.y}`);
    assert(ms.tiles[p.spawn.y * ms.width + p.spawn.x] === Terrain.Grass, `${mapId}: ${p.name} spawn not on grass`);
  }
  assert(spawns.size === ms.players.length, `${mapId}: players share a spawn`);
  assert(ms.tiles.some((t) => t === Terrain.Ore), `${mapId}: no ore`);
  for (let t = 0; t < 1800; t++) {
    // Each player builds a power plant, then a refinery once it stands (its free harvester mines local ore).
    const cmds: GameCommand[] = [];
    for (const p of ms.players) {
      const mine = ms.entities.filter((e) => e.ownerId === p.id);
      const plant = mine.find((e) => e.typeId === 'power_plant');
      const want = !plant ? 'power_plant' : plant.complete && !mine.some((e) => e.typeId === 'refinery') ? 'refinery' : null;
      if (!want || (want === 'power_plant' && t > 0)) continue;
      const at = findSpot(m1, p.id, want, p.spawn);
      assert(at, `${mapId}: no room for a ${want} near ${p.name}'s spawn`);
      cmds.push(mk(t, { type: 'BUILD_STRUCTURE', playerId: p.id, structureTypeId: want, position: at }));
    }
    m1.step(cmds);
    m2.step(JSON.parse(JSON.stringify(cmds)) as GameCommand[]);
    assert(m1.checksum() === m2.checksum(), `${mapId}: desync at tick ${t}`);
  }
  const got = ms.players.reduce((n, p) => n + p.creditsHarvested, 0);
  assert(got > 0, `${mapId}: harvesters never delivered ore`);
  console.log(`map ${mapId}: 1800 ticks in sync, harvested ${got}`);
}

const PARTS: readonly (readonly [string, () => void])[] = [
  ['scripted', checkScripted],
  ...COUNTRY_MAP_IDS.map((id) => [`map-${id}`, () => checkCountryMap(id)] as const),
  ['contentHash', checkContentHash],
  ['hostility', checkHostility],
  ['alliances', checkAlliances],
  ['allianceEffects', checkAllianceEffects],
  ['derived', checkDerived],
  ['diplomacy', checkDiplomacy],
  ['seats', checkSeats],
  ['roles', checkRoles],
  ['seatCommands', checkSeatCommands],
  ['guardrails', checkGuardrails],
  ['localAI', checkLocalAI],
  ['hookThrow', checkHookThrow],
  ['partners', checkPartners],
  ['playable', checkPlayable],
  ['iran', checkIran],
  ['techRules', checkTechRules],
  ['identity', checkIdentity],
  ['movement', checkMovement],
  ['aIRules', checkAIRules],
  ['aILadderRegular', checkAILadderRegular],
  ['aILadderRuthless', checkAILadderRuthless],
  ['aIAlliance', checkAIAlliance],
  ['tone', checkTone],
  ['defences', checkDefences],
  ['pockets', checkPockets],
  ['paradrop', checkParadrop],
  ['skirmishModes', checkSkirmishModes],
  ['maps', checkMaps],
  ['remnants', checkRemnants],
  ['riverBanks', checkRiverBanks],
  ['homeRepair', checkHomeRepair],
  ['sellFire', checkSellFire],
  ['baseDefence', checkBaseDefence],
  ['threatTargets', checkThreatTargets],
  ['guardLeash', checkGuardLeash],
  ['pathBudget', checkPathBudget],
  ['pathTiles', checkPathTiles],
  ['farBankBudget', checkFarBankBudget],
  ['directControl', checkDirectControl],
  ['cover', checkCover],
  ['duels', () => checkDuels()],
  ['standRoom', checkStandRoom],
  ['mapEvents', checkMapEvents],
  ['objectives', checkObjectives],
  ['airlift', checkAirlift],
  ['raids', checkRaids],
  ['navies', checkNavies],
  ['steadyWar', checkSteadyWar],
  ['longGuns', checkLongGuns],
  ['spacing', checkSpacing],
  ['lastingOre', checkLastingOre],
  ['bigFights', checkBigFights],
  ['finalRules', checkFinalRules],
  ['longGunDuels', () => checkDuels(40, true)],
  ['attackMoveTurnsAround', checkAttackMoveTurnsAround],
  ['placementHint', checkPlacementHint],
  ['rallyAttack', checkRallyAttack],
  ['theatreSeats', checkTheatreSeats],
  ['theatreWar', checkTheatreWar],
  ['theatreStates', checkTheatreStates],
  ['theatreChairs', checkTheatreChairs],
  ['theatreFair', checkTheatreFair],
  ['harbour', checkHarbour],
  ['farBank', checkFarBank],
  ['repairPower', checkRepairPower],
  ['refinerySale', checkRefinerySale],
  ['unseenTarget', checkUnseenTarget],
  ['golden', checkGolden],
];

if (process.argv.includes('--parts')) {
  console.log(PARTS.map(([name]) => name).join('\n'));
  process.exit(0);
}
assert(onlyPart === null || PARTS.some(([name]) => name === onlyPart), `unknown part ${onlyPart}`);
for (const [name, run] of PARTS) if (wants(name)) run();
console.log(onlyPart ? `PASS: determinism part ${onlyPart}` : 'PASS: determinism check');
