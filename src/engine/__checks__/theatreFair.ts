/**
 * World Crisis, rules that keep a war open (docs/theatre-design.md, sections 7, 9, 12 and 13): ships hold the strait and mines
 * alone do not, upkeep never leaves the Defence Minister without a choice, debts are paid, friends stay for a while, and the war
 * grows instead of dying down.
 */
import { AIMS, AIM_COUNT_FROM_TICK, CHAIR_DEFENCE, DEALS, GRANT_KEPT_TICKS, GRANT_NOTICE_TICKS, HOMELAND_INCOME, INCOME_TICKS, MINES, REBUILD_TICKS, STOCK, STOCK_IDS, THEATRE_STRUCTURES, UPKEEP, WAR_ECONOMY, chairIndex, getTheatre, priceOf } from '@/config/theatre';
import { isHost } from '../theatre/state';
import { move } from '../theatre/states';
import { SUBTILES_PER_TILE as S, type Entity } from '../types';
import { Desk } from './theatreStates';
import { hypersonicThrough } from './theatreWar';

const USA = 'n-usa';
const IRAN = 'n-iran';
const DEFENCE = chairIndex(CHAIR_DEFENCE);
const [KWT, , OMN] = [0, 1, 2];

function check(ok: unknown, what: string): asserts ok {
  if (ok) return;
  console.error(`FAIL: theatreFair: ${what}`);
  process.exit(1);
}

function put(e: Entity, x: number, y: number): void {
  e.x = e.prevX = x * S;
  e.y = e.prevY = y * S;
}

function checkStrait(): void {
  const d = new Desk();
  const lane = d.s.def.lanes[0];
  const ships = d.sim.state.entities.filter((e) => e.naval && e.kind === 'unit');
  const boats = ships.filter((e) => e.typeId === 'missile_boat');
  const sub = ships.find((e) => e.typeId === 'submarine')!;
  const destroyer = ships.find((e) => e.typeId === 'destroyer')!;
  // Nobody shoots: what is asked is who holds the lane.
  for (const e of ships) if (!boats.includes(e) && e !== sub && e !== destroyer) e.hp = 0;
  const calm = (n: number) => {
    for (let i = 0; i < n; i++) {
      for (const e of [...boats, sub, destroyer]) if (e.hp > 0) e.hp = e.maxHp;
      d.step();
    }
  };
  d.step([['iran', { type: 'SET_AIM', aim: 'strait' }]]);
  d.s.minefields.push(...[0, 1, 2].map((i) => ({ id: 9_000 + i, side: 1 as const, x: lane.x - 2 + i, y: lane.y, left: MINES.perField })));
  boats.forEach((b) => put(b, lane.x - 30, lane.y - 20));
  while (d.sim.state.tick < AIM_COUNT_FROM_TICK) calm(1);
  const ticks = () => d.s.sides[1].aimTicks[d.s.def.sides[1].aims.indexOf('strait')];
  calm(INCOME_TICKS);
  check(d.view(USA).lanes[0].closed[0] && ticks() === 0, 'mines close the strait to trade, but nobody holds it with mines alone');
  boats.forEach((b, i) => put(b, lane.x + i, lane.y - 3));
  calm(INCOME_TICKS * 2);
  const held = ticks();
  check(held > 0, 'with boats beside them time counts');
  put(sub, lane.x - 4, lane.y + 2);
  sub.moveTarget = null;
  calm(INCOME_TICKS * 2);
  check(ticks() === held && d.view(USA).lanes[0].closed[0], `one enemy submarine in the lane stops the count, closed or not: ${held} -> ${ticks()}`);
  const forces = d.view(USA).lanes[0].forces;
  check(forces[0].ships === 2 && forces[1].fields === 3 && forces[1].weight > forces[0].weight, 'both sides know how the lane stands');
  const unseen = d.view(IRAN).lanes[0].forces[0];
  check(unseen.ships === 0 || d.sim.canSee(IRAN, sub), 'but a hidden submarine is not told of');
  // Swept while it waits beside them.
  put(destroyer, lane.x - 1, lane.y + 1);
  destroyer.moveTarget = null;
  const from = d.sim.state.tick;
  while (d.s.minefields.length && d.sim.state.tick < from + 3_000) calm(1);
  check(d.sim.state.tick - from <= MINES.sweepTicks * MINES.perField + 60, `a destroyer clears three fields in ${Math.round((d.sim.state.tick - from) / 20)} s`);
  check(AIMS.strait.ticks > INCOME_TICKS * 10, 'and the aim takes minutes');
}

