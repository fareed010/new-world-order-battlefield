/** While a chair only waits, its lit step names something free that helps now: what it says is so, the match takes it, and once taken it is not offered again. */
import { CHAIR_GROUND, CHAIR_ORDER, CHAIR_PRESIDENT, CHAIR_TITLES, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { meanwhile } from '../meanwhile';
import { nextStep } from '../nextStep';
import { crisisFor, distance } from '../view';

let passed = 0;
let failed = 0;
const check = (ok: unknown, what: string) => {
  if (ok) return void passed++;
  if (++failed <= 10) console.error(`  FAIL ${what}`);
};

const def = getTheatre('gulf');
let lit = 0;
const kinds: Record<string, number> = {};
for (const seed of [41, 42]) {
  const side = (seed % 2) as 0 | 1;
  const sim = new Simulation(matchConfigFor({ def, matchId: 'FREE', matchSeed: seed, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: CHAIR_PRESIDENT }] }));
  const bots = LocalAIDriver.forSim(sim)!;
  /** Where each chair looks: where its last step led it. */
  const eyes = new Map(CHAIR_ORDER.map((chair) => [chair, { x: 0, y: 0 }]));
  for (let tick = 1; tick <= 16_000 && !sim.theatreOutcome(); tick++) {
    sim.step(bots.merge(tick, []));
    bots.afterStep(tick);
    if (tick % 100) continue;
    for (const chair of CHAIR_ORDER) {
      const now = crisisFor(sim, 'me', chair, eyes.get(chair)!);
      const c = now && { ...now, roles: chair };
      const s = c && nextStep(c);
      if (!c || !s) continue;
      const free = meanwhile(c);
      if (!free) continue;
      if (s.text === free.text) lit++;
      const who = `seed ${seed}, tick ${tick}, ${CHAIR_TITLES[chair]}: "${free.text}"`;
      check(!/undefined|NaN|\bthe the\b/i.test(free.text) && free.text.length <= 74, `${who} is no line`);
      if (s.wait) check(false, `${who}, and the step still says "${s.text}"`);
      kinds[free.text.split(' ')[0]] = (kinds[free.text.split(' ')[0]] ?? 0) + 1;
      const { act } = free;
      if (act.do === 'look') {
        check(act.at.x >= 0 && act.at.y >= 0 && act.at.x < sim.state.width && act.at.y < sim.state.height, `${who} is off the map`);
        check(meanwhile({ ...c, look: act.at })?.text !== free.text, `${who} is offered to somebody who looks there`);
        if (s.text === free.text) eyes.set(chair, act.at);
      } else if (act.do === 'ride') {
        const e = c.own.find((o) => o.id === act.id);
        check(e && c.foes.some((o) => distance({ x: o.x / 256, y: o.y / 256 }, { x: e.x / 256, y: e.y / 256 }) < 18), `${who}: no enemy is near`);
      } else if (act.do === 'command') {
        const own = act.cmds.every((o) => o.type === 'MOVE' && o.unitIds.length > 0 && o.unitIds.every((id) => c.own.some((e) => e.id === id)));
        check(own && chair === CHAIR_GROUND, `${who} orders what is not his`);
      } else check(false, `${who} does ${act.do}`);
    }
  }
}
for (const kind of ['See', 'Ride', 'Watch', 'Gather']) check(kinds[kind] > 0, `nothing to ${kind.toLowerCase()} in two wars`);
check(lit > 10, `it stood in for a wait only ${lit} times`);
console.log(`free acts: ${passed} passed, ${failed} failed (${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ')}; lit ${lit} times)`);
process.exit(failed ? 1 : 0);
