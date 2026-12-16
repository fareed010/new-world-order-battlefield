/**
 * Remnant surrender (playtest 5, SIM_VERSION 31): a nation that has lost every own structure and its
 * MCV can never build again; it surrenders REMNANT_SURRENDER_TICKS later, its last units removed,
 * so razing the enemy base ends a 1v1 within 45 s instead of a minutes-long hunt for stragglers.
 * - the timer starts the tick the base is gone and is hashed from then on ('players' part);
 * - armed units alone keep the nation alive only until the timer runs out;
 * - an MCV (it can rebuild) no longer keeps the nation alive forever (SIM_VERSION 33, playtest 5: an
 *   idle MCV held a lost 1v1 open for 7+ minutes): the timer runs MCV_SURRENDER_TICKS instead.
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { MCV_SURRENDER_TICKS, MCV_UNIT_ID, REMNANT_SURRENDER_TICKS } from '../constants';
import type { Entity } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: remnants: ${msg}`);
  process.exit(1);
}

function make(): { sim: Simulation; step: () => void } {
  const config: MatchConfig = {
    matchId: 'REMNANTS',
    matchSeed: 31,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  const sim = new Simulation(config);
  const step = () => sim.step([] as GameCommand[]);
  step();
  return { sim, step };
}

/** Razes n-1's structures (and its MCV unless keepMcv); keeps one armed unit. */
function raze(sim: Simulation, keepMcv: boolean): void {
  let armed = false;
  for (const e of sim.state.entities as Entity[]) {
    if (e.ownerId !== 'n-1' || e.hp <= 0) continue;
    if (e.kind === 'structure') e.hp = 0;
    else if (e.typeId === MCV_UNIT_ID) {
      if (!keepMcv) e.hp = 0;
    } else if (sim.isKeyEntity(e)) armed = true;
  }
  if (!armed) fail('scenario: n-1 has no armed starting unit');
}

export function checkRemnants(): void {
  const { sim, step } = make();
  const p1 = sim.state.players[1];
  if (p1.baseLostAtTick !== -1) fail('a nation with a base has no surrender timer');
  const before = sim.stateHashParts()[1];
  raze(sim, false);
  step();
  const lostAt = p1.baseLostAtTick;
  if (lostAt !== sim.tick) fail(`timer starts the tick the base is gone (${lostAt} vs ${sim.tick})`);
  if (p1.defeated) fail('armed units keep the nation alive during the grace');
  if (sim.stateHashParts()[1] === before) fail('the surrender timer is not in the players hash');
  while (sim.tick < lostAt + REMNANT_SURRENDER_TICKS - 1) step();
  if (p1.defeated || sim.state.phase !== 'running') fail('surrendered before the grace ran out');
  const aliveUnits = sim.state.entities.filter((e) => e.ownerId === 'n-1' && e.kind === 'unit' && e.hp > 0).length;
  const lostBefore = p1.unitsLost;
  step();
  if (!p1.defeated) fail(`not surrendered at baseLostAtTick + ${REMNANT_SURRENDER_TICKS}`);
  step();
  if (sim.state.entities.some((e) => e.ownerId === 'n-1' && e.kind === 'unit' && e.hp > 0)) fail('remnant units left after surrender');
  // SIM_VERSION 50 (playtest 8): the units removed with the surrender count as lost.
  if (aliveUnits === 0 || p1.unitsLost !== lostBefore + aliveUnits) fail(`units removed at surrender count as lost (${p1.unitsLost} vs ${lostBefore} + ${aliveUnits})`);
  const end = sim.state as { phase: string; winnerId: string | null };
  if (end.phase !== 'finished' || end.winnerId !== 'n-0') fail(`1v1 not won by n-0 (${end.phase}, ${end.winnerId})`);

  // An MCV can still rebuild: the longer deploy-or-surrender clock, not forever.
  const b = make();
  const q1 = b.sim.state.players[1];
  const hasMcv = b.sim.state.entities.some((e) => e.ownerId === 'n-1' && e.typeId === MCV_UNIT_ID && e.hp > 0);
  raze(b.sim, true);
  b.step();
  if (!hasMcv) fail('scenario: n-1 has no starting MCV');
  const mcvLostAt = q1.baseLostAtTick;
  if (mcvLostAt !== b.sim.tick) fail(`with an MCV the timer still starts when the last structure falls (${mcvLostAt} vs ${b.sim.tick})`);
  const at = b.sim.surrenderAt(q1);
  if (!at.hasMcv || at.tick !== mcvLostAt + MCV_SURRENDER_TICKS) fail(`surrenderAt reports the MCV clock (${JSON.stringify(at)})`);
  while (b.sim.tick < mcvLostAt + REMNANT_SURRENDER_TICKS + 1) b.step();
  if (q1.defeated) fail('an MCV gets more than the 45 s remnant grace to deploy');
  while (b.sim.tick < mcvLostAt + MCV_SURRENDER_TICKS - 1) b.step();
  if (q1.defeated) fail('surrendered before the MCV grace ran out');
  b.step();
  if (!q1.defeated) fail(`an idle MCV does not keep a lost nation alive past ${MCV_SURRENDER_TICKS} ticks`);
  b.step();
  const endB = b.sim.state as { phase: string; winnerId: string | null };
  if (endB.phase !== 'finished' || endB.winnerId !== 'n-0') fail(`MCV-only 1v1 not won by n-0 (${endB.phase}, ${endB.winnerId})`);
  console.log(
    `remnants: base razed -> surrender after ${REMNANT_SURRENDER_TICKS} ticks, units removed, 1v1 won; an idle MCV surrenders after ${MCV_SURRENDER_TICKS}`,
  );
}
