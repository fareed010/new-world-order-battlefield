/** World Crisis: what each chair decides again and again (docs/theatre-design.md, sections 8 and 12), on the proving ground. */
import { CHAIR_GROUND, MAX_UNITS_PER_SIDE, chairIndex } from '@/config/theatre';
import type { Entity } from '../types';
import { Desk } from './theatreStates';

const IRAN = 'n-iran';

function check(ok: unknown, what: string): asserts ok {
  if (ok) return;
  console.error(`FAIL: theatreChairs: ${what}`);
  process.exit(1);
}

/** Orders beyond the limit are refused when they are given, not left waiting in a queue for ever. */
function checkUnitLimit(): void {
  const d = new Desk();
  const army = d.site('army_main');
  const queued = () => d.sim.state.entities.reduce((n, e) => n + (e.ownerId === IRAN ? e.productionQueue.length : 0), 0);
  d.s.sides[1].purses[chairIndex(CHAIR_GROUND)] = 0;
  const free = MAX_UNITS_PER_SIDE - d.sim.unitsOf(IRAN);
  check(free > 10 && d.sim.unitRoom(IRAN, 'rifleman') === free && d.sim.unitRoom(IRAN, 'landing_group') === Math.floor(free / 6), 'a transport counts with those it brings');
  const spare = d.sim.state.entities.filter((e) => e.kind === 'unit' && e.ownerId === IRAN)[0];
  for (let i = 0; i < free - 2; i++) (d.sim.state.entities as Entity[]).push({ ...spare, id: 90_000 + i });
  const crowd = () => d.sim.unitRoom(IRAN, 'heavy_tank');
  check(crowd() === 2, `room for two more: ${crowd()}`);
  d.step([['iran', { type: 'BUILD_UNIT', producerId: army.id, unitTypeId: 'heavy_tank', count: 5 } as never]]);
  check(queued() === 2 && crowd() === 0, `what goes beyond the limit is dropped: ${queued()} queued`);
  d.step([['iran', { type: 'BUILD_UNIT', producerId: army.id, unitTypeId: 'rifleman', count: 1 } as never]]);
  check(queued() === 2, 'and nothing more is taken');
}

export function checkTheatreChairs(): void {
  checkUnitLimit();
  console.log('ok: theatreChairs: the limit on units');
}
