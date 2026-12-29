/** The lit step sends a helicopter to a crew only where it is likely to come through, and the card says how likely that is. */
import { CHAIR_SPECIAL, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation, type LocalCommand } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { compareCommands, type GameCommand } from '@/shared/types';
import { gateCommand } from '../../roleGate';
import { cardOf } from '../decks';
import { CrisisDesk } from '../desk';
import { raidOdds, raidWay } from '../preview';

let passed = 0;
let failed = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else {
    failed++;
    console.error(`  FAIL ${what}`);
  }
}

const TICKS = 9_600;
/** What the card says where nothing known stands on the way. */
const clear = 70;
const def = getTheatre('gulf');
const sum = { offered: 0, home: 0, failed: 0, guarded: 0, waits: 0 };
for (const seed of [9_001, 9_002, 9_003, 9_004, 9_101]) {
  const side = (seed % 2) as 0 | 1;
  const sim = new Simulation(matchConfigFor({ def, matchId: 'CREW', matchSeed: seed, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: CHAIR_SPECIAL }] }));
  const bots = LocalAIDriver.forSim(sim)!;
  const queue: LocalCommand[] = [];
  let look = { x: 0, y: 0 };
  let seq = 0;
  const desk = new CrisisDesk({
    sim,
    seatId: 'me',
    issue: (cmd) => !gateCommand(sim, 'me', sim.nationOfSeat('me')!.id, cmd) && (queue.push(cmd), true),
    notice: () => {}, refuse: () => {}, place: () => {}, look: () => look, goTo: (at) => void (look = at), remove: () => {}, cue: () => {},
  });
  look = desk.home() ?? look;
  let heard = 0;
  for (let t = 1; t <= TICKS && !sim.theatreOutcome(); t++) {
    const own = queue.splice(0).map((c) => ({ ...c, playerId: 'me', tick: t, seq: seq++ }) as GameCommand);
    sim.step(bots.merge(t, own.sort(compareCommands)));
    bots.afterStep(t);
    desk.afterStep(false, 20);
    if (t % 120) continue;
    const c = desk.now()!;
    for (const n of c.view.news.filter((q) => q.tick > heard && q.id === 'rescue')) sum[n.kind === 'op_done' ? 'home' : 'failed'] += n.kind === 'op_done' || n.kind === 'op_failed' ? 1 : 0;
    heard = t;
    desk.disarm();
    const about = (at: { x: number; y: number }) => cardOf(CHAIR_SPECIAL, 'rescue')!.aim!.about(c, at, 1, null);
    for (const crew of c.view.crews) {
      const way = raidWay(c, 'rescue', crew);
      const odds = Number(/about (\d+) times/.exec(about(crew).map((l) => l.text).join())?.[1] ?? NaN);
      if (Number.isNaN(odds)) continue;
      check(way.batteries.length ? odds < clear && about(crew).some((l) => l.bad && /known batter/.test(l.text)) : odds === clear, `${way.batteries.length} batteries on the way, and the card says ${odds} in 100`);
      if (way.batteries.length) sum.guarded++;
    }
    const next = desk.hud()?.next;
    if (!next || next.wait) {
      if (/^The crew near .+ waits/.test(next?.text ?? '')) sum.waits++;
      continue;
    }
    const before = queue.length;
    desk.doNext();
    const order = queue[before];
    if (order?.type !== 'RUN_OP' || order.op !== 'rescue') continue;
    sum.offered++;
    const odds = raidOdds(c, 'rescue', order.target!);
    check(odds >= 40, `seed ${seed}: a rescue is offered that works ${odds} times in 100`);
  }
}
check(sum.offered > 8, `only ${sum.offered} rescues were offered`);
check(sum.home * 10 >= (sum.home + sum.failed) * 6, `only ${sum.home} of ${sum.home + sum.failed} rescues worked`);
console.log(`rescues: ${passed} passed, ${failed} failed (${sum.offered} offered, ${sum.home} worked and ${sum.failed} did not; ${sum.guarded} looks at a guarded way, ${sum.waits} waits)`);
process.exit(failed ? 1 : 0);
