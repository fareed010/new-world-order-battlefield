/**
 * Backlog M1.4 acceptance checks: alliance effects (design (d)). A 4-nation / 2-bloc scenario
 * (groups {0,2} and {1,3}) asserts:
 * - no ally auto-acquire (and an ATTACK order on an ally is ignored), while hostiles are acquired;
 * - zero ally damage from splash (own units spared too), support strikes and damage zones (DoT);
 * - support strikes, support DoT and the superweapon still damage the firer's own units, as before
 *   alliances (a solo 'open' run pins the legacy behaviour: own and every rival hit);
 * - merged fog: an ally's unit and reveal zone light the other member's map, never a rival's;
 * - territory ties: allied tie -> lower index, hostile tie -> border (0);
 * - checkpoints: allies of the owner hold, per-nation counts (most units, ties to the lowest index),
 *   a hostile pair contests;
 * - winnerMask equals the whole alliance, including defeated members;
 * - an ally unit parked on a footprint does not block placement and is pushed out.
 * Each scenario runs on a fresh Simulation and pokes private methods through a typed cast so the
 * effect under test runs in isolation (no AI, no unrelated combat).
 */

import { SUPPORT_POWERS } from '@/config/supportPowers';
import { COUNTRY_IDS, OLD_MATCH_RULES, getCountryTechTree } from '@/config/countries';
import type { DiplomacyMode, GameCommand, MatchConfig, TilePos } from '@/shared/types';
import { Simulation } from '../Simulation';
import { NEUTRAL_OWNER_ID } from '../constants';
import { SUBTILES_PER_TILE, Terrain, type Entity, type PlayerState, type PowerZone } from '../types';

const S = SUBTILES_PER_TILE;
const HALF = S >> 1;

function fail(msg: string): never {
  console.error(`FAIL: allianceEffects: ${msg}`);
  process.exit(1);
}

type UnitDef = PlayerState['techTree']['units'][string];
type StructDef = PlayerState['techTree']['structures'][string];
type PowerFx = PlayerState['techTree']['superweapon'];
type Weapon = NonNullable<UnitDef['weapon']>;

/** The private surface these checks drive directly. */
interface SimInternals {
  zones: PowerZone[];
  spawnUnitNear(p: PlayerState, def: UnitDef, near: Entity): Entity;
  placeStructure(p: PlayerState, def: StructDef, x: number, y: number, complete: boolean): Entity;
  applyPowerEffect(p: PlayerState, fx: PowerFx | (typeof SUPPORT_POWERS)[keyof typeof SUPPORT_POWERS], t: TilePos): boolean;
  fire(e: Entity, t: Entity, w: Weapon): void;
  updateZones(): void;
  updateFog(): void;
  updateTerritory(): void;
  updateCheckpoints(): void;
}
const internals = (sim: Simulation) => sim as unknown as SimInternals;

const DEFAULT_COUNTRIES = ['usa', 'china', 'united_kingdom', 'russia'];

function makeSim(diplomacy: DiplomacyMode = 'blocs', countries = DEFAULT_COUNTRIES): Simulation {
  const cfg: MatchConfig = {
    matchId: 'ALLIANCE-EFFECTS',
    matchSeed: 9091,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy,
    players: countries.map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId, blocId: i % 2 === 0 ? 'east' : 'west' })),
  };
  const sim = new Simulation(cfg);
  const groups = sim.state.players.map((p) => p.allianceId).join(',');
  const want = diplomacy === 'open' ? '0,1,2,3' : '0,1,0,1';
  if (groups !== want) fail(`scenario groups ${groups}, expected ${want}`);
  return sim;
}

const nation = (sim: Simulation, i: number) => sim.state.players[i];

/** First armed ground unit of the nation's tree (sorted ids, so the pick is stable). */
function armedDef(p: PlayerState): UnitDef {
  for (const id of Object.keys(p.techTree.units).sort()) {
    const d = p.techTree.units[id];
    if (d.weapon && d.weapon.targets.includes('ground') && d.category !== 'aircraft' && d.movement !== 'naval') return d;
  }
  return fail(`${p.id} has no armed ground unit`);
}

