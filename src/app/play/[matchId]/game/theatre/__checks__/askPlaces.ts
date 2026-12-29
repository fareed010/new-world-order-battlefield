/** Help is asked for at a place with a name: from the cabinet's button, from the list of other places, and from the talk board. The player looks at empty land all the time. */
import { CHAIR_ORDER, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation, type LocalCommand } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { compareCommands, type GameCommand, type TilePos } from '@/shared/types';
import { gateCommand } from '../../roleGate';
import { talkFar } from '../../talkMark';
import { CrisisDesk } from '../desk';
import { distance, middleOf, placeName, type Crisis } from '../view';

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
type Ask = Extract<LocalCommand, { type: 'ASK_CHAIR' }>;
/** A base of his own, a known place of the enemy, a neighbour's base or the middle of a sea lane. */
const known = (c: Crisis, at: TilePos): boolean => [...c.own.filter((e) => e.kind === 'structure' || e.naval).map(middleOf), ...c.foes.map(middleOf), ...def.sites, ...def.lanes].some((p) => distance(p, at) <= 1);
const EMPTY = { x: 112, y: 88 };

let asks = 0;
let taken = 0;
const labels = new Set<string>();
for (const side of [0, 1] as const)
  for (const chair of CHAIR_ORDER) {
    const who = `${def.sides[side].countryId}, chair ${chair}`;
    const sim = new Simulation(matchConfigFor({ def, matchId: 'ASKS', matchSeed: 319 + chair, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: chair }] }));
    const bots = LocalAIDriver.forSim(sim)!;
    const queue: LocalCommand[] = [];
    let seq = 0;
    const refused: string[] = [];
    const desk = new CrisisDesk({ sim, seatId: 'me', issue: (cmd) => gateCommand(sim, 'me', sim.nationOfSeat('me')!.id, cmd) === null && queue.push(cmd) > 0, notice: () => {}, refuse: (t) => void refused.push(t), place: () => {}, look: () => EMPTY, goTo: () => {}, remove: () => {}, cue: () => {} });
    const step = (n: number) => {
      for (let k = 0; k < n; k++) {
        const tick = sim.state.tick + 1;
        sim.step(bots.merge(tick, queue.splice(0).map((c) => ({ ...c, playerId: 'me', tick, seq: seq++ }) as GameCommand).sort(compareCommands)));
        bots.afterStep(tick);
        desk.afterStep(false, 20);
      }
    };
    step(200);
    for (let round = 0; round < 6; round++) {
      if (desk.openPanel !== 'cabinet') desk.setPanel('cabinet');
      for (const row of desk.hud()!.panel!.rows) {
        const act = row.acts?.find((a) => a.id === 'ask');
        if (!act || act.off) {
          check(!act || act.off!.length > 8, `${who}: ${row.title} cannot be asked and does not say why`);
          continue;
        }
        const cmd = act.act.do === 'command' ? (act.act.cmds[0] as Ask) : null;
        if (!cmd || cmd.ask === 'money') continue;
        asks++;
        labels.add(act.label);
        const c = desk.now()!;
        check(known(c, cmd.target), `${who}: "${act.label}" goes to ${cmd.target.x},${cmd.target.y}, ${placeName(c, cmd.target)}, where nothing is`);
        check(!/^Ask/.test(act.label) && act.label.length <= 26, `${who}: "${act.label}" does not name its place, or is too long for its button`);
        desk.run(act.act);
      }
      step(1);
      // What was asked stands in the row under the name of the place.
      for (const r of desk.now()!.view.requests) {
        const row = desk.hud()!.panel!.rows.find((q) => q.chair === r.chair);
        if (r.ask !== 'money' && row) check(!/open country|open sea|undefined/.test(row.note ?? ''), `${who}: the row says "${row.note}"`);
      }
      step(500);
    }
    // The list of other places: the ring of a row and its press are the same place.
    if (desk.openPanel !== 'cabinet') desk.setPanel('cabinet');
    for (const { open } of desk.hud()!.panel!.rows.filter((r) => r.open)) {
      desk.run(open!);
      const panel = desk.hud()!.panel!;
      check(panel.kind === 'ask' && /^Ask /.test(panel.title), `${who}: a press on the row opens "${panel.title}"`);
      for (const row of panel.rows) {
        const act = row.acts?.[0];
        const cmd = act?.act.do === 'command' ? (act.act.cmds[0] as Ask) : null;
        check(row.at && known(desk.now()!, row.at) && (!cmd || distance(cmd.target, row.at) === 0), `${who}: "${row.title}" is asked at another place than its ring`);
      }
      const two = panel.rows.filter((r) => r.acts?.[0] && !r.acts[0].off)[1];
      if (two && desk.run(two.acts![0].act)) {
        step(2);
        taken++;
        check(desk.hud()!.panel!.rows.find((r) => r.id === two.id)?.figure === 'Asked', `${who}: "${two.title}" was asked for and its row does not say so`);
      }
      for (const what of panel.choices?.[0]?.options ?? []) {
        desk.run(what.act);
        check(desk.hud()!.panel!.choices![0].options.find((o) => o.id === what.id)?.on, `${who}: ${what.label} is not lit after its press`);
      }
      desk.setPanel(null);
      desk.setPanel('cabinet');
    }
    // The talk board: the name it says is the place the words go to, and its ring stands there.
    for (const at of [EMPTY, { x: 20, y: 20 }, { x: 138, y: 124 }, { x: 190, y: 160 }]) {
      const to = desk.mark(at, (p) => distance(p, at))!;
      const { name, off } = desk.hud()!.mark!;
      const c = desk.now()!;
      check(known(c, to) && name && !/undefined|open/.test(name), `${who}: the board marks "${name}" at ${to.x},${to.y}`);
      check(desk.nextPlace?.at.x === to.x && desk.nextPlace.at.y === to.y, `${who}: the ring of "${name}" is elsewhere`);
      const [ours, theirs] = [c.own.some((e) => distance(middleOf(e), to) === 0), c.foes.some((e) => distance(middleOf(e), to) === 0)];
      check(ours || theirs ? off.includes(ours ? 'attack' : 'defend') : off.includes('attack'), `${who}: "${name}": ${off.join()} are off`);
    }
    // A strip above the board on a phone: nothing is clear there, and still a place with a name is chosen, the one that is seen best.
    const strip = desk.mark(EMPTY, (p) => distance(p, EMPTY) + (p.y < 60 ? 10_000 : 20_000))!;
    check(known(desk.now()!, strip) && (strip.y < 60 || !desk.now()!.own.some((e) => e.kind === 'structure' && middleOf(e).y < 60)), `${who}: beside the board nothing is clear, and it marks "${desk.hud()!.mark!.name}"`);
    // A press on the edge of a building means the building.
    const base = desk.now()!.own.find((e) => e.kind === 'structure' && e.complete && e.tileW >= 3);
    if (base) {
      const edge = { x: middleOf(base).x - 2, y: middleOf(base).y };
      const to = desk.mark(edge, (p) => distance(p, edge) * 100, 60)!;
      check(known(desk.now()!, to), `${who}: a press on ${placeName(desk.now()!, middleOf(base))} marks "${desk.hud()!.mark!.name}"`);
    }
    // A press far from every name keeps its own ground.
    const now = desk.now()!;
    const things = [...now.own, ...now.foes].map(middleOf);
    const gap = (p: { x: number; y: number }) => Math.min(...things.map((q) => distance(p, q)));
    const lone = [...Array(20)].flatMap((_, x) => [...Array(16)].map((__, y) => ({ x: 20 + 10 * x, y: 20 + 10 * y }))).filter((p) => p.x < sim.state.width - 20 && p.y < sim.state.height - 20).reduce((a, b) => (gap(b) > gap(a) ? b : a));
    check(desk.mark(lone, (p) => distance(p, lone), 2)!.x === lone.x && !/undefined|open/.test(desk.hud()!.mark!.name), `${who}: open ground is "${desk.hud()!.mark?.name}"`);
    desk.mark(null);
    check(desk.hud()!.mark === null, `${who}: the board is closed and its ring stays`);
    check(!refused.length, `${who}: refused: ${refused.join(' | ')}`);
  }
check(asks > 200 && taken > 10, `only ${asks} requests from the cabinet and ${taken} from the lists`);

// What lies under the board or off the screen is marked only when nothing else has a name, and the board always marks a place with one.
{
  const cam = { x: 0, y: 0, zoom: 1, viewW: 400, viewH: 300 };
  const far = talkFar(cam, { x: 0, y: 0 }, [{ x0: 0, y0: 0, x1: 400, y1: 100 }]);
  const free = talkFar(cam, { x: 0, y: 0 }, []);
  const seen = [...Array(40)].flatMap((_, x) => [...Array(40)].map((_2, y) => ({ x: x - 20, y: y - 20 })));
  const [open, under] = [seen.filter((p) => far(p) < 10_000), seen.filter((p) => free(p) < 10_000 && far(p) >= 20_000)];
  check(open.length && under.length && Math.max(...open.map(far)) < Math.min(...under.map(far)), 'a place under a panel comes after every place that is seen');
}
console.log(`  ${[...labels].slice(0, 24).join(', ')}`);
console.log(`asks go to named places: ${passed} passed, ${failed} failed (${asks} requests from the cabinet, ${taken} from the lists)`);
process.exit(failed ? 1 : 0);
