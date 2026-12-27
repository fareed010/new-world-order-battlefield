/**
 * Watching a strike (docs/theatre-design.md, section 17): what stands out of sight is drawn from the side's books and shows nothing
 * they do not have; Space takes the player's own strike before those of his side, a hypersonic missile before all; and the camera
 * comes in behind the weapon, stays on the blow and lets go.
 */
import { CHAIR_PRESIDENT, THEATRE_STRUCTURES, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation, type LocalCommand } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { compareCommands, type GameCommand } from '@/shared/types';
import type { CrisisFlight } from '../../../game3d/crisis';
import type { ViewState } from '../../../game3d/contract';
import { FogMemory } from '../../fogMemory';
import { StrikeView } from '../../strikeView';
import { StrikeWatch } from '../strikes';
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

const DEF = getTheatre('gulf');
let hidden = 0;
let hurt = 0;

for (const side of [0, 1] as const) {
  const config = matchConfigFor({ def: DEF, matchId: 'WATCH', matchSeed: 7, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: DEF.sides[side].countryId, chairs: CHAIR_PRESIDENT }] });
  const sim = new Simulation(config);
  const bots = LocalAIDriver.forSim(sim)!;
  const nation = sim.nationOfSeat('me')!.id;
  const memory = new FogMemory(nation);
  const watch = new StrikeWatch();
  const queue: LocalCommand[] = [];
  let ordered = 0;
  let seq = 0;
  let hyper = false;
  while (sim.state.tick < 9_600 && sim.state.phase === 'running') {
    const tick = sim.state.tick + 1;
    const own = queue.splice(0).map((c) => ({ ...c, playerId: 'me', tick, seq: seq++ }) as GameCommand);
    sim.step(bots.merge(tick, own.sort(compareCommands)));
    bots.afterStep(tick);
    const c = crisisFor(sim, 'me', CHAIR_PRESIDENT, { x: 0, y: 0 });
    if (!c) continue;
    watch.step(c, []);

    // Silent for long he would lose his chair to a bot.
    if (tick % 200 === 0) queue.push({ type: 'PRESENT' });
    if (tick >= 8_440 && ordered < 2 && tick % 20 === 0) {
      const base = c.foes.find((f) => sim.getEntity(f.id)?.kind === 'structure');
      if (base) {
        const cmd: LocalCommand = { type: 'USE_POWER', powerId: 'hypersonic', target: middleOf(base) };
        watch.order(c, cmd);
        queue.push(cmd);
        ordered = 2;
      }
    }
    if (ordered === 2 && watch.favourites.length) {
      const ids = [...watch.favourites[0].flights.keys()];
      hyper ||= c.view.flights.some((f) => ids.includes(f.id) && f.kind === 'hypersonic');
    }
    if (tick % 10) continue;
    memory.update(sim, sim.getVisibility(nation));
    const known = new Map(c.view.contacts.map((k) => [k.id, k]));
    const enemy = sim.state.players[1 - side].id;
    const drawn = new Set<number>();
    for (const m of memory.values()) {
      if (m.ownerId !== enemy) continue;
      drawn.add(m.id);
      hidden++;
      const k = known.get(m.id);
      check(k, `${side}: a base is remembered that the books do not have`);
      if (!k) continue;
      if (k.hpPct < 100) hurt++;
      check(Math.abs((m.hp * 100) / m.maxHp - k.hpPct) <= 1.01, `${side}: health of a base differs from the books`);
      check(m.productionQueue.length === 0 && m.targetId === null && m.load === undefined, `${side}: a remembered base tells more than what it is`);
    }
    for (const k of known.values()) if (sim.getEntity(k.id)?.kind === 'structure') check(drawn.has(k.id), `${side}: a known base is not drawn`);
  }
  check(ordered === 0 || hyper || sim.state.phase !== 'running', `${side}: the own hypersonic missile is not the first to watch`);
}
check(hidden > 1_000 && hurt > 50, `too little was seen: ${hidden} bases, ${hurt} of them hit`);