function checkUpkeep(): void {
  const d = new Desk();
  const own = d.s.sides[1];
  const battery = THEATRE_STRUCTURES.sam_point.cost;
  check(UPKEEP.purseKeeps >= battery, 'what upkeep leaves alone buys a battery');
  const sam = d.site('sam_main');
  own.purses[DEFENCE] = 5_000;
  own.shares = [0, 0, 0, 0, 0, 0];
  own.upkeep = 0;
  for (let i = 0; i < 6_000; i++) {
    sam.battery!.rounds = 0;
    own.upkeep = 0;
    d.step();
  }
  check(own.purses[DEFENCE] >= battery && own.purses[DEFENCE] < 5_000, `however much is shot, the Minister can still decide on something: ${own.purses[DEFENCE]}`);
  const kept = own.purses[DEFENCE];
  own.purses[DEFENCE] = 0;
  own.upkeep = 1_000;
  sam.battery!.rounds = 0;
  sam.battery!.refillAt = 0;
  d.run(400);
  check(sam.battery!.rounds > 0 && own.purses[DEFENCE] === 0 && kept > 0, 'and with an empty purse the batteries are still loaded');
}

function checkDebt(): void {
  const d = new Desk();
  const { s } = d;
  const p = d.sim.state.players[0];
  const lend = () => {
    s.deals = [{ id: 7_000 + s.nextId++, side: 0, deal: 'loan', state: OMN, untilTick: d.sim.state.tick + 60 }];
    return { type: 'ACCEPT_DEAL', dealId: s.deals[0].id } as const;
  };
  s.states[OMN].pact[0] = true;
  s.states[OMN].standing[0] = 40;
  const all = () => p.credits + s.sides[0].purses.reduce((a, b) => a + b, 0) - s.sides[0].debt;
  // The same war twice: once with a loan that cannot be paid when it is due, once without.
  const twin = new Desk();
  const q = twin.sim.state.players[0];
  twin.s.states[OMN].pact[0] = true;
  twin.s.states[OMN].standing[0] = 40;
  d.step([['usa', lend()]]);
  twin.step();
  check(d.refused('usa', lend()), 'nobody lends to who owes');
  s.deals = [];
  p.credits -= DEALS.loan.now;
  const spent = DEALS.loan.now;
  s.dues = s.dues.map((o) => ({ ...o, tick: d.sim.state.tick + 1 }));
  const treasury = p.credits;
  p.credits = 0;
  d.step();
  twin.step();
  check(s.sides[0].debt === -DEALS.loan.later && !s.states[OMN].pact[0] && s.states[OMN].standing[0] < 40, 'who cannot pay owes it all, loses the pact and goodwill');
  p.credits = treasury;
  while (s.sides[0].debt > 0 && d.sim.state.tick < 6_000) {
    s.deals = [];
    twin.s.deals = [];
    d.step();
    twin.step();
  }
  check(s.sides[0].debt === 0, 'it is taken from the income until it is paid');
  const without = q.credits + twin.s.sides[0].purses.reduce((a, b) => a + b, 0);
  check(all() + spent < without, `a default never leaves a side richer: ${all() + spent} with the loan, ${without} without`);
}

