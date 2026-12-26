/** The line round what an armed weapon reaches: on it the nearest launcher is exactly its range away, and none of it lies off the map. */
import { CHAIR_AIR, FLIGHTS, FLIGHT_KINDS, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation } from '@/engine';
import { reachLines } from '../preview';
import { crisisFor, distance, launchers, middleOf, readyOn } from '../view';

let passed = 0;
let failed = 0;
const check = (ok: boolean, what: string) => {
  if (ok) passed++;
  else {
    failed++;
    console.log(`  FAIL ${what}`);
  }
};

const def = getTheatre('gulf')!;
for (const side of [0, 1] as const) {
  const people = [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: CHAIR_AIR }];
  const sim = new Simulation(matchConfigFor({ def, matchId: 'REACH', matchSeed: 5, tickRateHz: 20, inputDelayTicks: 1, people }));
  const c = crisisFor(sim, 'me', CHAIR_AIR, { x: 10, y: 10 })!;
  let drawn = 0;
  for (const kind of FLIGHT_KINDS) {
    const range = FLIGHTS[kind].rangeTiles;
    const points = reachLines(c, kind).flat();
    const from = launchers(c, kind).filter((e) => readyOn(e, kind) > 0).map(middleOf);
    drawn += points.length;
    if (!range || !from.length) check(points.length === 0, `${kind} has a line without a limit or a launcher`);
    check(points.every((p) => Math.abs(Math.min(...from.map((f) => distance(f, p))) - range) < 0.02), `${kind}: the line of side ${side} is not where the reach ends`);
    check(points.every((p) => p.x >= 0 && p.y >= 0 && p.x <= sim.state.width && p.y <= sim.state.height), `${kind}: the line leaves the map`);
  }
  check(drawn > 0, `side ${side} sees no reach at all`);
}
console.log(`crisis reach: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