/** Spawns an armed ground unit for nation `i` and parks it at the centre of tile (tx, ty). */
function unitAt(sim: Simulation, i: number, tx: number, ty: number): Entity {
  const p = nation(sim, i);
  const yard = sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === p.id);
  if (!yard) fail(`${p.id} has no starting structure`);
  const u = internals(sim).spawnUnitNear(p, armedDef(p), yard);
  u.x = u.prevX = tx * S + HALF;
  u.y = u.prevY = ty * S + HALF;
  return u;
}

/** Top-left of a size x size block of plain grass whose centre is at least `margin` tiles from every nation's entity. */
function findClearing(sim: Simulation, size: number, margin = 12, avoid: TilePos[] = []): TilePos {
  const st = sim.state;
  const W = st.width;
  const H = st.height;
  const pts = [...st.entities.filter((e) => e.ownerId !== NEUTRAL_OWNER_ID).map((e) => ({ x: Math.floor(e.x / S), y: Math.floor(e.y / S) })), ...avoid];
  for (let y = 1; y + size < H - 1; y++) {
    for (let x = 1; x + size < W - 1; x++) {
      let ok = true;
      for (let dy = 0; dy < size && ok; dy++) for (let dx = 0; dx < size && ok; dx++) ok = st.tiles[(y + dy) * W + x + dx] === Terrain.Grass;
      if (!ok) continue;
      if (pts.some((q) => Math.max(Math.abs(q.x - (x + (size >> 1))), Math.abs(q.y - (y + (size >> 1)))) < margin)) continue;
      return { x, y };
    }
  }
  return fail(`no ${size}x${size} clearing`);
}

let seq = 0;
function cmd(sim: Simulation, c: Record<string, unknown>): GameCommand {
  return { ...c, tick: sim.tick + 1, seq: seq++ } as unknown as GameCommand;
}

const hurt = (e: Entity) => e.hp < e.maxHp;
/** Fresh reads (no control-flow narrowing across sim.step). */
const phaseOf = (sim: Simulation): string => sim.state.phase;
const maskOf = (sim: Simulation): number => sim.state.winnerMask;
const orderOf = (e: Entity): string => e.order;

// ---------------------------------------------------------------------------

function checkTargeting(): void {
  const sim = makeSim();
  const c = findClearing(sim, 12);
  const me = unitAt(sim, 0, c.x + 4, c.y + 4);
  const ally = unitAt(sim, 2, c.x + 6, c.y + 4);
  for (let t = 0; t < 30; t++) sim.step([]);
  if (me.targetId !== null || ally.targetId !== null || me.order === 'attack' || ally.order === 'attack') fail('a unit auto-acquired an ally');
  if (hurt(me) || hurt(ally)) fail('allies damaged each other while idle');
  sim.step([cmd(sim, { type: 'ATTACK', playerId: nation(sim, 0).id, unitIds: [me.id], targetId: ally.id })]);
  for (let t = 0; t < 10; t++) sim.step([]);
  if (me.targetId === ally.id || hurt(ally)) fail('an ATTACK order on an ally was carried out');
  const foe = unitAt(sim, 1, c.x + 4, c.y + 6);
  // The foe is hostile to both allies and may answer whichever shoots it first (retaliation,
  // SIM_VERSION 19); only friendly fire on the ally is a failure.
  let foeShotAlly = false;
  for (let t = 0; t < 30; t++) {
    sim.step([]);
    if (foe.lastFireTargetId === ally.id) foeShotAlly = true;
  }
  if (!hurt(foe)) fail('the hostile unit next to the allies was never attacked');
  if (hurt(ally) && !foeShotAlly) fail('the ally was hurt during the fight with the hostile unit');
}

