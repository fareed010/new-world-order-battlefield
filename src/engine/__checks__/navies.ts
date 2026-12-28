/**
 * The war at sea (globe loop 62, SIM_VERSION 86; MatchConfig.navies, ai/Navy.ts):
 * - on the maps where the sea matters AI nations build a Naval Yard and warships, the fleet hits the enemy, and troops
 *   come ashore from a transport on the enemy's coast;
 * - an inland map, a Recruit and a match without the setting see no ship, and without it ships keep their old figures;
 * - two sims with their own AIs agree on every tick, the AIs' private state included.
 */

import { AI_LANDING_SEARCH_TILES, AI_NAVAL_MAPS, type AIDifficulty } from '@/config/ai';
import { OLD_MATCH_RULES, getCountryTechTree } from '@/config/countries';
import { TICK_RATE_HZ, compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S } from '../types';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: navies: ${msg}`);
  process.exit(1);
}

const MINUTE = TICK_RATE_HZ * 60;
const COUNTRIES = ['united_kingdom', 'usa', 'china'];

class Match {
  readonly sim: Simulation;
  private readonly ais: AIController[];
  /** Units aboard a transport after the last tick, and those that have stepped ashore near an enemy base. */
  private riding = new Set<number>();
  landed = 0;
  /** Shots by warships at anything hostile. */
  shots = 0;

  constructor(mapId: string, nations: number, level: AIDifficulty, navies: boolean) {
    const config: MatchConfig = {
      matchId: 'NAVIES',
      matchSeed: 1,
      tickRateHz: TICK_RATE_HZ,
      inputDelayTicks: 1,
      mapId,
      players: COUNTRIES.slice(0, nations).map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
      ...(navies ? { navies: true } : {}),
    };
    this.sim = new Simulation(config);
    this.ais = config.players.map((p) => new AIController(this.sim, p.id, level, new Set()));
  }

  step(): void {
    const { sim } = this;
    sim.step(this.ais.flatMap((ai) => ai.update().map((c, seq) => ({ ...c, playerId: ai.playerId, tick: sim.tick + 1, seq }) as GameCommand)).sort(compareCommands));
    const riding = new Set<number>();
    for (const e of sim.state.entities) {
      if (e.transportId !== null) riding.add(e.id);
      else if (e.hp > 0 && this.riding.has(e.id) && this.nearEnemyBase(e.ownerId, e.x / S, e.y / S)) this.landed++;
      if (e.naval && e.lastFireTick === sim.tick) this.shots++;
    }
    this.riding = riding;
  }

  private nearEnemyBase(owner: string, x: number, y: number): boolean {
    const reach = AI_LANDING_SEARCH_TILES + 3;
    return this.sim.state.players.some((p) => p.id !== owner && Math.max(Math.abs(p.spawn.x - x), Math.abs(p.spawn.y - y)) <= reach);
  }

  afloat(): number {
    return this.sim.state.entities.filter((e) => e.naval || e.typeId === 'naval_yard').length;
  }

  digests(): string {
    return this.ais.map((ai) => ai.stateDigest()).join();
  }
}

export function checkNavies(): void {
  const seen: string[] = [];
  for (const mapId of AI_NAVAL_MAPS) {
    const match = new Match(mapId, 3, 'normal', true);
    while (match.sim.tick < MINUTE * 10 && match.sim.state.phase === 'running' && !(match.shots > 0 && match.landed > 0)) match.step();
    assert(match.shots > 0, `${mapId}: no warship fired a shot`);
    assert(match.landed > 0, `${mapId}: nobody landed on an enemy coast`);
    seen.push(`${mapId} ${(match.sim.tick / MINUTE).toFixed(1)} min`);
  }

  for (const [mapId, level, navies] of [['deu', 'normal', true], ['jpn', 'easy', true], ['jpn', 'normal', false]] as const) {
    const match = new Match(mapId, 2, level, navies);
    while (match.sim.tick < MINUTE * 5) {
      match.step();
      if (match.sim.tick % 100 === 0) assert(match.afloat() === 0, `${mapId}, ${level}, navies ${navies}: a ship or Naval Yard at tick ${match.sim.tick}`);
    }
  }
  for (const navies of [false, true]) {
    const { techTree } = new Match('jpn', 2, 'normal', navies).sim.getPlayer('n-0');
    const old = getCountryTechTree('united_kingdom', null, OLD_MATCH_RULES).units;
    assert(JSON.stringify(techTree.units) === JSON.stringify(old) === !navies, `ships ${navies ? 'keep' : 'lose'} their old figures ${navies ? 'with' : 'without'} the setting`);
    assert(techTree.units.rifleman.cost === old.rifleman.cost, 'the war at sea changes a land unit');
  }

  const [a, b] = [0, 1].map(() => new Match('gbr', 2, 'hard', true));
  while (a.sim.tick < MINUTE * 6 && a.sim.state.phase === 'running') {
    a.step();
    b.step();
    if (a.sim.tick % 100 === 0) assert(a.sim.checksum() === b.sim.checksum() && a.digests() === b.digests(), `the sims part at tick ${a.sim.tick}`);
  }
  console.log(`navies: warships fire and troops land by: ${seen.join(', ')}`);
}
