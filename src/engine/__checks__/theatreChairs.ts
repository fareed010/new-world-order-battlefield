/** World Crisis: what each chair decides again and again (docs/theatre-design.md, sections 8 and 12), on the proving ground. */
import { AIM_CHANGE_TICKS, AIM_COUNT_FROM_TICK, AIM_STUCK_TICKS, ALERT, CHAIR_GROUND, DEALS, DEFAULT_COST, FIRM_FAULT_PCT, GRANT_NEEDS, GRANT_SLACK, MARK, MAX_UNITS_PER_SIDE, chairIndex, getTheatre, grantNeeds, type DealId } from '@/config/theatre';
import type { ChairContext } from '../ai/cabinet';
import { newPlan, plannedBy } from '../ai/cabinet/plan';
import { betterAim, thinkPresident } from '../ai/cabinet/president';
import type { LocalCommand } from '../LockstepLoop';
import { Mulberry32 } from '../prng';
import { createTheatreState } from '../theatre/state';
import type { Entity } from '../types';
import { Desk } from './theatreStates';

const USA = 'n-usa';
const IRAN = 'n-iran';
const at = (e: Entity) => ({ x: Math.floor(e.x / 256), y: Math.floor(e.y / 256) });

function check(ok: unknown, what: string): asserts ok {
  if (ok) return;
  console.error(`FAIL: theatreChairs: ${what}`);
  process.exit(1);
}

/** Orders beyond the limit are refused when they are given, not left waiting in a queue for ever. */
function checkUnitLimit(): void {
  const d = new Desk();
  const army = d.site('army_main');
  const queued = () => d.sim.state.entities.reduce((n, e) => n + (e.ownerId === IRAN ? e.productionQueue.length : 0), 0);
  d.s.sides[1].purses[chairIndex(CHAIR_GROUND)] = 0;
  const free = MAX_UNITS_PER_SIDE - d.sim.unitsOf(IRAN);
  check(free > 10 && d.sim.unitRoom(IRAN, 'rifleman') === free && d.sim.unitRoom(IRAN, 'landing_group') === Math.floor(free / 6), 'a transport counts with those it brings');
  const spare = d.sim.state.entities.filter((e) => e.kind === 'unit' && e.ownerId === IRAN)[0];
  for (let i = 0; i < free - 2; i++) (d.sim.state.entities as Entity[]).push({ ...spare, id: 90_000 + i });
  const crowd = () => d.sim.unitRoom(IRAN, 'heavy_tank');
  check(crowd() === 2, `room for two more: ${crowd()}`);
  d.step([['iran', { type: 'BUILD_UNIT', producerId: army.id, unitTypeId: 'heavy_tank', count: 5 } as never]]);
  check(queued() === 2 && crowd() === 0, `what goes beyond the limit is dropped: ${queued()} queued`);
  d.step([['iran', { type: 'BUILD_UNIT', producerId: army.id, unitTypeId: 'rifleman', count: 1 } as never]]);
  check(queued() === 2, 'and nothing more is taken');
}

/** A place on alert, an enemy that is followed, a base a team guides onto. */
function checkOps(): void {
  const d = new Desk();
  const base = d.site('air_main');
  check(d.operate('iran', { op: 'alert', target: at(base) }), 'an alert works at once');
  const { alert } = d.view(IRAN);
  check(alert && alert.untilTick - d.sim.state.tick <= ALERT.ticks && d.view(USA).alert === null, 'it holds for a while, and the enemy does not hear of it');
  check(d.refused('iran', { type: 'RUN_OP', op: 'alert', target: at(base) }), 'not twice for one place');
  d.run(ALERT.ticks + 1);
  check(d.view(IRAN).alert === null, 'then it ends');

  const m = new Desk();
  const launcher = m.one('ballistic_launcher', IRAN);
  check(m.refused('usa', { type: 'RUN_OP', op: 'confirm', targetId: launcher.id }), 'nobody follows what nobody has seen');
  m.s.sides[0].contacts.push({ id: launcher.id, typeId: launcher.typeId, ...at(launcher), tick: m.sim.state.tick, hpPct: 100, site: false });
  check(!m.refused('usa', { type: 'RUN_OP', op: 'confirm', targetId: launcher.id }) && m.refused('usa', { type: 'RUN_OP', op: 'guide', targetId: launcher.id }), 'a launcher is confirmed, a base is guided onto');
  m.s.marks.push({ side: 0, id: launcher.id, untilTick: m.sim.state.tick + MARK.ticks });
  m.run(200);
  const known = m.view(USA).contacts.find((c) => c.id === launcher.id);
  check(known && m.sim.state.tick - known.tick <= 10 && m.view(USA).marked.includes(launcher.id) && !m.view(IRAN).marked.length, 'its place stays known while it is followed');
  m.run(MARK.ticks);
  check(!m.view(USA).marked.length, 'and no longer');
}