function checkSplash(): void {
  const sim = makeSim();
  const c = findClearing(sim, 12);
  const shooter = unitAt(sim, 0, c.x + 1, c.y + 5);
  const target = unitAt(sim, 1, c.x + 6, c.y + 5);
  const own = unitAt(sim, 0, c.x + 7, c.y + 5);
  const ally = unitAt(sim, 2, c.x + 6, c.y + 6);
  const foe2 = unitAt(sim, 3, c.x + 5, c.y + 5);
  const w: Weapon = { warhead: 'he_shell', damage: 90, rangeTiles: 11, cooldownTicks: 80, targets: ['ground'], splashTiles: 2 } as Weapon;
  internals(sim).fire(shooter, target, w);
  if (!hurt(target) || !hurt(foe2)) fail('splash did not hit the hostile units');
  if (hurt(ally)) fail('splash hit an allied unit');
  if (hurt(own)) fail('splash hit an own unit');
}

function strikeScene(sim: Simulation): { tile: TilePos; own: Entity; ally: Entity; foe: Entity } {
  const c = findClearing(sim, 10);
  const tile = { x: c.x + 5, y: c.y + 5 };
  const scene = { tile, own: unitAt(sim, 0, tile.x, tile.y), ally: unitAt(sim, 2, tile.x + 1, tile.y), foe: unitAt(sim, 1, tile.x, tile.y + 1) };
  // Hold fire so only the power under test can do damage while the sim steps.
  for (const e of [scene.own, scene.ally, scene.foe]) e.cooldown = 1_000_000;
  return scene;
}

function checkStrikesAndDot(): void {
  // Support-power strike: hostile and own units, never allies.
  {
    const sim = makeSim();
    const { tile, own, ally, foe } = strikeScene(sim);
    if (!internals(sim).applyPowerEffect(nation(sim, 0), SUPPORT_POWERS.airstrike, tile)) fail('airstrike refused');
    if (!hurt(foe)) fail('support strike missed the hostile unit');
    if (!hurt(own)) fail('support strike no longer damages the firer\'s own units');
    if (hurt(ally)) fail('support strike hit an allied unit');
  }
  // Solo free-for-all ('open', no blocs): the legacy behaviour, own and every rival hit.
  {
    const sim = makeSim('open');
    const { tile, own, ally, foe } = strikeScene(sim);
    if (!internals(sim).applyPowerEffect(nation(sim, 0), SUPPORT_POWERS.airstrike, tile)) fail('airstrike refused');
    if (!hurt(foe) || !hurt(ally) || !hurt(own)) fail('solo support strike no longer hits own units and every rival');
  }
  // Support-power damage zone (DoT): same rule (no config has one yet; the rule is still enforced).
  {
    const sim = makeSim();
    const { tile, own, ally, foe } = strikeScene(sim);
    const fx = { ...SUPPORT_POWERS.airstrike, kind: 'damage_over_time', damagePerTick: 7, durationTicks: 20 } as unknown as PowerFx;
    internals(sim).applyPowerEffect(nation(sim, 0), fx, tile);
    for (let k = 0; k < 5; k++) internals(sim).updateZones();
    if (!hurt(foe)) fail('support DoT missed the hostile unit');
    if (!hurt(own)) fail('support DoT no longer damages the firer\'s own units');
    if (hurt(ally)) fail('support DoT hit an allied unit');
  }
  // Superweapons, fired with USE_POWER for real: everything except allies, own units included.
  for (const kind of ['strike', 'damage_over_time'] as const) {
    const country = COUNTRY_IDS.find((id) => getCountryTechTree(id, null, OLD_MATCH_RULES).superweapon.kind === kind);
    if (!country) fail(`no country has a ${kind} superweapon`);
    const sim = makeSim('blocs', [country, ...DEFAULT_COUNTRIES.slice(1)]);
    const p0 = nation(sim, 0);
    if (p0.techTree.superweapon.kind !== kind) fail(`${country} is not a ${kind} superweapon`);
    const { tile, own, ally, foe } = strikeScene(sim);
    // The site must stand (isPowerReady re-checks it since polish loop 26): place one well away.
    const site = findClearing(sim, 8, 12, [tile]);
    internals(sim).placeStructure(p0, p0.techTree.structures[p0.techTree.superweapon.requiresStructure], site.x + 2, site.y + 2, true);
    p0.superweaponReady = true;
    p0.superweaponCharge = p0.superweaponChargeTicks;
    sim.step([cmd(sim, { type: 'USE_POWER', playerId: p0.id, powerId: p0.techTree.superweapon.id, target: tile })]);
    for (let t = 0; t < 10; t++) sim.step([]);
    if (!hurt(foe)) fail(`superweapon ${kind} missed the hostile unit`);
    if (!hurt(own)) fail(`superweapon ${kind} no longer damages the firer's own units`);
    if (hurt(ally)) fail(`superweapon ${kind} damaged an allied unit`);
  }
}

