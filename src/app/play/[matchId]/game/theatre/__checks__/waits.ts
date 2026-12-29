/** The grey bar: whoever has nothing to order is told what comes and when, why his money goes down, and the troops he posted are left at their posts. A player who follows the lit step every six seconds. */
import { CHAIR_GROUND, CHAIR_NAVY, CHAIR_ORDER, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation, type LocalCommand } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { compareCommands, type GameCommand } from '@/shared/types';
import { gateCommand } from '../../roleGate';
import { CrisisDesk } from '../desk';
import { ownStep } from '../nextStep';
import { purseOf } from '../view';

let passed = 0;
let failed = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else {
    failed++;
    if (failed <= 40) console.error(`  FAIL ${what}`);
  }
}

const def = getTheatre('gulf');
const LOOK = 20;
const PRESS = 120;
const AGAIN_TICKS = 1_200;
const TICKS = 7_200;
/** A time, or a sum that money coming in will reach. */
const hasEnd = (text: string): boolean => (/\b\d+ s\b|\b\d+ min\b/.test(text) || /\$[\d,]+ of \$/.test(text)) && !/no money comes in/.test(text);

function table(side: 0 | 1, chair: number, seed: number) {
  const sim = new Simulation(matchConfigFor({ def, matchId: 'WAITS', matchSeed: seed, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: chair }] }));
  const bots = LocalAIDriver.forSim(sim)!;
  const queue: LocalCommand[] = [];
  let seq = 0;
  let look = { x: 0, y: 0 };
  const nation = sim.nationOfSeat('me')!.id;
  const desk = new CrisisDesk({ sim, seatId: 'me', issue: (cmd) => gateCommand(sim, 'me', nation, cmd) === null && queue.push(cmd) > 0, notice: () => {}, refuse: () => {}, place: () => {}, look: () => look, goTo: (at) => void (look = at), remove: () => {}, cue: () => {} });
  look = desk.home() ?? look;
  const step = () => {
    const tick = sim.state.tick + 1;
    if (tick % 1_000 === 0) queue.push({ type: 'PRESENT' } as LocalCommand);
    sim.step(bots.merge(tick, queue.splice(0).map((c) => ({ ...c, playerId: 'me', tick, seq: seq++ }) as GameCommand).sort(compareCommands)));
    bots.afterStep(tick);
    desk.afterStep(false, 20);
  };
  return { sim, desk, queue, step, nation };
}

let falls = 0;
let posted = 0;
let again = 0;
let promises = 0;
let kept = 0;
for (const side of [0, 1] as const)
  for (const chair of CHAIR_ORDER)
    for (const seed of chair === CHAIR_NAVY || chair === CHAIR_GROUND ? [320, 321, 322] : [320]) {
      const who = `${def.sides[side].countryId}, chair ${chair}, seed ${seed}`;
      const t = table(side, chair, seed);
      const last = new Map<number, number>();
      let before: { purse: number; saving: boolean } | null = null;
      /** "... in N s" was read, and for which words. */
      const due: { text: string; at: number }[] = [];
      while (t.sim.state.phase === 'running' && t.sim.state.tick < TICKS) {
        t.step();
        const tick = t.sim.state.tick;
        if (tick % LOOK) continue;
        const lit = t.desk.hud()?.next;
        // A free act may stand over the wait: what is told once it is done has to be right all the same.
        const next = ownStep(t.desk.now()!);
        const purse = purseOf(t.desk.now()!, chair);
        const saving = !!next?.wait && /\$[\d,]+ of \$/.test(next.text);
        if (next?.wait) check(hasEnd(next.text), `${who}, ${tick / 20} s: waits without an end: "${next.text}"`);
        if (saving && before?.saving && purse < before.purse) {
          falls++;
          // In its last second a repair takes its last dollars, and nothing is left to name.
          const mended = t.sim.state.entities.some((e) => e.kind === 'unit' && e.ownerId === t.nation && e.repairing && t.sim.getUnitDef(e)?.duty === chair);
          check(/repair/i.test(next.text) || !mended, `${who}, ${tick / 20} s: the money fell from $${before.purse} to $${purse} under "${next.text}"`);
        }
        before = { purse, saving };
        // What was promised for this moment is ready now: the same words do not promise it once more.
        for (const d of due.splice(0)) {
          if (tick < d.at) due.push(d);
          else {
            promises++;
            if (!(next?.wait && next.text.startsWith(d.text))) kept++;
          }
        }
        const m = next?.wait ? /^(.* again) in (\d+) s$|^(More .*|The next .*) in (\d+) s$/.exec(next.text) : null;
        const words = m && (m[1] ?? m[3]);
        if (m && words && !due.some((d) => d.text === words)) due.push({ text: words, at: tick + Number(m[2] ?? m[4]) * 20 + 40 });
        if (tick % PRESS || !lit || lit.wait) continue;
        const from = t.queue.length;
        t.desk.doNext();
        t.desk.disarm();
        const order = t.queue[from];
        if (chair !== CHAIR_GROUND || order?.type !== 'MOVE') continue;
        for (const id of order.unitIds) {
          posted++;
          if (tick - (last.get(id) ?? -Infinity) < AGAIN_TICKS) again++;
          last.set(id, tick);
        }
      }
    }
check(falls > 20, `the money fell only ${falls} times while a ship was saved for: the wars show nothing`);
check(posted > 100 && again < posted / 10, `${again} of ${posted} troops were sent somewhere else within a minute`);
check(kept === promises, `${promises - kept} of ${promises} waits were over and promised the same thing again`);

// A damaged fleet in port: he says what is paid first.
let choices = 0;
for (const side of [0, 1] as const)
  for (const seed of [320, 321, 322]) {
    const who = `${def.sides[side].countryId}, Navy, seed ${seed}`;
    const t = table(side, CHAIR_NAVY, seed);
    const mended = () => t.sim.state.entities.filter((e) => e.kind === 'unit' && e.ownerId === t.nation && e.repairing && t.sim.getUnitDef(e)?.duty === CHAIR_NAVY);
    while (t.sim.state.tick < TICKS && !mended().length) {
      t.step();
      if (t.sim.state.tick % PRESS === 0) t.desk.doNext();
      t.desk.disarm();
    }
    if (!mended().length) continue;
    t.desk.setPanel('lanes');
    const option = (id: string) => t.desk.hud()?.panel?.choices?.flatMap((q) => q.options).find((o) => o.id === id);
    const ships = option('ships');
    check(ships, `${who}: ships are mended and he cannot say that a new ship comes first`);
    if (!ships) continue;
    choices++;
    const hurt = mended().map((e) => e.id);
    t.desk.run(ships.act);
    for (let k = 0; k < 400; k++) t.step();
    check(!mended().some((e) => hurt.includes(e.id)), `${who}: a new ship comes first, and the same ships are still mended after 20 s`);
    check(option('ships')?.on, `${who}: the list does not show what he chose`);
    const back = option('repairs');
    if (back) t.desk.run(back.act);
    let mends = false;
    for (let k = 0; k < 900 && !mends; k++) {
      t.step();
      mends = mended().some((e) => hurt.includes(e.id)) || !t.sim.state.entities.some((e) => hurt.includes(e.id) && e.hp < e.maxHp);
    }
    check(mends, `${who}: repairs come first again, and no ship went back in`);
  }
check(choices > 0, 'no fleet was ever damaged in port');

console.log(`waits: ${passed} passed, ${failed} failed (the money fell ${falls} times; ${again} of ${posted} troops moved again within a minute; ${promises} promises; ${choices} choices)`);
process.exit(failed ? 1 : 0);