function checkFriends(): void {
  const d = new Desk();
  const { s, theatre } = d;
  const omn = s.states[OMN];
  omn.standing[0] = 60;
  d.step([['usa', { type: 'ASK_STATE', stateId: 'omn', act: 'base' }]]);
  const from = d.sim.state.tick;
  move(theatre, OMN, 0, -20);
  check(omn.standing[0] === 50, 'an ally that lends its bases forgives half');
  omn.standing[0] = -50;
  d.run(GRANT_KEPT_TICKS.firm - GRANT_NOTICE_TICKS - 100);
  check(omn.grant[0] === 2 && omn.endsAt[0] < 0, 'whatever happens, it keeps its word for some minutes');
  omn.standing[0] = -50;
  while (omn.grant[0] >= 2 && d.sim.state.tick < from + 9_000) d.step();
  const kept = d.sim.state.tick - from;
  check(kept >= GRANT_KEPT_TICKS.firm && kept <= GRANT_KEPT_TICKS.firm + 60, `but not for ever: ${kept}`);
  check(GRANT_KEPT_TICKS.swing < GRANT_KEPT_TICKS.firm && getTheatre('gulf').states.filter((n) => n.swing).map((n) => n.id).join() === 'qat,omn,irq', 'three states change sooner');

  // Bases that burn are no broken friendship.
  const k = new Desk();
  const kwt = k.s.states[KWT];
  k.site('kwt_air').hp = 0;
  k.site('kwt_sea').hp = 0;
  k.run(40);
  check(kwt.grant[0] === 2 && !isHost(kwt, 0) && k.view(USA).states[KWT].rebuildAt > 0, 'a host without a base counts for nobody');
  k.run(REBUILD_TICKS + 40);
  check(isHost(kwt, 0) && k.theatre.basesOf(KWT).some((e) => e.ownerId === USA), 'and its new bases are open to its guest again');
}

function checkGrowth(): void {
  const gulf = getTheatre('gulf');
  const worth = (i: number, stock: Partial<Record<(typeof STOCK_IDS)[number], number>>) => STOCK_IDS.reduce((n, id) => n + (stock[id] ?? 0) * priceOf(gulf.sides[i], id), 0);
  for (const i of [0, 1]) {
    const waves = gulf.sides[i].reserves.map((r) => worth(i, r.stock));
    check(waves.length >= 3 && waves.every((w, k) => k === 0 || w > waves[k - 1]), `${gulf.sides[i].countryId}: every wave of reserves is larger than the last: ${waves.join(', ')}`);
    check(gulf.sides[i].reserves.filter((r) => r.ships?.length).length >= 3, `${gulf.sides[i].countryId}: warships come with them, so that the war at sea goes on`);
  }
  check(gulf.sides[1].arms[0] === 'ballistic' && !gulf.sides[1].arms.includes('strike_jet') && gulf.sides[0].arms[0] === 'strike_jet', 'one side fights with missiles, the other with jets');
  check(priceOf(gulf.sides[1], 'ballistic') < STOCK.ballistic.cost && priceOf(gulf.sides[0], 'ballistic') === STOCK.ballistic.cost, 'each at its own prices');
  check(WAR_ECONOMY.at(-1)!.credits === HOMELAND_INCOME && WAR_ECONOMY.every((w, k) => k === 0 || (w.from < WAR_ECONOMY[k - 1].from && w.credits < WAR_ECONOMY[k - 1].credits)), 'the homeland gives more the longer it lasts');
  const d = new Desk();
  const r = d.s.def.sides[0].reserves[0];
  while (d.sim.state.tick < r.tick - 1) d.step();
  const cruise = STOCK_IDS.indexOf('cruise');
  const before = d.s.sides[0].stock[cruise];
  d.step();
  check(d.s.sides[0].stock[cruise] === before + r.stock.cruise! && d.view(USA).news.some((n) => n.kind === 'reserves') && !d.view(IRAN).news.some((n) => n.kind === 'reserves'), 'reserves arrive on time, and only their side is told');
}

export function checkTheatreFair(): void {
  checkStrait();
  checkUpkeep();
  checkDebt();
  checkFriends();
  checkGrowth();
  const past = hypersonicThrough();
  check(past >= 90, `the hypersonic missile gets past a long-range battery on alert ${past} times in 100`);
  console.log(`ok: theatreFair: ships hold the strait, upkeep leaves a choice, debts are paid, friends stay, the war grows; the hypersonic missile gets through ${past} times in 100`);
}
