/** The lit step in every chair of both sides: its gold ring stands where the order goes, and the press is answered at once with what the match then does. */
import { CHAIR_ORDER, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation, type LocalCommand } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { compareCommands, type GameCommand } from '@/shared/types';
import { plateAt } from '../../stepMark';
import { gateCommand } from '../../roleGate';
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
/** The tile an order names itself. */
const aimOf = (o: LocalCommand) => ('target' in o && o.target ? o.target : 'position' in o ? o.position : null);
let placed = 0;
let steps = 0;
let orders = 0;
let launches = 0;
/** An answer of every kind of order. */
const kinds = new Map<string, string>();
for (const side of [0, 1] as const)
  for (const chair of CHAIR_ORDER) {
    const who = `${def.sides[side].countryId}, chair ${chair}`;
    const sim = new Simulation(matchConfigFor({ def, matchId: 'RING', matchSeed: 311, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: chair }] }));
    const bots = LocalAIDriver.forSim(sim)!;
    const sent: LocalCommand[] = [];
    const queue: LocalCommand[] = [];
    const notices: string[] = [];
    let salvo: { said: string; tick: number; known: ReadonlySet<number> } | null = null;
    let look = { x: 0, y: 0 };
    let seq = 0;
    const desk = new CrisisDesk({
      sim,
      seatId: 'me',
      issue: (cmd) => !gateCommand(sim, 'me', sim.nationOfSeat('me')!.id, cmd) && (sent.push(cmd), queue.push(cmd), true),
      notice: (text) => void notices.push(text), refuse: () => {}, place: () => {}, look: () => look, goTo: (at) => void (look = at), remove: () => {}, cue: () => {},
    });
    look = desk.home() ?? look;
    for (let i = 0; i < 24; i++) {
      for (let k = 0; k < 120; k++) {
        const tick = sim.state.tick + 1;
        const own = queue.splice(0).map((c) => ({ ...c, playerId: 'me', tick, seq: seq++ }) as GameCommand);
        sim.step(bots.merge(tick, own.sort(compareCommands)));
        bots.afterStep(tick);
        desk.afterStep(false, 20);
        if (!salvo || tick < salvo.tick + 1) continue;
        // What the answer promised is what is in the air.
        const { said, known, tick: at } = salvo;
        salvo = null;
        const mine = desk.now()!.view.flights.filter((f) => f.own && !known.has(f.id));
        const [, n, s] = /^Sent: (\d+) .*, (\d+) s$/.exec(said) ?? [];
        const count = mine.reduce((q, f) => q + f.count, 0);
        const seconds = (Math.max(...mine.map((f) => f.arriveAt)) - at) / 20;
        launches++;
        check(count === Number(n) && Math.abs(seconds - Number(s)) <= 1, `${who}: "${said}", and in the air are ${count}, there in ${seconds} s`);
      }
      // A step that asked for a place: the ring makes way for it, and here nobody chooses one.
      desk.disarm();
      const next = desk.hud()?.next;
      const ring = desk.nextPlace;
      if (!next || next.wait) {
        // Something to watch has a ring, and its Look goes there.
        if (ring && next?.look) desk.lookNext();
        check(!ring || (look.x === ring.at.x && look.y === ring.at.y), `${who}: a ring though there is nothing to press: ${next?.text}`);
        continue;
      }
      steps++;
      if (ring) placed++;
      check(!ring || (ring.name && !/undefined|open country/.test(ring.name) && ring.at.x >= 0 && ring.at.y >= 0), `${who}: "${next.text}" has the ring "${ring?.name}"`);
      sent.length = 0;
      notices.length = 0;
      const flying = new Set(desk.now()!.view.flights.map((f) => f.id));
      desk.doNext();
      const order = sent[0];
      const answer = desk.hud()?.answer ?? null;
      if (order) {
        orders++;
        check(answer && answer !== 'Order given' && answer.length <= 90 && !/undefined|null|NaN|Infinity|_/.test(answer) && /^[A-Z0-9$]/.test(answer), `${who}: "${next.text}" is pressed and answered with: ${answer}`);
        check(!notices.length, `${who}: the alerts repeat it: ${notices.join(' | ')}`);
        kinds.set(order.type === 'RUN_OP' ? `${order.type} ${order.op}` : order.type, answer ?? '');
        if (order.type === 'LAUNCH' && answer) salvo = { said: answer, tick: sim.state.tick, known: flying };
      } else check(!answer, `${who}: nothing was ordered, but: ${answer}`);
      const at = order && !(order.type === 'ASK_CHAIR' && order.ask === 'money') ? aimOf(order) : null;
      if (at) check(ring && ring.at.x === at.x && ring.at.y === at.y, `${who}: "${next.text}" goes to ${at.x},${at.y}, its ring is at ${ring?.at.x},${ring?.at.y}`);
      if (order?.type === 'LAUNCH' || order?.type === 'MOVE') check(ring?.from.length, `${who}: "${next.text}" comes from nowhere`);
      if (ring && i % 10 === 0) {
        desk.setPanel('targets');
        const row = desk.hud()!.panel!.rows.find((r) => r.at);
        desk.light(row ?? null);
        check(!row || (desk.litPlace && !desk.nextPlace), `${who}: two rings while the pointer rests on a row`);
        desk.light(null);
        desk.setPanel(null);
      }
    }
  }
for (const [kind, answer] of kinds) console.log(`  ${kind}: ${answer}`);
check(launches > 10, `only ${launches} salvos were looked at`);
check(placed > steps / 2, `only ${placed} of ${steps} steps have a place`);

// The name keeps clear of the panels and of the edge.
const screen = { w: 400, h: 300 };
check(plateAt(200, 150, 100, screen, [])!.y0 > 150, 'the name stands under its ring');
check(plateAt(200, 150, 100, screen, [{ x0: 0, y0: 160, x1: 400, y1: 300 }])!.y1 < 150, 'and over it when a panel is below');
check(plateAt(10, 150, 100, screen, [])!.x0 > 10, 'beside it at the edge of the screen');
check(plateAt(200, 150, 100, screen, [{ x0: 0, y0: 0, x1: 400, y1: 300 }]) === null, 'and nowhere under a panel that covers all');

console.log(`step places: ${passed} passed, ${failed} failed (${placed} of ${steps} steps have a place, ${orders} orders were answered, ${launches} salvos arrive when it was said)`);
process.exit(failed ? 1 : 0);
