/** The lists beside the chair's cards in World Crisis: the ring of a row. */
import { CHAIR_AIR, CHAIR_NAVY, CHAIR_PRESIDENT, FLIGHT_KINDS, getTheatre, matchConfigFor } from '@/config/theatre';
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
function sit(chairs: number, wide = true) {
  const sim = new Simulation(matchConfigFor({ def, matchId: 'LISTS', matchSeed: 129, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[0].countryId, chairs }] }));
  // From the first tick on the side knows where the enemy's bases are.
  sim.step([]);
  for (const e of sim.state.entities) if (e.naval) (e as { load?: number[] }).load = FLIGHT_KINDS.map(() => 4);
  const desk = new CrisisDesk({ sim, seatId: 'me', issue: () => true, notice: () => {}, refuse: () => {}, place: () => {}, look: () => ({ x: 100, y: 100 }), goTo: () => {}, remove: () => {}, cue: () => {}, listBeside: () => wide });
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

// A weapon that waits for its target brings the list of targets, and what was there comes back.
{
  const desk = sit(CHAIR_NAVY);
  const shown = () => desk.openPanel;
  desk.press('cruise_strike');
  check(desk.armedCard && shown() === 'targets', `the Navy chooses a target beside the list "${shown()}"`);
  const first = desk.hud()!.panel!.rows[0];
  check(first?.figure, 'the first target is in reach of the ships');
  desk.press('cruise_strike');
  check(!desk.armedCard && shown() === null, `nothing was open before, and "${shown()}" is now`);
  desk.setPanel('lanes');
  desk.press('cruise_strike');
  desk.pressRow(first.at, first.ids, false);
  check(!desk.armedCard && shown() === 'lanes', `the lanes are back once the missiles are sent: "${shown()}"`);
  desk.press('cruise_strike');
  desk.setPanel(null);
  desk.disarm();
  check(shown() === null, 'a list he closed himself stays closed');
  desk.press('cruise_strike');
  desk.run({ do: 'panel', panel: 'stores' });
  check(shown() === 'stores', `another list he asked for opens: "${shown()}"`);
  desk.press('mines');
  check(desk.openPanel === 'stores', 'what is no attack leaves the lists alone');
  const phone = sit(CHAIR_NAVY, false);
  phone.press('cruise_strike');
  check(phone.armedCard && phone.openPanel === null, 'a phone keeps its map clear');
}
console.log(`crisis lists: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
