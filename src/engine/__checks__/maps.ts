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
 *   A five-nation start with gapped lobby slots (0, 2, 3, 4, 5) also gets five distinct spawns.
 */

import { PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { MAP_GLOBE_LOCATIONS } from '@/config/countryFacts';
import { COUNTRY_MAP_IDS, MAP_CONTENT_DIGESTS, getMapCatalogEntry, getMapDefinition, type CountryMapId } from '@/config/maps';
import { analyzeMapFairness, MAP_FAIRNESS_RULES, validateMapDefinition } from '@/config/maps/validate';
import { compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { AIController } from '../ai/AIController';
import { Terrain } from '../types';

/** The M5.4 theatres: every superpower on its own spawn. */
const THEATRE_MAP_IDS: readonly CountryMapId[] = ['rus', 'chn', 'irn'];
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
    if (def.width !== entry.size || def.height !== entry.size) fail(`${id}: catalog size ${entry.size}, data ${def.width}x${def.height}`);
    if (def.spawns.length !== entry.maxPlayers) fail(`${id}: catalog says ${entry.maxPlayers} spawns, data has ${def.spawns.length}`);
    if (!/^[0-9a-f]{8}$/.test(MAP_CONTENT_DIGESTS[id]) || MAP_CONTENT_DIGESTS[id] === '00000000') fail(`${id}: MAP_CONTENT_DIGESTS entry missing`);
    if (!MAP_GLOBE_LOCATIONS[id]) fail(`${id}: no MAP_GLOBE_LOCATIONS entry`);
    const problems = validateMapDefinition(def);
    if (problems.length) fail(`${id}: invalid map: ${problems.join('; ')}`);
    const fair = analyzeMapFairness(def);
    if (fair.problems.length) fail(`${id}: unfair map: ${fair.problems.join('; ')}`);
  }
}

function checkTheatres(): void {
  for (const id of THEATRE_MAP_IDS) {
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

export function checkMaps(): void {
  checkCatalogAndData();
  checkTheatres();
  for (const id of THEATRE_MAP_IDS) checkFiveNationStart(id);
  console.log('maps: PASS (catalog == data, reachability, fairness, naval access, 5-nation starts)');
}
