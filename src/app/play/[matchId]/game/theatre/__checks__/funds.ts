/** The Finance Minister decides more than one gift: who runs dry again gets a larger share for good, shares do not go in circles, and a wait shows the convoy under way. */
import { CHAIR_FINANCE, SERVICE_CHAIRS, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation, type LocalCommand } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { compareCommands, type GameCommand } from '@/shared/types';
import { gateCommand } from '../../roleGate';
import { CrisisDesk } from '../desk';
import { ownStep } from '../nextStep';
import { distance } from '../view';

let passed = 0;
let failed = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else {
    failed++;
    if (failed <= 20) console.error(`  FAIL ${what}`);
  }
}

const def = getTheatre('gulf');
const AGAIN = 1_800;
let presses = 0;
let gifts = 0;
let repeated = 0;
let raises = 0;
let circles = 0;
let convoys = 0;
let shown = 0;
let clock = 0;
let looks = 0;
for (const side of [0, 1] as const)
  for (const seed of [321, 322, 323]) {
    const who = `${def.sides[side].countryId}, seed ${seed}`;
    const sim = new Simulation(matchConfigFor({ def, matchId: 'FUNDS', matchSeed: seed, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: CHAIR_FINANCE }] }));
    const bots = LocalAIDriver.forSim(sim)!;
    const queue: LocalCommand[] = [];
    let seq = 0;
    const went: { x: number; y: number }[] = [];
    const nation = sim.nationOfSeat('me')!.id;
    const desk = new CrisisDesk({ sim, seatId: 'me', issue: (cmd) => gateCommand(sim, 'me', nation, cmd) === null && queue.push(cmd) > 0, notice: () => {}, refuse: () => {}, place: () => {}, look: () => ({ x: 100, y: 100 }), goTo: (at) => void went.push(at), remove: () => {}, cue: () => {} });
    const gift = new Map<number, number>();
    const raised = new Map<number, number>();
    while (sim.state.phase === 'running' && sim.state.tick < 9_600) {
      const tick = sim.state.tick + 1;
      if (tick % 1_000 === 0) queue.push({ type: 'PRESENT' } as LocalCommand);
      sim.step(bots.merge(tick, queue.splice(0).map((c) => ({ ...c, playerId: 'me', tick, seq: seq++ }) as GameCommand).sort(compareCommands)));
      bots.afterStep(tick);
      desk.afterStep(false, 20);
      if (tick % 20) continue;
      const c = desk.now()!;
      const next = desk.hud()?.next;
      looks++;
      const sails = c.view.ops.find((o) => o.op === 'convoy');
      // Mostly something free that helps now stands in for this wait (../meanwhile.ts).
      const own = ownStep(c);
      if (sails && own?.wait && /^Our convoy/.test(own.text)) {
        convoys++;
        check(/\$\d/.test(own.text), `${who}: "${own.text}" says not what it brings`);
      }
      if (next?.wait && /convoy/i.test(next.text)) {
        clock++;
        if (sails && /^Our convoy/.test(next.text)) {
          shown++;
          check(next.look, `${who}: "${next.text}" cannot be watched`);
          check(desk.nextPlace && distance(desk.nextPlace.at, sails.target) <= 1, `${who}: the ring of the convoy is elsewhere`);
          if (shown % 40 === 1) {
            const from = went.length;
            desk.lookNext();
            check(went.length > from && distance(went.at(-1)!, sails.target) <= 1, `${who}: Look does not go to the convoy`);
          }
        }
      }
      if (tick % 120 || !next || next.wait) continue;
      const from = queue.length;
      desk.doNext();
      desk.disarm();
      presses++;
      const o = queue[from];
      if (o?.type === 'GRANT_FUNDS') {
        gifts++;
        if (tick - (gift.get(o.chair) ?? -Infinity) < AGAIN) repeated++;
        gift.set(o.chair, tick);
      } else if (o?.type === 'SET_BUDGET') {
        raises++;
        check(o.shares.every((n) => n >= 0) && o.shares.reduce((a, b) => a + b, 0) <= 100, `${who}: shares of ${o.shares.join()}`);
        SERVICE_CHAIRS.forEach((chair, i) => {
          // What was given for good is not taken back in the next minute.
          if (o.shares[i] < c.view.shares[i] && tick - (raised.get(chair) ?? -Infinity) < AGAIN) circles++;
          if (o.shares[i] > c.view.shares[i]) raised.set(chair, tick);
        });
      }
    }
  }
check(presses > 200 && repeated < presses * 0.15, `${repeated} of ${presses} presses gave the same service money twice within 90 s`);
check(raises > 10, `a larger share was offered ${raises} times`);
check(circles === 0, `${circles} shares were taken back within 90 s`);
check(convoys > 50 && shown > 0, `the convoy under way was the step ${convoys} times and shown ${shown}`);
check(clock < looks * 0.09, `he looks at the clock of a convoy for ${Math.round((clock * 100) / looks)}% of the war`);
console.log(`funds: ${passed} passed, ${failed} failed (${presses} presses, ${gifts} gifts, ${repeated} to the same service within 90 s, ${raises} larger shares, ${Math.round((clock * 1000) / looks) / 10}% of the time at the convoy clock)`);
process.exit(failed ? 1 : 0);