/** What a neighbour asks: money now, goodwill, money later; silence is an answer. */
function checkDeals(): void {
  const d = new Desk();
  const { s } = d;
  const p = d.sim.state.players[0];
  const ask = (deal: DealId, state: number) => {
    s.deals = [{ id: 7_000 + s.nextId++, side: 0, deal, state, untilTick: d.sim.state.tick + 60 }];
    return s.deals[0].id;
  };
  p.credits = 2_000;
  let standing = s.states[2].standing[0];
  const id = ask('distance', 2);
  check(d.view(USA).deals.length === 1 && d.view(IRAN).deals.length === 0, 'only who is asked knows of it');
  check(d.refused('iran', { type: 'ACCEPT_DEAL', dealId: id }), 'nobody answers for the other side');
  d.step([['usa', { type: 'ACCEPT_DEAL', dealId: id }]]);
  check(p.credits >= 2_500 && s.states[2].standing[0] === standing + DEALS.distance.yes && !s.deals.length, `money for distance: ${p.credits}, ${s.states[2].standing[0]}`);
  // The price of silence.
  ask('upkeep', 0);
  standing = s.states[0].standing[0];
  d.run(61);
  check(s.states[0].standing[0] <= standing + Math.ceil((DEALS.upkeep.no * FIRM_FAULT_PCT) / 100), 'a host that is not paid minds it');
  s.states[0].standing[0] = GRANT_NEEDS[2] - GRANT_SLACK;
  ask('upkeep', 0);
  d.run(61);
  check(s.states[0].standing[0] === GRANT_NEEDS[2] - GRANT_SLACK && s.states[0].endsAt[0] === -1, 'but silence alone closes no base');
  // A loan comes back, and who cannot pay loses a friend.
  d.step([['usa', { type: 'ACCEPT_DEAL', dealId: ask('loan', 2) }]]);
  check(d.view(USA).dues[0]?.credits === DEALS.loan.later, 'a debt is on the books');
  s.dues = s.dues.map((o) => ({ ...o, tick: d.sim.state.tick + 1 }));
  p.credits = 0;
  standing = s.states[2].standing[0];
  d.step();
  check(p.credits >= 0 && s.states[2].standing[0] === standing - DEFAULT_COST && !s.dues.length, 'who cannot pay loses goodwill');
  p.credits = 0;
  check(d.refused('usa', { type: 'ACCEPT_DEAL', dealId: ask('mediate', 2) }), 'nothing without money');
}

/** Neighbours differ from match to match, and some would rather mediate. */
function checkNeighbours(): void {
  const gulf = getTheatre('gulf');
  const starts = Array.from({ length: 40 }, (_, seed) => createTheatreState(gulf, seed * 977 + 1).states);
  gulf.states.forEach((spec, i) => {
    const seen = starts.map((s) => s[i].standing[0]);
    check(new Set(seen).size > 3 && seen.every((v) => Math.abs(v - spec.standing[0]) <= gulf.standingSpread!), `${spec.id} begins a little differently each time`);
  });
  const [omn, kwt] = ['omn', 'kwt'].map((id) => gulf.states.find((q) => q.id === id)!);
  check(grantNeeds(omn, 2) > grantNeeds(kwt, 2) && grantNeeds(omn, 1) === grantNeeds(kwt, 1), 'a wary state opens its sky like any other, not its bases');
  const wooed = new Set(Array.from({ length: 40 }, (_, seed) => plannedBy(new Mulberry32(seed + 1), gulf).wooed));
  check(wooed.size >= 3 && !wooed.has(-1), 'the bots do not always court the same one');
}

/** An aim that is stuck is given up; a bot gives in for nobody but itself. */
function checkPresident(): void {
  const d = new Desk();
  const view = d.view(USA);
  const orders: LocalCommand[] = [];
  const ctx = (more: object, yields = true): ChairContext => ({ sim: d.sim, view: { ...view, ...more }, nationId: USA, seatId: 'usa', rng: new Mulberry32(3), plan: { ...newPlan(), yields }, sharePct: 80, issue: (o) => void orders.push(o) });
  const tick = AIM_COUNT_FROM_TICK + AIM_STUCK_TICKS + AIM_CHANGE_TICKS;
  const aims = view.aims.map((a) => ({ ...a, progress: 0 }));
  const lanes = view.lanes.map((l) => ({ ...l, closed: [false, false] as const }));
  const stuck = { tick, aims, lanes, aim: { id: 'foothold', progress: 0 }, aimSetAt: 0, aimMovedAt: AIM_COUNT_FROM_TICK };
  check(betterAim(ctx(stuck)) !== null, 'an aim that made no way for three minutes is changed');
  check(betterAim(ctx({ ...stuck, aim: { id: 'strait', progress: 60 }, aimMovedAt: tick - 20 })) === null, 'one that makes way is kept');
  const lost = { tick, aims, lanes, aim: { id: 'strait', progress: 60 }, aimSetAt: tick, aimMovedAt: tick, will: [60, 700], offer: { terms: 'demand', until: tick + 100 } };
  const gives = (chairs: object[], yields = true) => {
    orders.length = 0;
    thinkPresident(ctx({ ...lost, chairs }, yields));
    return orders.some((o) => o.type === 'ANSWER_PEACE' && o.accept);
  };
  const bots = view.chairs.map((q) => ({ ...q, bot: true }));
  check(gives(bots) && !gives(bots, false), 'some bots give in when the war is lost, others do not');
  check(!gives([{ ...bots[0], bot: false }, ...bots.slice(1)]), 'none does while a person sits in the cabinet');
}

export function checkTheatreChairs(): void {
  checkUnitLimit();
  checkOps();
  checkDeals();
  checkNeighbours();
  checkPresident();
  console.log('ok: theatreChairs: the limit on units, alerts and marks, what neighbours ask, how they begin, aims that are stuck and who gives in');
}
