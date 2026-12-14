/**
 * Backlog M1.2 acceptance checks for the hostility abstraction (design (d)):
 * - with no alliances (every config today) the predicates reduce to plain id equality:
 *   isAllied(a,b) = a===b, isHostile(a,b) = a!==b, sharesVision(a,b) = a===b,
 *   including the neutral owner ('') which is never allied with a nation;
 * - (golden unchanged, i.e. the refactor is behaviour-preserving, is proven by checkGolden).
 */

import type { MatchConfig, PlayerId } from '@/shared/types';
import { Simulation } from '../Simulation';
import { NEUTRAL_OWNER_ID } from '../constants';

function fail(msg: string): never {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

export function checkHostility(): void {
  const config: MatchConfig = {
    matchId: 'HOSTILITY',
    matchSeed: 42,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'p-a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'p-b', name: 'B', slot: 1, countryId: 'germany' },
      { id: 'p-c', name: 'C', slot: 2, countryId: 'australia' },
    ],
  };
  const sim = new Simulation(config);
  const ids: PlayerId[] = [...sim.state.players.map((p) => p.id), NEUTRAL_OWNER_ID, 'unknown-id'];
  if (sim.state.players.length !== 3) fail('hostility: expected 3 nations');
  let pairs = 0;
  for (const a of ids) {
    for (const b of ids) {
      const same = a === b;
      if (sim.isAllied(a, b) !== same) fail(`hostility: isAllied(${a},${b}) should be ${same}`);
      if (sim.isHostile(a, b) !== !same) fail(`hostility: isHostile(${a},${b}) should be ${!same}`);
      if (sim.sharesVision(a, b) !== same) fail(`hostility: sharesVision(${a},${b}) should be ${same}`);
      pairs++;
    }
  }
  // Fog stays per nation: after some ticks no nation sees exactly another nation's array.
  for (let t = 0; t < 40; t++) sim.step([]);
  const vis = sim.state.players.map((p) => sim.getVisibility(p.id));
  for (let i = 0; i < vis.length; i++) {
    for (let j = i + 1; j < vis.length; j++) {
      let diff = false;
      for (let k = 0; k < vis[i].length && !diff; k++) diff = vis[i][k] !== vis[j][k];
      if (!diff) fail('hostility: two nations share an identical visibility map without an alliance');
    }
  }
  console.log(`hostility: ${pairs} predicate pairs = id equality; fog per nation`);
}