function checkFog(): void {
  for (const mode of ['blocs', 'open'] as const) {
    const sim = makeSim(mode);
    const c = findClearing(sim, 8);
    const tile = { x: c.x + 4, y: c.y + 4 };
    unitAt(sim, 2, tile.x, tile.y);
    // A reveal zone of nation 2 far from every unit.
    const z = findClearing(sim, 6, 12, [tile]);
    const ztile = { x: z.x + 3, y: z.y + 3 };
    internals(sim).zones.push({ kind: 'reveal', ownerId: nation(sim, 2).id, x: ztile.x, y: ztile.y, radiusTiles: 2, damagePerTick: 0, untilTick: sim.tick + 50 });
    internals(sim).updateFog();
    const W = sim.state.width;
    const seen = (i: number, t: TilePos) => sim.getVisibility(nation(sim, i).id)[t.y * W + t.x] === 2;
    for (const t of [tile, ztile]) {
      if (!seen(2, t)) fail(`${mode}: the owner does not see its own unit / zone`);
      if (seen(1, t) || seen(3, t)) fail(`${mode}: a rival sees nation 2's unit / zone`);
      if (seen(0, t) !== (mode === 'blocs')) fail(`${mode}: nation 0 ${mode === 'blocs' ? 'does not share' : 'shares'} its ally's vision`);
    }
  }
}

function checkTerritory(): void {
  for (const [other, want] of [
    [2, 1],
    [1, 0],
  ] as const) {
    const sim = makeSim();
    const c = findClearing(sim, 12);
    const a = nation(sim, 0);
    const b = nation(sim, other);
    const def = a.techTree.structures.power_plant;
    const w = def.footprint.w;
    const y = c.y + 6;
    // Gap of 3 tiles: the middle tile of the gap is 2 tiles from both footprints (BUILD_RADIUS 3).
    // The farther nation is placed first so the lower index is not simply the first claimant.
    internals(sim).placeStructure(b, b.techTree.structures.power_plant, c.x + 2 + w + 3, y, true);
    internals(sim).placeStructure(a, def, c.x + 2, y, true);
    internals(sim).updateTerritory();
    const owners = sim.getTerritory().owners;
    const W = sim.state.width;
    const tieX = c.x + 2 + w + 1;
    const got = owners[y * W + tieX];
    if (got !== want) fail(`territory tie between nation 0 and ${other}: owner code ${got}, expected ${want}`);
    if (owners[y * W + c.x + 2] !== 1 || owners[y * W + c.x + 2 + w + 3] !== other + 1) fail('territory footprints not owned by their nations');
  }
}

