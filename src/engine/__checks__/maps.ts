/**
 * Backlog M5.4 acceptance checks: the six-spawn theatre maps (Russia, China, Iran).
 * - Catalog and data agree for every country map: size, spawn count = maxPlayers, a fresh
 *   MAP_CONTENT_DIGESTS entry (contentHash.ts checks the digest itself) and a globe location.
 * - Reachability: validateMapDefinition (every base reaches every other base and every ore field
 *   by ground) is clean for every country map.
 * - Fairness: analyzeMapFairness is clean for every country map (own ore close and equal within
 *   the spread, room for a base, no rival too close); the new theatres hold at least 5 spawns and a
 *   sea large enough for naval play, with most bases near the coast.
 * - Determinism scenario: the five playable nations (hard AI) start on each new map on five
 *   distinct spawns, two simulations agree on every tick's checksum, and every nation harvests.
 * - The world map: every playable nation starts in its homeland whatever its slot, every named crossing can
 *   be walked over, and without the crossings the continents are apart.
 *   A five-nation start with gapped lobby slots (0, 2, 3, 4, 5) also gets five distinct spawns.
 */

import { PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { MAP_GLOBE_LOCATIONS } from '@/config/countryFacts';
import { COUNTRY_MAP_IDS, MAP_CONTENT_DIGESTS, WORLD_MAP_ID, assignSpawns, getMapCatalogEntry, getMapDefinition, fieldsOf, startsOf, type CountryMapId, type MapDefinition } from '@/config/maps';
import type { MapSpawn } from '@/config/maps/types';
import { PASSABLE_MAP_TILES } from '@/config/maps/types';
import { analyzeMapFairness, MAP_FAIRNESS_RULES, reachableFrom, validateMapDefinition } from '@/config/maps/validate';
import { compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { AIController } from '../ai/AIController';
import { Terrain } from '../types';
import { HOME_ORE_DIST, HOME_ORE_RADIUS, HOME_ORE_TOTAL, generateMap, loadMapDefinition } from '../map';
import { MAP_HEIGHT, MAP_WIDTH } from '../constants';
import { Mulberry32 } from '../prng';
import { checkTheatreMaps } from './theatreMap';

/** The maps of M5.4: every superpower on its own spawn. */
const SIX_NATION_MAP_IDS: readonly CountryMapId[] = ['rus', 'chn', 'irn', WORLD_MAP_ID];
const TICKS = 2400;

function fail(msg: string): never {
  console.error(`FAIL: maps: ${msg}`);
  process.exit(1);
}

function checkCatalogAndData(): void {
  for (const id of COUNTRY_MAP_IDS) {
    const def = getMapDefinition(id);
    const entry = getMapCatalogEntry(id);
    if (entry.id !== id) fail(`${id}: no catalog entry`);
    if (def.id !== id) fail(`${id}: definition id is '${def.id}'`);
    if (def.width !== entry.width || def.height !== entry.height) fail(`${id}: catalog size ${entry.width}x${entry.height}, data ${def.width}x${def.height}`);
    if (def.spawns.length !== entry.maxPlayers) fail(`${id}: catalog says ${entry.maxPlayers} spawns, data has ${def.spawns.length}`);
    if (!/^[0-9a-f]{8}$/.test(MAP_CONTENT_DIGESTS[id]) || MAP_CONTENT_DIGESTS[id] === '00000000') fail(`${id}: MAP_CONTENT_DIGESTS entry missing`);
    if (!MAP_GLOBE_LOCATIONS[id]) fail(`${id}: no MAP_GLOBE_LOCATIONS entry`);
    const problems = validateMapDefinition(def);
    if (problems.length) fail(`${id}: invalid map: ${problems.join('; ')}`);
    const fair = analyzeMapFairness(def);
    if (fair.problems.length) fail(`${id}: unfair map: ${fair.problems.join('; ')}`);
    if (def.starts || def.manyStarts) checkStarts(id, def);
  }
}

/** The starting places of new matches keep every rule of `spawns`; a recorded match starts where it did. */
function checkStarts(id: CountryMapId, def: MapDefinition): void {
  const duel = def.starts ?? def.spawns;
  const many = def.manyStarts ?? duel;
  for (const [nations, want] of [[2, duel], [3, many], [5, many]] as const)
    if (startsOf(def, true, nations) !== want || startsOf(def, false, nations) !== def.spawns) fail(`${id}: startsOf mixes up matches between ${nations}`);
  for (const starts of new Set([duel, many])) checkPlaces(id, def, starts);
  for (const [finalRules, nations] of [[true, 2], [false, 5], [true, 3]] as const) {
    const poorer = fieldsOf(def, finalRules, nations).some((f, i) => f.amountPerTile !== def.oreFields[i].amountPerTile);
    if (poorer !== (finalRules && nations > 2 && def.oreFields.some((f) => f.manyAmountPerTile !== undefined))) fail(`${id}: fieldsOf mixes up matches between ${nations}`);
  }
  const at = (finalRules: boolean, nations: number) => {
    const sim = new Simulation({ matchId: 'STARTS', matchSeed: 1, tickRateHz: 20, inputDelayTicks: 1, mapId: id, finalRules, players: Array.from({ length: nations }, (_, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId: 'usa' as const })) });
    return sim.state.players.map((p) => `${p.spawn.x},${p.spawn.y}`).join(' ');
  };
  for (const nations of [2, 3, def.spawns.length])
    for (const finalRules of [true, false]) {
      // Everybody plays the USA here: the first gets her place, the rest those of their slots.
      const list = finalRules ? (nations > 2 ? many : duel) : def.spawns;
      const want = Array.from({ length: nations }, (_, i) => list.find((s) => s.slot === i)!).map((s) => `${s.x},${s.y}`).join(' ');
      if (at(finalRules, nations) !== want) fail(`${id}: ${nations} nations of ${finalRules ? 'a new' : 'an older'} match start at ${at(finalRules, nations)}, not ${want}`);
    }
}

function checkPlaces(id: CountryMapId, def: MapDefinition, starts: readonly MapSpawn[]): void {
  if (starts.length !== def.spawns.length) fail(`${id}: ${starts.length} starts for ${def.spawns.length} spawns`);
  if (starts.some((s, i) => s.slot !== def.spawns[i].slot || s.home !== def.spawns[i].home)) fail(`${id}: the starts are not those of the same nations as the spawns`);
  // A base field belongs to whoever starts nearest to where its first owner did.
  const nearest = (s: { x: number; y: number }) => starts.reduce((a, b) => ((b.x - s.x) ** 2 + (b.y - s.y) ** 2 < (a.x - s.x) ** 2 + (a.y - s.y) ** 2 ? b : a)).slot;
  const owner = new Map(def.spawns.map((s) => [s.slot, nearest(s)] as const));
  const moved: MapDefinition = { ...def, spawns: [...starts], oreFields: def.oreFields.map((o) => ({ ...o, nearSlot: o.nearSlot === null ? null : owner.get(o.nearSlot)! })) };
  const problems = [...validateMapDefinition(moved), ...analyzeMapFairness(moved).problems];
  if (problems.length) fail(`${id}: starts: ${problems.join('; ')}`);
}

function checkTheatres(): void {
  for (const id of SIX_NATION_MAP_IDS) {
    const def = getMapDefinition(id);
    if (def.spawns.length < PLAYABLE_COUNTRY_IDS.length)
      fail(`${id}: ${def.spawns.length} spawns, need one per playable nation (${PLAYABLE_COUNTRY_IDS.length})`);
    const fair = analyzeMapFairness(def);
    if (fair.largestSea < MAP_FAIRNESS_RULES.navalSeaTiles) fail(`${id}: sea of ${fair.largestSea} tiles is too small for naval play`);
    const coastal = fair.spawns.filter((s) => s.coastDistance >= 0 && s.coastDistance <= 12).length;
    if (coastal * 2 < fair.spawns.length) fail(`${id}: only ${coastal} of ${fair.spawns.length} bases are within 12 tiles of the sea`);
    const ore = fair.spawns.map((s) => s.ownOreAmount);
    console.log(
      `maps: ${id} ${def.width}x${def.height}, ${def.spawns.length} spawns, own ore ${Math.min(...ore)}..${Math.max(...ore)}, ` +
        `rival >= ${Math.min(...fair.spawns.map((s) => s.nearestRivalDistance))} tiles, sea ${fair.largestSea}, ${coastal} coastal bases`,
    );
  }
}

/** The world map: true homelands, and straits that are the only way between continents. */
function checkWorld(): void {
  const def = getMapDefinition(WORLD_MAP_ID);
  const homes = def.spawns.map((s) => s.home);
  for (const id of PLAYABLE_COUNTRY_IDS) if (!homes.includes(id)) fail(`world: ${id} has no homeland`);
  for (const shift of [0, 3]) {
    const cfg = config(WORLD_MAP_ID, 1, PLAYABLE_COUNTRY_IDS.map((_, i) => (i + shift) % 8));
    for (const p of new Simulation(cfg).state.players) {
      const home = def.spawns.find((s) => s.home === p.countryId)!;
      if (p.spawn.x !== home.x || p.spawn.y !== home.y) fail(`world: ${p.name} in slot ${p.slot} starts at ${p.spawn.x},${p.spawn.y}, not at home`);
    }
  }
  const twins = assignSpawns(def.spawns, [{ slot: 0, countryId: 'iran' }, { slot: 1, countryId: 'iran' }, { slot: 4, countryId: 'usa' }]);
  if (new Set(twins).size !== 3 || homes[twins[0]] !== 'iran' || homes[twins[2]] !== 'usa') fail(`world: two of the same nation start at ${twins}`);

  const reach = reachableFrom(def, def.spawns[0].x, def.spawns[0].y);
  const crossings = def.crossings ?? [];
  if (crossings.length < 10) fail(`world: only ${crossings.length} crossings`);
  for (const c of crossings) if (!PASSABLE_MAP_TILES.has(def.rows[c.y][c.x]) || !reach[c.y * def.width + c.x]) fail(`world: ${c.name} at ${c.x},${c.y} cannot be walked over`);
  // Fords at sea closed, rivers open: America, Britain and Australia are islands again.
  const { rows, width } = def;
  const nearRiver = (x: number, y: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => rows[y + dy]?.[x + dx] === 'R');
  const dry = { ...def, rows: rows.map((r, y) => [...r].map((c, x) => (c === 'F' && !nearRiver(x, y) ? 'W' : c)).join('')) };
  const usa = def.spawns.find((s) => s.home === 'usa')!;
  const alone = reachableFrom(dry, usa.x, usa.y);
  for (const id of ['china', 'united_kingdom', 'australia']) {
    const s = def.spawns.find((o) => o.home === id)!;
    if (alone[s.y * width + s.x]) fail(`world: ${id} can be reached from the USA without a crossing`);
  }
  console.log(`maps: world has ${PLAYABLE_COUNTRY_IDS.length} nations at home, ${crossings.length} crossings on foot`);
}

function config(mapId: CountryMapId, seed: number, slots: readonly number[]): MatchConfig {
  return {
    matchId: `MAP-${mapId}`,
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId,
    players: PLAYABLE_COUNTRY_IDS.map((countryId, i) => ({ id: `n-${countryId}`, name: countryId, slot: slots[i], countryId })),
  };
}

function distinctSpawns(sim: Simulation, label: string): void {
  const st = sim.state;
  const seen = new Set<string>();
  for (const p of st.players) {
    const key = `${p.spawn.x},${p.spawn.y}`;
    if (seen.has(key)) fail(`${label}: two nations share the spawn ${key}`);
    seen.add(key);
    if (st.tiles[p.spawn.y * st.width + p.spawn.x] !== Terrain.Grass) fail(`${label}: ${p.name} spawn ${key} is not open ground`);
  }
  if (seen.size !== PLAYABLE_COUNTRY_IDS.length) fail(`${label}: ${seen.size} spawns for ${PLAYABLE_COUNTRY_IDS.length} nations`);
}

function checkFiveNationStart(mapId: CountryMapId): void {
  const slots = PLAYABLE_COUNTRY_IDS.map((_, i) => i);
  const a = new Simulation(config(mapId, 5040, slots));
  const b = new Simulation(JSON.parse(JSON.stringify(config(mapId, 5040, slots))) as MatchConfig);
  distinctSpawns(a, `${mapId} slots 0..4`);
  distinctSpawns(new Simulation(config(mapId, 5040, [0, 2, 3, 4, 5])), `${mapId} slots 0,2,3,4,5`);

  const bots = a.state.players.map((p) => new AIController(a, p.id, 'hard'));
  const seqs = new Map<string, number>();
  const started = Date.now();
  for (let t = 0; t < TICKS; t++) {
    const cmds: GameCommand[] = [];
    for (const bot of bots) {
      for (const cmd of bot.update()) {
        const s = seqs.get(bot.playerId) ?? 0;
        seqs.set(bot.playerId, s + 1);
        cmds.push({ ...cmd, seq: s, playerId: bot.playerId, tick: a.tick + 1 } as GameCommand);
      }
    }
    cmds.sort(compareCommands);
    a.step(cmds);
    b.step(JSON.parse(JSON.stringify(cmds)) as GameCommand[]);
    if (a.checksum() !== b.checksum()) fail(`${mapId}: desync at tick ${t}`);
  }
  for (const p of a.state.players) if (p.creditsHarvested <= 0) fail(`${mapId}: ${p.name} never harvested ore`);
  const harvested = a.state.players.map((p) => p.creditsHarvested);
  console.log(
    `maps: ${mapId} 5 hard AI nations on distinct spawns, ${TICKS} ticks in sync, harvested ${Math.min(...harvested)}..${Math.max(...harvested)} (${Date.now() - started} ms)`,
  );
}

/**
 * Polish loop 68 (SIM_VERSION 75): the procedural ('random') map gives every spawn the same home ore.
 * A random field radius of 2 or 3 gave seed 4242 $9,450 / $27,725 / $8,800 / $8,875 within 14 tiles.
 * Polish loop 69 (SIM_VERSION 76): measured as the 8-connected ore blob that holds each home field
 * (what a harvester treats as one field), not a window round the spawn: an extra field 16 tiles from
 * the spawn sat 6 tiles from the home field and merged with it (seed 99: 1000 / 2374 ore).
 */
function checkRandomMapHomeOre(): void {
  const seeds = Array.from({ length: 300 }, (_, i) => i + 1).concat([4242, 12345, 2024]);
  for (const seed of seeds) {
    const m = generateMap(new Mulberry32(seed), MAP_WIDTH, MAP_HEIGHT);
    const totals = m.spawns.map((s) => {
      const cx = Math.floor(m.width / 2);
      const cy = Math.floor(m.height / 2);
      const len = Math.max(1, Math.floor(Math.sqrt((cx - s.x) ** 2 + (cy - s.y) ** 2)));
      const hx = s.x + Math.trunc(((cx - s.x) * HOME_ORE_DIST) / len);
      const hy = s.y + Math.trunc(((cy - s.y) * HOME_ORE_DIST) / len);
      // Flood the 8-connected ore blob from the home field's ore tiles (radius HOME_ORE_RADIUS).
      const seen = new Uint8Array(m.tiles.length);
      const stack: number[] = [];
      for (let dy = -HOME_ORE_RADIUS; dy <= HOME_ORE_RADIUS; dy++) {
        for (let dx = -HOME_ORE_RADIUS; dx <= HOME_ORE_RADIUS; dx++) {
          const x = hx + dx;
          const y = hy + dy;
          if (x < 0 || y < 0 || x >= m.width || y >= m.height) continue;
          const i = y * m.width + x;
          if (m.tiles[i] === Terrain.Ore && !seen[i]) {
            seen[i] = 1;
            stack.push(i);
          }
        }
      }
      let tot = 0;
      while (stack.length) {
        const i = stack.pop()!;
        tot += m.ore[i];
        const x = i % m.width;
        const y = (i - x) / m.width;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= m.width || ny >= m.height) continue;
            const j = ny * m.width + nx;
            if (m.tiles[j] === Terrain.Ore && !seen[j]) {
              seen[j] = 1;
              stack.push(j);
            }
          }
        }
      }
      return tot;
    });
    if (totals.some((t) => t !== HOME_ORE_TOTAL)) fail(`random map seed ${seed}: the ore blob round each home field differs by spawn: ${totals.join(' / ')} (want ${HOME_ORE_TOTAL} each)`);
  }
  console.log(`maps: random map home ore blob ${HOME_ORE_TOTAL} at every spawn (${seeds.length} seeds)`);
}

