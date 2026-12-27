/** The lists beside the chair's cards in World Crisis: the ring of a row. */
import { CHAIR_AIR, CHAIR_NAVY, CHAIR_PRESIDENT, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation } from '@/engine';
import { CrisisDesk } from '../desk';

let passed = 0;
let failed = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else {
    failed++;
    console.error(`  FAIL ${what}`);
  }
}

const def = getTheatre('gulf');
function sit(chairs: number) {
  const sim = new Simulation(matchConfigFor({ def, matchId: 'LISTS', matchSeed: 129, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[0].countryId, chairs }] }));
  const desk = new CrisisDesk({ sim, seatId: 'me', issue: () => true, notice: () => {}, refuse: () => {}, place: () => {}, look: () => ({ x: 100, y: 100 }), goTo: () => {}, remove: () => {}, cue: () => {} });
  return desk;
}

// The ring goes with its row.
{
  const desk = sit(CHAIR_AIR | CHAIR_NAVY);
  desk.setPanel('targets');
  const row = desk.hud()!.panel!.rows[2];
  desk.light(row);
  check(desk.litPlace?.x === row.at?.x, 'the row under the pointer has its ring');
  desk.setPanel('stores');
  desk.hud();
  check(desk.litPlace === null, 'the ring stays on the map when another list opens');
  desk.setPanel('targets');
  desk.hud();
  check(desk.litPlace === null, 'the ring is back though the pointer is not');
  desk.light(desk.hud()!.panel!.rows[1]);
  desk.setChair(desk.chair === CHAIR_AIR ? CHAIR_NAVY : CHAIR_AIR);
  desk.hud();
  check(desk.litPlace === null, 'the ring stays when the chair changes');
}

// The cabinet counts people, not their chairs.
{
  const desk = sit(CHAIR_PRESIDENT | CHAIR_NAVY);
  desk.setChair(CHAIR_PRESIDENT);
  const hud = desk.hud()!;
  const card = hud.cards.find((c) => c.id === 'cabinet')?.line;
  check(hud.people === 1 && card === '1 person, 6 bots', `alone in two chairs: ${hud.people}, "${card}"`);
}
console.log(`crisis lists: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