// The order of his strikes, whatever the order they were sent in.
{
  const f = (id: number, kind: CrisisFlight['kind'], x: number) => ({ id, side: 0, kind, count: 1, targetId: null, target: { x, y: 10 }, phase: 'out', legStart: 0, legEnd: 100, x0: 0, y0: 0, x1: 0, y1: 0 }) as unknown as CrisisFlight;
  const state = (flights: CrisisFlight[]) => ({ side: 0, foes: [], view: { tick: 1, flights, def: DEF, states: [] } }) as unknown as Parameters<StrikeWatch['order']>[0];
  const w = new StrikeWatch();
  const all: CrisisFlight[] = [];
  const send = (id: number, kind: CrisisFlight['kind'], x: number) => {
    w.order(state(all), (kind === 'hypersonic' ? { type: 'USE_POWER', powerId: 'hypersonic', target: { x, y: 10 } } : { type: 'LAUNCH', weapon: kind, target: { x, y: 10 } }) as LocalCommand);
    all.push(f(id, kind, x));
    w.step(state(all), []);
  };
  send(1, 'drone', 20);
  send(2, 'hypersonic', 60);
  send(3, 'cruise', 100);
  check(w.favourites.map((s) => [...s.flights.keys()][0]).join() === '2,3,1', 'his strikes are not in the order hypersonic, newest, older');
  // A strike whose target is gone and that goes on to another one is told, and the old one is not claimed.
  const o = new StrikeWatch();
  const first = { ...f(9, 'drone', 20), phase: 'out', targetId: 501 } as CrisisFlight;
  const base = (id: number, x: number) => ({ id, typeId: 'air_base', kind: 'structure', x: x * 256, y: 2_560, tileW: 1, tileH: 1, hp: 100, maxHp: 100 });
  const known = (flights: CrisisFlight[]) => ({ ...state(flights), foes: [base(501, 20), base(502, 30)], own: [], sim: { getStructureDef: () => THEATRE_STRUCTURES.air_base } }) as unknown as Parameters<StrikeWatch['order']>[0];
  o.order(known([]), { type: 'LAUNCH', weapon: 'drone', target: { x: 20, y: 10 }, targetId: 501 } as LocalCommand);
  o.step(known([first]), []);
  const said = o.step(known([{ ...first, targetId: 502, target: { x: 30, y: 10 } } as CrisisFlight]), []);
  check(said.length === 1 && /target is gone/.test(said[0].text) && [...o.favourites[0].flights.values()][0].x === 30, `a strike that goes on: ${said.map((r) => r.text).join(' | ')}`);
}

// The camera on a missile that comes from the west: behind it, then near, then gone.
{
  const T = 256;
  const f = { id: 5, side: 0, kind: 'hypersonic', count: 1, target: { x: 100, y: 50 }, phase: 'out', legStart: 0, legEnd: 200, x0: 10 * T, y0: 50.5 * T, x1: 100.5 * T, y1: 50.5 * T } as unknown as CrisisFlight;
  const view = {} as ViewState;
  const s = new StrikeView({ x: 100.5, y: 50.5 }, [f], 100);
  let ms = 0;
  let last = Infinity;
  for (let tick = 100; tick < 200; tick += 0.5, ms += 25) {
    check(s.step(ms, tick, [f], false, view), 'the camera lets go of a missile in the air');
    check(Math.abs(Math.abs(view.orbit!.yaw) - Math.PI) < 0.01, 'the camera is not behind the missile');
    check(view.orbit!.reach <= last + 1e-6, 'the camera draws back while the missile comes in');
    last = view.orbit!.reach;
  }
  check(last < 14, `the camera is ${last.toFixed(1)} tiles away at the blow`);
  const from = ms;
  while (s.step(ms, 201, [], false, view) && ms < from + 20_000) ms += 25;
  check(ms - from > 4_000 && ms - from < 6_000, `the camera stays ${ms - from} ms on the blow`);
}

// Riding along: with a drone from the first moment, over the target at the end, and never a jump between.
{
  const T = 256;
  const f = { id: 6, side: 0, kind: 'drone', count: 6, target: { x: 100, y: 50 }, phase: 'out', legStart: 0, legEnd: 1_200, x0: 10 * T, y0: 50.5 * T, x1: 100.5 * T, y1: 50.5 * T } as unknown as CrisisFlight;
  const view = {} as ViewState;
  const s = new StrikeView({ x: 100.5, y: 50.5 }, [f], 0, true);
  let was: { x: number; reach: number } | null = null;
  for (let tick = 0, ms = 0; tick < 1_200; tick += 0.5, ms += 25) {
    check(s.step(ms, tick, [f], false, view), 'the camera lets go of a drone it rides with');
    const { x, reach } = view.orbit!;
    const at = 10 + (90.5 * tick) / 1_200;
    if (at < 70) check(Math.abs(x - at) < 0.01 && reach < 6, `the camera is ${Math.abs(x - at).toFixed(1)} tiles off the drone, ${reach.toFixed(1)} behind it`);
    if (was) check(Math.abs(x - was.x) < 0.3 && Math.abs(reach - was.reach) < 0.5, `the camera jumps ${(x - was.x).toFixed(2)} tiles`);
    was = { x, reach };
  }
  check(Math.abs(view.orbit!.x - 100.5) < 0.01, 'at the blow the camera is not on the target');
  // With reduced motion it stands at the target instead.
  const still = {} as ViewState;
  new StrikeView({ x: 100.5, y: 50.5 }, [f], 0, true).step(0, 0, [f], true, still);
  check(still.orbit!.x === 100.5, 'with reduced motion the camera flies along');
}

console.log(`watch: ${passed} passed, ${failed} failed (${hidden} bases out of sight, ${hurt} of them hit)`);
if (failed) process.exit(1);
