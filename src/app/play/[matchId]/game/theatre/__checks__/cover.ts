/** The Defence Minister's list of bases: the words, the order and the presses are what the match knows of batteries in range, their interceptors and the strikes seen on their way. */
import { ALERT, BATTERIES, CHAIR_DEFENCE, CHAIR_NAVY, FLIGHTS, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation, type Entity, type LocalCommand } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { compareCommands, type GameCommand } from '@/shared/types';
import { gateCommand } from '../../roleGate';
import { CrisisDesk } from '../desk';
import { panelOf } from '../panels';
import { distance, isDown, middleOf, type Crisis } from '../view';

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
const seen = { strike: 0, bare: 0, covered: 0, down: 0, empty: 0, built: 0, alerts: 0 };
/** Told here once more, from the match alone. */
function truth(c: Crisis, e: Entity) {
  const at = middleOf(e);
  const spec = (g: Entity) => (g.kind === 'structure' ? c.sim.getStructureDef(g) : c.sim.getUnitDef(g))?.airDefence;
  const near = c.sim.state.entities.filter((g) => g.ownerId === c.nationId && g.hp > 0 && g.transportId === null && spec(g) && distance(middleOf(g), at) <= BATTERIES[spec(g)!].rangeTiles);
  const guns = near.filter((g) => g.complete && !isDown(g) && g.battery!.rounds > 0);
  const strikes = c.view.flights.filter((f) => !f.own && f.phase === 'out' && f.targetId === e.id && FLIGHTS[f.kind].damage > 0).map((f) => Math.max(0, Math.ceil((f.arriveAt - c.view.tick) / 20)));
  return { gun: !!spec(e), guns: guns.length, rounds: guns.reduce((n, g) => n + g.battery!.rounds, 0), building: near.some((g) => !g.complete), strike: strikes.length ? Math.min(...strikes) : null, alertable: guns.some((g) => distance(middleOf(g), at) <= ALERT.withinTiles) };
}