function checkCheckpoints(): void {
  const scenario = (setup: (sim: Simulation, cp: Entity, around: (i: number, n: number) => void) => void, calls: number) => {
    const sim = makeSim();
    const cp = sim.state.entities
      .filter((e) => e.typeId === 'border_checkpoint' && e.ownerId === NEUTRAL_OWNER_ID)
      .find((e) =>
        sim.state.entities.every((u) => u.kind !== 'unit' || Math.max(Math.abs(u.x - e.x), Math.abs(u.y - e.y)) > 8 * S),
      );
    if (!cp) fail('no free border checkpoint on the map');
    const cx = Math.floor(cp.x / S);
    const cy = Math.floor(cp.y / S);
    let k = 0;
    const spots: TilePos[] = [];
    for (let dy = -2; dy <= 3; dy++) for (let dx = -2; dx <= 3; dx++) if (dx < 0 || dx > 1 || dy < 0 || dy > 1) spots.push({ x: cx + dx, y: cy + dy });
    const around = (i: number, n: number) => {
      for (let j = 0; j < n; j++, k++) unitAt(sim, i, spots[k].x, spots[k].y);
    };
    setup(sim, cp, around);
    for (let j = 0; j < calls; j++) internals(sim).updateCheckpoints();
    return { sim, cp };
  };
  const id = (sim: Simulation, i: number) => nation(sim, i).id;
  // Allies of a neutral checkpoint: most units makes progress.
  {
    const { sim, cp } = scenario((_s, _cp, around) => (around(0, 1), around(2, 2)), 1);
    if (cp.captureBy !== id(sim, 2) || cp.captureProgress <= 0) fail(`checkpoint: 1 vs 2 allied units -> captureBy ${cp.captureBy}, expected n-2`);
  }
  // Equal counts: the lowest index.
  {
    const { sim, cp } = scenario((_s, _cp, around) => (around(2, 2), around(0, 2)), 1);
    if (cp.captureBy !== id(sim, 0)) fail(`checkpoint: 2 vs 2 allied units -> captureBy ${cp.captureBy}, expected n-0`);
  }
  // The allied pair captures it outright eventually (owner becomes the counted leader).
  {
    const { sim, cp } = scenario((_s, _cp, around) => (around(0, 1), around(2, 2)), 50);
    if (cp.ownerId !== id(sim, 2)) fail(`checkpoint: allied pair did not capture (owner ${cp.ownerId})`);
  }
  // Polish loop 38 (SIM_VERSION 47): the majority passing between allies keeps the progress.
  {
    let before = -1;
    const { sim, cp } = scenario((s, _cp, around) => {
      around(0, 1);
      around(2, 2);
      internals(s).updateCheckpoints();
      internals(s).updateCheckpoints();
      before = _cp.captureProgress;
      around(0, 2); // nation 0 now leads 3 to 2
    }, 1);
    if (cp.captureBy !== id(sim, 0) || before <= 0 || cp.captureProgress <= before)
      fail(`checkpoint: an allied majority flip reset the progress (${before} -> ${cp.captureProgress}, by ${cp.captureBy})`);
  }
  // A hostile pair contests: frozen.
  {
    const { cp } = scenario((_s, _cp, around) => (around(0, 3), around(1, 1)), 50);
    if (cp.ownerId !== NEUTRAL_OWNER_ID || cp.captureBy !== null || cp.captureProgress !== 0) fail('checkpoint: a hostile pair did not contest');
  }
  // Owned by nation 0: allies present (alone or with the owner) hold it.
  {
    const { sim, cp } = scenario((s, c, around) => ((c.ownerId = id(s, 0)), around(2, 3)), 50);
    if (cp.ownerId !== id(sim, 0) || cp.captureBy !== null || cp.captureProgress !== 0) fail('checkpoint: the owner\'s ally took progress instead of holding');
  }
  {
    const { sim, cp } = scenario((s, c, around) => ((c.ownerId = id(s, 0)), around(0, 1), around(2, 3)), 50);
    if (cp.ownerId !== id(sim, 0) || cp.captureBy !== null) fail('checkpoint: owner plus ally did not hold');
  }
  // Owned by nation 0: a lone hostile captures it (unchanged rule).
  {
    const { sim, cp } = scenario((s, c, around) => ((c.ownerId = id(s, 0)), around(3, 1)), 50);
    if (cp.ownerId !== id(sim, 3)) fail('checkpoint: a lone hostile nation did not capture');
  }
}

