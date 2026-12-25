/**
 * The steadier war (globe loop 77, SIM_VERSION 88; MatchConfig.steadyWar, STEADY_AI_DIFFICULTIES):
 * - Recruit makes one big attack, which arrives together about nine minutes in, and a player who only follows the
 *   taught opening with six units at home lives through it with the Construction Yard standing (all settings of a new match);
 * - a harvester earns less than before, and exactly as before without the setting;
 * - two sims with their own AIs agree, the AIs' private state included;
 * - every level holds its superweapon as long as the older table says, which the HUD reads.
 * The size of the steps between the levels is a report: npm run balance -- --versus=medium,normal
 */

import { AI_DIFFICULTIES, STEADY_AI_DIFFICULTIES, type AIDifficulty, type DifficultyProfile } from '@/config/ai';
import { TICK_RATE_HZ, compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S } from '../types';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: steadyWar: ${msg}`);
  process.exit(1);
}

const MINUTE = TICK_RATE_HZ * 60;
/** Tiles from the player's start that count as at the gates. */
const GATES_TILES = 14;

/** A newcomer: the taught opening, a decision every eight seconds, six units at home, no attack of their own. */
const NEWCOMER: DifficultyProfile = {
  ...AI_DIFFICULTIES.easy,
  thinkIntervalTicks: 160,
  firstAttackTick: MINUTE * 1000,
  maxRaids: 0,
  eventSquad: 0,
  maxArmy: 6,
  capArmyAtWave: false,
  heavyArmorFromTick: 0,
  buildOrder: ['power_plant', 'refinery', 'barracks', 'gun_turret', 'power_plant', 'war_factory', 'gun_turret', 'radar'],
};

class Match {
  readonly sim: Simulation;
  private readonly ais: AIController[];

  constructor(countryId: string, steadyWar: boolean, newMatch = false) {
    const config: MatchConfig = {
      matchId: 'STEADY',
      matchSeed: 1,
      tickRateHz: TICK_RATE_HZ,
      inputDelayTicks: 1,
      mapId: 'random',
      players: [0, 1].map((i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
      airlift: true,
      raids: true,
      ...(steadyWar ? { steadyWar: true } : {}),
      ...(newMatch ? { longGuns: true, spacing: true, lastingOre: true, bigFights: true, finalRules: true } : {}),
    };
    this.sim = new Simulation(config);
    const newcomer = new AIController(this.sim, 'n-0', 'easy');
    Object.assign(newcomer, { profile: NEWCOMER, buildOrder: NEWCOMER.buildOrder });
    this.ais = [newcomer, new AIController(this.sim, 'n-1', 'easy', new Set(['n-0']))];
  }

  step(): void {
    this.sim.step(this.ais.flatMap((ai) => ai.update().map((c, seq) => ({ ...c, playerId: ai.playerId, tick: this.sim.tick + 1, seq }) as GameCommand)).sort(compareCommands));
  }

  digest(): string {
    return `${this.sim.checksum()} ${this.ais.map((ai) => ai.stateDigest()).join()}`;
  }

  atTheGates(): number {
    const home = this.sim.getPlayer('n-0').spawn;
    return this.sim.state.entities.filter((e) => e.kind === 'unit' && e.ownerId === 'n-1' && e.hp > 0 && Math.max(Math.abs(e.x / S - home.x), Math.abs(e.y / S - home.y)) <= GATES_TILES).length;
  }

  yardStands(): boolean {
    return this.sim.state.entities.some((e) => e.kind === 'structure' && e.ownerId === 'n-0' && e.typeId === 'construction_yard' && e.hp > 0);
  }
}

export function checkSteadyWar(): void {
  for (const id of Object.keys(AI_DIFFICULTIES) as AIDifficulty[]) {
    assert(STEADY_AI_DIFFICULTIES[id].superweaponFromTick === AI_DIFFICULTIES[id].superweaponFromTick, `${id}: the HUD reads superweaponFromTick from AI_DIFFICULTIES`);
  }

  const seen: string[] = [];
  for (const country of ['usa', 'russia', 'iran']) {
    const match = new Match(country, true, true);
    let most = 0;
    let at = 0;
    while (match.sim.tick < MINUTE * 12) {
      match.step();
      if (match.sim.tick % 20) continue;
      const n = match.atTheGates();
      if (n > most) [most, at] = [n, match.sim.tick];
    }
    assert(most >= 7, `${country}: at most ${most} Recruit units came at once in 12 minutes: no real attack`);
    assert(at >= MINUTE * 7 && at <= MINUTE * 11, `${country}: the big attack came at ${(at / MINUTE).toFixed(1)} min`);
    assert(match.yardStands(), `${country}: a newcomer lost the Construction Yard to Recruit`);
    seen.push(`${most} at ${(at / MINUTE).toFixed(1)} min`);
  }

  const [a, b, old] = [new Match('usa', true), new Match('usa', true), new Match('usa', false)];
  for (let i = 0; i < MINUTE * 9; i++) {
    for (const match of [a, b, old]) match.step();
    if (i % 200 === 0) assert(a.digest() === b.digest(), `two sims differ at tick ${a.sim.tick}`);
  }
  const [now, before] = [a, old].map((match) => match.sim.getPlayer('n-0').creditsHarvested);
  assert(now * 10 < before * 9 && now * 2 > before, `a newcomer harvested ${now} in 9 minutes, ${before} without the setting`);
  console.log(`steadyWar: Recruit's big attack: ${seen.join(', ')}; harvest in 9 minutes ${before} -> ${now}`);
}
