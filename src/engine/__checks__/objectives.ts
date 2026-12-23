/**
 * Goals (globe loop 79, SIM_VERSION 87; src/engine/objective.ts):
 * - a goal wins for its nation and allies only, the moment it is met and not a tick before;
 * - hold counts only while enough buildings are held, an ally's included, and goes on where it stopped;
 * - destroy counts every rival's building of the role, and a defeated nation wins nothing;
 * - a goal for nobody, or without a clock, is ignored, and a match with a goal hashes its progress.
 */
import type { MatchConfig, MatchObjective } from '@/shared/types';
import { Simulation } from '../Simulation';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: objectives: ${msg}`);
  process.exit(1);
}

const COUNTRIES = ['usa', 'russia', 'china'] as const;
function match(objective: MatchObjective | undefined, blocs?: string[]): Simulation {
  const config: MatchConfig = {
    matchId: 'GOALS',
    matchSeed: 7,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'deu',
    players: COUNTRIES.map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId, ...(blocs ? { blocId: blocs[i] } : {}) })) as MatchConfig['players'],
    ...(blocs ? { diplomacy: 'locked' } : {}),
    ...(objective ? { objective } : {}),
  };
  return new Simulation(config);
}
const run = (sim: Simulation, ticks: number) => {
  for (let i = 0; i < ticks; i++) sim.step([]);
};
const yardOf = (sim: Simulation, id: string) => sim.state.entities.find((e) => e.ownerId === id && e.kind === 'structure')!;
const over = (sim: Simulation) => sim.state.phase === 'finished';

export function checkObjectives(): void {
  {
    const sim = match({ nationId: 'n-0', kind: 'survive', ticks: 200 });
    run(sim, 199);
    assert(!over(sim), 'survive: won a tick early');
    run(sim, 1);
    assert(over(sim) && sim.state.winnerId === 'n-0' && sim.state.winnerMask === 1, 'survive: not won in time');
  }
  {
    const sim = match({ nationId: 'n-0', kind: 'survive', ticks: 200 });
    for (const e of sim.state.entities) if (e.ownerId === 'n-0') e.hp = 0;
    run(sim, 300);
    assert(!over(sim) && sim.getPlayer('n-0').defeated, 'survive: a defeated nation won, or ended the match');
  }
  {
    const sim = match({ nationId: 'n-0', kind: 'hold', structureId: 'border_checkpoint', count: 2, ticks: 100 }, ['a', 'a', 'b']);
    const [a, b] = sim.state.entities.filter((e) => e.typeId === 'border_checkpoint');
    a.ownerId = 'n-0';
    run(sim, 50);
    const { ticks, count } = sim.objectiveStatus!;
    assert(ticks === 0 && count === 1, 'hold: one of two is enough');
    b.ownerId = 'n-1';
    run(sim, 60);
    b.ownerId = 'n-2';
    run(sim, 50);
    const served = sim.objectiveStatus?.ticks;
    assert(!over(sim) && served === 60, `hold: ${served} ticks after 60 held`);
    b.ownerId = 'n-0';
    run(sim, 40);
    assert(over(sim) && sim.state.winnerMask === 0b11, 'hold: the alliance did not win');
  }
  {
    const sim = match({ nationId: 'n-0', kind: 'destroy', role: 'construction' });
    run(sim, 1);
    assert(sim.objectiveStatus?.count === 2, 'destroy: both rivals have a yard');
    yardOf(sim, 'n-1').hp = 0;
    run(sim, 2);
    assert(!over(sim), 'destroy: won with a yard left');
    yardOf(sim, 'n-2').hp = 0;
    run(sim, 2);
    assert(over(sim) && sim.state.winnerId === 'n-0' && !sim.getPlayer('n-2').defeated, 'destroy: the last yard did not decide it');
  }
  {
    const plain = match(undefined);
    const ignored = [match({ nationId: 'nobody', kind: 'survive', ticks: 5 }), match({ nationId: 'n-0', kind: 'survive', ticks: 0 })];
    const goal = match({ nationId: 'n-0', kind: 'survive', ticks: 5000 });
    for (const sim of [plain, goal, ...ignored]) run(sim, 100);
    const hash = (sim: Simulation) => sim.stateHashParts().join();
    assert(ignored.every((sim) => sim.objectiveStatus === null && hash(sim) === hash(plain)), 'a goal that means nothing changes the match');
    assert(hash(goal) !== hash(plain), 'the progress of a goal is not hashed');
  }
  console.log('objectives: PASS (survive, hold, destroy, ignored goals)');
}