function checkVictory(): void {
  const kill = (sim: Simulation, idx: number[]) => {
    const ids = new Set(idx.map((i) => nation(sim, i).id));
    for (const e of sim.state.entities) if (ids.has(e.ownerId)) e.hp = 0;
  };
  {
    const sim = makeSim();
    kill(sim, [3]);
    sim.step([]);
    if (phaseOf(sim) !== 'running' || maskOf(sim) !== 0) fail('victory declared while two alliances are alive');
    kill(sim, [1, 2]);
    sim.step([]);
    if (!nation(sim, 2).defeated) fail('nation 2 should be defeated');
    if (phaseOf(sim) !== 'finished' || maskOf(sim) !== 0b0101 || sim.state.winnerId !== nation(sim, 0).id) {
      fail(`alliance victory: phase ${sim.state.phase}, winnerMask ${sim.state.winnerMask}, winnerId ${sim.state.winnerId}; expected mask 5 (incl. defeated n-2)`);
    }
  }
  {
    const sim = makeSim();
    kill(sim, [0, 2]);
    sim.step([]);
    if (sim.state.phase !== 'finished' || sim.state.winnerMask !== 0b1010 || sim.state.winnerId !== nation(sim, 1).id) fail('both alive allies did not win together');
  }
  {
    const sim = makeSim('open');
    kill(sim, [1, 2, 3]);
    sim.step([]);
    if (sim.state.winnerMask !== 0b0001 || sim.state.winnerId !== nation(sim, 0).id) fail('free-for-all victory mask is not the lone survivor');
  }
  {
    const sim = makeSim();
    kill(sim, [0, 1, 2, 3]);
    sim.step([]);
    if (sim.state.phase !== 'finished' || sim.state.winnerMask !== 0 || sim.state.winnerId !== null) fail('nobody alive is not a draw');
  }
}

function checkPlacement(): void {
  const sim = makeSim();
  const p0 = nation(sim, 0);
  p0.credits = 100000;
  let pos: TilePos | null = null;
  for (let d = 2; d <= 9 && !pos; d++) {
    for (let y = p0.spawn.y - d; y <= p0.spawn.y + d && !pos; y++) {
      for (let x = p0.spawn.x - d; x <= p0.spawn.x + d && !pos; x++) {
        if (Math.max(Math.abs(x - p0.spawn.x), Math.abs(y - p0.spawn.y)) === d && sim.canPlaceStructure(p0.id, 'power_plant', { x, y })) pos = { x, y };
      }
    }
  }
  if (!pos) fail('no power plant spot near nation 0');
  const ally = unitAt(sim, 2, pos.x, pos.y);
  if (!sim.canPlaceStructure(p0.id, 'power_plant', pos)) fail('an allied unit on the footprint blocks placement');
  ally.x = ally.prevX = (pos.x + 5) * S + HALF;
  const foe = unitAt(sim, 1, pos.x, pos.y);
  if (sim.canPlaceStructure(p0.id, 'power_plant', pos)) fail('a hostile unit on the footprint does not block placement');
  // The ghost names the blocker: a unit is not "terrain", and a non-grass tile says what it is.
  const unitReason = sim.getPlacementPreview(p0.id, 'power_plant', pos)?.reason;
  if (unitReason !== 'Unit in the way') fail(`a hostile unit on the footprint reads "${unitReason}"`);
  {
    const i = pos.y * sim.state.width + pos.x;
    const tiles = sim.state.tiles as Uint8Array;
    const was = tiles[i];
    tiles[i] = Terrain.Rock;
    const rockReason = sim.getPlacementPreview(p0.id, 'power_plant', pos)?.reason;
    tiles[i] = was;
    if (rockReason !== 'Rocky ground: cannot build') fail(`a rock tile in the footprint reads "${rockReason}"`);
  }
  foe.hp = 0;
  ally.x = ally.prevX = pos.x * S + HALF;
  ally.order = 'idle';
  sim.step([cmd(sim, { type: 'BUILD_STRUCTURE', playerId: p0.id, structureTypeId: 'power_plant', position: pos })]);
  const placed = sim.state.entities.find((e) => e.typeId === 'power_plant' && e.ownerId === p0.id && e.x === pos.x * S && e.y === pos.y * S);
  if (!placed) fail('the structure was not placed over the allied unit');
  if (orderOf(ally) !== 'move' || ally.path.length === 0) fail('the allied unit was not pushed off the footprint');
}

export function checkAllianceEffects(): void {
  checkTargeting();
  checkSplash();
  checkStrikesAndDot();
  checkFog();
  checkTerritory();
  checkCheckpoints();
  checkVictory();
  checkPlacement();
  console.log('allianceEffects: targeting, splash/strike/DoT, superweapon self-damage, fog, territory, checkpoints, winnerMask, placement ok');
}
