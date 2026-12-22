/**
 * Early raids (globe loop 46, SIM_VERSION 84; MatchConfig.raids, AIController.sendRaid):
 * - a player who does nothing meets an enemy about three minutes in, on the world map too, where four AIs once
 *   fought each other for eight minutes and nobody crossed to the USA;
 * - that first raid is one nation's, and no bigger than its level sends (a newcomer's starting units meet two);
 * - absent setting: nobody comes that early (golden.ts holds the rest);
 * - two sims with their own AIs agree on every tick, the AIs' private state included.
 */

import { AI_DIFFICULTIES, type AIDifficulty } from '@/config/ai';
import { TICK_RATE_HZ, compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S } from '../types';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: raids: ${msg}`);
  process.exit(1);
}

const MINUTE = TICK_RATE_HZ * 60;
const COUNTRIES = ['usa', 'china', 'russia', 'united_kingdom', 'iran'];
/** Tiles from the player's start within which an enemy unit has come to visit. */
const VISIT_TILES = 14;

class Match {
  readonly sim: Simulation;
  private readonly ais: AIController[];

  /** Nation n-0 is a player who does nothing. */
  constructor(mapId: string, nations: number, difficulty: AIDifficulty, raids: boolean) {
    const config: MatchConfig = {
      matchId: 'RAIDS',
      matchSeed: 1,
      tickRateHz: TICK_RATE_HZ,
      inputDelayTicks: 1,
      mapId,
      players: COUNTRIES.slice(0, nations).map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
      airlift: true,
      ...(raids ? { raids: true } : {}),
    };
    this.sim = new Simulation(config);
    this.ais = config.players.slice(1).map((p) => new AIController(this.sim, p.id, difficulty, new Set(['n-0'])));
  }

  step(): void {
    this.sim.step(this.ais.flatMap((ai) => ai.update().map((c, seq) => ({ ...c, playerId: ai.playerId, tick: this.sim.tick + 1, seq }) as GameCommand)).sort(compareCommands));
  }

  digests(): string {
    return this.ais.map((ai) => ai.stateDigest()).join();
  }

  visitors(): string[] {
    const home = this.sim.getPlayer('n-0').spawn;
    return this.sim.state.entities
      .filter((e) => e.kind === 'unit' && e.hp > 0 && this.sim.isHostile('n-0', e.ownerId) && this.sim.findPlayer(e.ownerId))
      .filter((e) => Math.max(Math.abs(e.x / S - home.x), Math.abs(e.y / S - home.y)) <= VISIT_TILES)
      .map((e) => e.ownerId);
  }
}

export function checkRaids(): void {
  const met: string[] = [];
  for (const [mapId, nations, difficulty] of [['world', 5, 'easy'], ['world', 5, 'normal'], ['deu', 2, 'easy']] as const) {
    const what = `${mapId}, ${nations} nations, ${difficulty}`;
    const match = new Match(mapId, nations, difficulty, true);
    let first = -1;
    // Up to the first attack waves: whoever comes before them is a raid.
    while (match.sim.tick < MINUTE * 4) {
      match.step();
      const here = match.visitors();
      if (here.length && first < 0) first = match.sim.tick;
      assert(new Set(here).size <= 1, `${what}: ${[...new Set(here)].join(' and ')} raid the player at once`);
      assert(here.length <= AI_DIFFICULTIES[difficulty].raidUnits, `${what}: ${here.length} raiders`);
    }
    assert(first >= MINUTE * 2 && first <= MINUTE * 3.75, `${what}: the player met somebody at ${first < 0 ? 'no time' : `minute ${(first / MINUTE).toFixed(2)}`}`);
    met.push(`${what} ${(first / MINUTE).toFixed(1)} min`);
  }

  const off = new Match('deu', 2, 'easy', false);
  while (off.sim.tick < MINUTE * 4) {
    off.step();
    assert(off.visitors().length === 0, `a raid without the setting at tick ${off.sim.tick}`);
  }

  const [a, b] = [0, 1].map(() => new Match('deu', 4, 'normal', true));
  while (a.sim.tick < MINUTE * 5) {
    a.step();
    b.step();
    if (a.sim.tick % 100 === 0) assert(a.sim.checksum() === b.sim.checksum() && a.digests() === b.digests(), `the sims part at tick ${a.sim.tick}`);
  }
  console.log(`raids: a player who waits meets an enemy: ${met.join(', ')}`);
}
