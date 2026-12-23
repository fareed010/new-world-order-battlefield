/**
 * Money that means something (globe loop 94, SIM_VERSION 91; MatchConfig.lastingOre, LASTING_AI_DIFFICULTIES):
 * - every start in use has the same amount of ore near it, on the tiles that had ore before; without the setting no
 *   tile changes;
 * - two Regulars spend what they earn and still have ore at home after twelve minutes, where they banked a fortune
 *   and dug out their fields without the setting;
 * - fresh units follow a wave that is out, and the next wave's worth stays at home;
 * - two sims with their own AIs agree, the AIs' private state included.
 */

import { TICK_RATE_HZ, compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { AIController } from '../ai/AIController';
import { HOME_ORE_LASTING, HOME_ORE_REACH_TILES } from '../constants';
import { Simulation } from '../Simulation';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: lastingOre: ${msg}`);
  process.exit(1);
}

const MINUTE = TICK_RATE_HZ * 60;
/** Two sims are compared for this long: the first waves are out and followed by then. */
const TWIN_TICKS = MINUTE * 8;

class Match {
  readonly sim: Simulation;
  readonly ais: AIController[];
  /** Most credits any nation had after the opening. */
  banked = 0;

  constructor(mapId: string, lastingOre: boolean, nations = 2) {
    const config: MatchConfig = {
      matchId: 'ORE',
      matchSeed: 1,
      tickRateHz: TICK_RATE_HZ,
      inputDelayTicks: 1,
      mapId,
      players: Array.from({ length: nations }, (_, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId: i % 2 ? 'russia' : 'usa' })),
      airlift: true,
      raids: true,
      steadyWar: true,
      longGuns: true,
      spacing: true,
      ...(lastingOre ? { lastingOre: true } : {}),
    };
    this.sim = new Simulation(config);
    this.ais = config.players.map((p) => new AIController(this.sim, p.id, 'medium', new Set()));
  }

  step(): void {
    this.sim.step(this.ais.flatMap((ai) => ai.update().map((c, seq) => ({ ...c, playerId: ai.playerId, tick: this.sim.tick + 1, seq }) as GameCommand)).sort(compareCommands));
    if (this.sim.tick > MINUTE * 4) for (const p of this.sim.state.players) this.banked = Math.max(this.banked, p.credits);
  }

  digest(): string {
    return `${this.sim.checksum()} ${this.ais.map((ai) => ai.stateDigest()).join()}`;
  }

  homeOre(): number[] {
    const { players, ore, width } = this.sim.state;
    return players.map(({ spawn }) => ore.reduce((n, amount, i) => {
      const x = i % width;
      return Math.max(Math.abs(x - spawn.x), Math.abs((i - x) / width - spawn.y)) <= HOME_ORE_REACH_TILES ? n + amount : n;
    }, 0));
  }
}

export function checkLastingOre(): void {
  for (const mapId of ['random', 'deu', 'usa', 'irn']) {
    const [rich, plain] = [new Match(mapId, true), new Match(mapId, false)];
    const amounts = rich.homeOre();
    assert(amounts.every((n) => n === HOME_ORE_LASTING), `${mapId}: ore near the starts is ${amounts.join()}, not ${HOME_ORE_LASTING} each`);
    const [a, b] = [rich.sim.state.ore, plain.sim.state.ore];
    assert(a.every((n, i) => n >= b[i] && (n > 0) === (b[i] > 0)), `${mapId}: ore was moved or taken away`);
  }

  const [now, twin, before] = [new Match('usa', true), new Match('usa', true), new Match('usa', false)];
  let followed = 0;
  for (let i = 0; i < MINUTE * 12; i++) {
    const last = (now.ais[0] as unknown as { lastReinforceTick: number }).lastReinforceTick;
    for (const match of [now, before]) match.step();
    if ((now.ais[0] as unknown as { lastReinforceTick: number }).lastReinforceTick !== last) followed++;
    if (i >= TWIN_TICKS) continue;
    twin.step();
    if (i % 200 === 0) assert(now.digest() === twin.digest(), `two sims differ at tick ${now.sim.tick}`);
    if (i === TWIN_TICKS - 1) assert(followed > 0, 'no units followed a wave while two sims were compared');
  }
  assert(Math.min(...now.homeOre()) > HOME_ORE_LASTING / 4, `home ore after 12 minutes: ${now.homeOre().join()}`);
  assert(now.banked * 3 < before.banked * 2, `a Regular banked ${now.banked}, ${before.banked} without the setting`);
  console.log(`lastingOre: most a Regular banked ${before.banked} -> ${now.banked}; home ore at 12 min ${before.homeOre().join()} -> ${now.homeOre().join()}; ${followed} groups followed a wave`);
}