for (const side of [0, 1] as const)
  for (const seed of [325, 326]) {
    const sim = new Simulation(matchConfigFor({ def, matchId: 'COVER', matchSeed: seed, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: CHAIR_DEFENCE }] }));
    const bots = LocalAIDriver.forSim(sim)!;
    const nation = sim.nationOfSeat('me')!.id;
    const queue: LocalCommand[] = [];
    let seq = 0;
    const desk = new CrisisDesk({ sim, seatId: 'me', issue: (cmd) => gateCommand(sim, 'me', nation, cmd) === null && queue.push(cmd) > 0, notice: () => {}, refuse: () => {}, place: () => {}, look: () => ({ x: 100, y: 100 }), goTo: () => {}, remove: () => {}, cue: () => {} });
    let awaited: { x: number; y: number; tick: number } | null = null as { x: number; y: number; tick: number } | null;
    while (sim.state.phase === 'running' && sim.state.tick < 9_600) {
      const tick = sim.state.tick + 1;
      if (tick % 1_000 === 0) queue.push({ type: 'PRESENT' } as LocalCommand);
      sim.step(bots.merge(tick, queue.splice(0).map((q) => ({ ...q, playerId: 'me', tick, seq: seq++ }) as GameCommand).sort(compareCommands)));
      bots.afterStep(tick);
      desk.afterStep(false, 20);
      if (awaited && tick >= awaited.tick) {
        const { x, y } = awaited;
        check(sim.state.entities.some((e) => e.ownerId === nation && e.battery !== undefined && e.kind === 'structure' && distance(middleOf(e), { x, y }) <= 3), `seed ${seed}, tick ${tick}: Cover was pressed and no battery stands there`);
        awaited = null;
        seen.built++;
      }
      if (tick % 60) continue;
      const c = desk.now()!;
      const panel = panelOf(c, 'bases')!;
      const who = `side ${side}, seed ${seed}, tick ${tick}`;
      const all = c.own.filter((e) => e.kind === 'structure' && e.complete);
      check(panel.rows.length === all.length, `${who}: ${panel.rows.length} rows for ${all.length} bases`);
      let last = -1;
      for (const row of panel.rows) {
        const e = all.find((q) => q.id === row.ids![0])!;
        const t = truth(c, e);
        const down = isDown(e);
        const what = `${who}, ${row.title}: "${row.note}"`;
        const note = row.note ?? '';
        const act = (id: string) => row.acts?.find((a) => a.id === id);
        const empty = t.gun && !down && !e.battery!.rounds;
        const rank = t.strike !== null ? 0 : down ? 1 : t.guns === 0 || empty ? 2 : e.hp / e.maxHp < 0.99 ? 3 : 4;
        check(rank >= last, `${what} stands below what is less urgent`);
        last = rank;
        check((row.acts?.length ?? 0) <= 2, `${what} has ${row.acts?.length} presses: more than one line`);
        if (t.strike !== null) {
          seen.strike++;
          check(note.startsWith(`strike in ${t.strike} s`), `${what}, and it comes in ${t.strike} s`);
          if (act('alert')) seen.alerts++;
          check(!act('alert') || t.alertable, `${what}: nobody is near enough for an alert`);
        } else if (down) {
          seen.down++;
          check(/out of action|crews at work/.test(note), what);
        } else if (e.repairing) check(/crews at work/.test(note), what);
        else if (empty) {
          seen.empty++;
          check(note === 'no interceptors left', what);
        } else if (t.gun) check(note.startsWith(`${e.battery!.rounds} interceptor`), `${what}, and it has ${e.battery!.rounds}`);
        else if (t.guns) {
          seen.covered++;
          check(note.startsWith(`covered by ${t.guns}, ${t.rounds} interceptor`), `${what}, and ${t.guns} with ${t.rounds} reach it`);
        } else {
          seen.bare++;
          check(note === (t.building ? 'a battery is being built' : 'no cover'), what);
        }
        check(!!act('cover') === (!t.gun && !down && t.guns === 0 && !t.building), `${what}: a battery is offered where it is not needed, or not where it is`);
      }
      // The press does what it says.
      const row = awaited ? undefined : panel.rows.find((r) => r.acts?.some((a) => a.id === 'cover' && !a.off));
      const cover = row?.acts?.find((a) => a.id === 'cover');
      if (cover && tick % 600 === 0 && cover.act.do === 'command') {
        const order = cover.act.cmds[0];
        desk.run(cover.act);
        if (order.type === 'BUILD_STRUCTURE') awaited = { ...order.position, tick: tick + 20 };
      }
    }
    // The open list follows what is urgent, but never under the pointer.
    desk.setPanel('bases');
    const shown = () => desk.hud()!.panel!.rows.map((r) => r.id);
    const run = (ticks: number, look?: () => void) => {
      for (let i = 0; i < ticks && sim.state.phase === 'running'; i++) {
        const tick = sim.state.tick + 1;
        sim.step(bots.merge(tick, tick % 1_000 === 0 ? [{ type: 'PRESENT', playerId: 'me', tick, seq: seq++ } as GameCommand] : []));
        bots.afterStep(tick);
        desk.afterStep(false, 20);
        if (i % 10 === 0) look?.();
      }
    };
    desk.light(desk.hud()!.panel!.rows[0]);
    const before = shown();
    run(400, () => check(!shown().includes(before[0]) || shown().filter((id) => before.includes(id)).join() === before.filter((id) => shown().includes(id)).join(), `seed ${seed}: a row moved away under the pointer`));
    desk.light(null);
    run(60, () => void desk.hud());
    let late = 0;
    run(600, () => {
      const [now, right] = [shown(), panelOf(desk.now()!, 'bases')!.rows];
      late = now[0] === right[0]?.id || !right[0]?.note?.startsWith('strike') ? 0 : late + 10;
      check(late <= 50, `seed ${seed}: a strike is not at the top of the open list after ${late} ticks`);
    });
    // Another chair reads the list and has no presses in it.
    const other = panelOf({ ...desk.now()!, roles: CHAIR_NAVY, chair: CHAIR_NAVY }, 'bases')!;
    check(other.rows.every((r) => !r.acts?.length), `seed ${seed}: the Navy has presses in the list of the Defence Minister`);
  }
for (const [what, n] of Object.entries(seen)) check(n > 0 || what === 'empty', `nothing of this kind was seen: ${what}`);
console.log(`cover: ${JSON.stringify(seen)}; ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
