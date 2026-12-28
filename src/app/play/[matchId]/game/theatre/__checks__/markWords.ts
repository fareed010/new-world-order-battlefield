/** The plate of a mark on the war map: every own and every known enemy thing has a name and a health, and what the side does not know has none. */
import { CHAIR_AIR, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { isEntityVisibleTo } from '../../renderer';
import { MarkPlate } from '../../markPlate';
import { markWords } from '../markWords';
import { crisisFor, middleOf } from '../view';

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
for (const side of [0, 1] as const) {
  const sim = new Simulation(matchConfigFor({ def, matchId: 'PLATE', matchSeed: 77, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: CHAIR_AIR }] }));
  const bots = LocalAIDriver.forSim(sim)!;
  let hidden = 0;
  let stale = 0;
  for (let t = 1; t <= 4_800; t++) {
    sim.step(bots.merge(t, []));
    bots.afterStep(t);
    if (t % 600) continue;
    const c = crisisFor(sim, 'me', CHAIR_AIR, { x: 0, y: 0 })!;
    const vis = sim.getVisibility(c.nationId)!;
    const said = (ids: number[]) => markWords(c, ids);
    for (const e of c.own) {
      const w = said([e.id]);
      check(w && w.title.length > 3 && /^Ours/.test(w.line) && /undamaged|% left|out of action/.test(w.line) && !/undefined|NaN/.test(w.title + w.line), `own ${e.typeId}: ${JSON.stringify(w)}`);
    }
    for (const q of c.view.contacts) {
      const w = said([q.id]);
      check(w && /^Enemy/.test(w.line) && !/undefined|NaN|_/.test(w.title + w.line), `contact ${q.typeId}: ${JSON.stringify(w)}`);
      const e = sim.getEntity(q.id);
      if (!e || !w || isEntityVisibleTo(sim, vis, c.nationId, e)) continue;
      // Its real health is not told while nobody looks.
      const real = Math.round((e.hp * 100) / e.maxHp);
      if (real === q.hpPct || Math.abs(real - q.hpPct) < 6) continue;
      stale++;
      check(!w.line.includes(`${real}%`), `${w.title} is ${real}% now, last seen at ${q.hpPct}%, and the plate knows: ${w.line}`);
    }
    for (const e of sim.state.entities) {
      if (e.ownerId === c.nationId || e.hp <= 0 || isEntityVisibleTo(sim, vis, c.nationId, e) || c.view.contacts.some((q) => q.id === e.id)) continue;
      hidden++;
      check(said([e.id]) === null, `${e.typeId} of ${e.ownerId || 'nobody'} is hidden and has a plate: ${said([e.id])?.title}`);
    }
    const ships = c.own.filter((e) => e.naval).map((e) => e.id);
    if (ships.length > 1) check(/^Our fleet /.test(said(ships)!.title) && /^\d+ /.test(said(ships)!.line), `several ships: ${JSON.stringify(said(ships))}`);
    if (t === 600) {
      const [a, b] = c.own.filter((e) => e.kind === 'structure');
      const mark = (e: typeof a) => ({ ...middleOf(e), ids: [e.id] });
      const plate = new MarkPlate();
      check(plate.tap(c, mark(a), 0) && !plate.tap(c, mark(a), 900), 'the first tap asks, the second goes there');
      check(plate.tap(c, mark(a), 2_000) && plate.tap(c, mark(b), 2_500), 'a tap on another mark asks again');
      check(plate.tap(c, mark(b), 90_000) && !plate.tap(c, null, 90_100), 'an old answer is forgotten, and bare ground is no question');
    }
  }
  check(hidden > 20, `side ${side}: only ${hidden} hidden things were looked at`);
  console.log(`  ${def.sides[side].countryId}: ${hidden} hidden, ${stale} with news the side has not got`);
}
console.log(`mark plates: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