/**
 * Polish loop 69: the four-spawn country maps give every spawn the same home ore (within 2%). Only the
 * six-spawn theatres were generated with --balanced-ore; Brazil gave slot 0 (always the skirmish
 * human) 900 home ore against 1150 for the AIs.
 */
function checkCountryMapHomeOre(): void {
  const reach2 = 16 * 16;
  for (const id of COUNTRY_MAP_IDS) {
    const m = loadMapDefinition(getMapDefinition(id));
    const totals = m.spawns.map((s) => {
      let tot = 0;
      for (let i = 0; i < m.tiles.length; i++) {
        if (m.tiles[i] !== Terrain.Ore) continue;
        const x = i % m.width;
        const y = (i - x) / m.width;
        if ((x - s.x) * (x - s.x) + (y - s.y) * (y - s.y) <= reach2) tot += m.ore[i];
      }
      return tot;
    });
    const lo = Math.min(...totals);
    const hi = Math.max(...totals);
    if ((hi - lo) * 50 > hi) fail(`${id}: home ore within 16 tiles differs by more than 2% between spawns: ${totals.join(' / ')}`);
  }
  console.log(`maps: country maps home ore within 2% at every spawn (${COUNTRY_MAP_IDS.length} maps)`);
}

export function checkMaps(): void {
  checkCatalogAndData();
  checkTheatres();
  checkWorld();
  checkTheatreMaps();
  checkRandomMapHomeOre();
  checkCountryMapHomeOre();
  for (const id of SIX_NATION_MAP_IDS) checkFiveNationStart(id);
  console.log('maps: PASS (catalog == data, reachability, fairness, naval access, 5-nation starts)');
}
