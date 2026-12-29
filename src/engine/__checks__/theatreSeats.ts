/**
 * World Crisis, the cabinet (docs/theatre-design.md, sections 3, 4 and 7): chairs always have exactly one holder, whoever joins,
 * leaves, claims or falls silent; a bot's order planned before a handover is dropped; money goes through purses; and a whole
 * match of random comings and goings plays the same on two machines and as recorded in theatreGolden.json
 * (`tsx src/engine/__checks__/theatreSeats.ts --record` writes it anew).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ALL_CHAIRS,
  CHAIR_AIR,
  CHAIR_DEFENCE,
  CHAIR_FINANCE,
  CHAIR_GROUND,
  CHAIR_NAVY,
  CHAIR_OFFER,
  CHAIR_ORDER,
  CHAIR_PRESIDENT,
  DEFAULT_SHARES,
  JOIN_UNTIL_TICK,
  PEOPLE_PER_SIDE,
  TIME_LIMIT_TICKS,
  cabinetRoles,
  chairIndex,
  getTheatre,
  matchConfigFor,
  type CrisisPerson,
} from '@/config/theatre';
import { VACANT_ROLE_IDLE, isRolePartition } from '@/shared/roles';
import { RELAY_SEAT_ID, compareCommands, type GameCommand, type GameCommandInput, type MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { LocalAIDriver } from '../ai/LocalAIDriver';
import { Mulberry32 } from '../prng';
import type { SeatState } from '../types';
import golden from './theatreGolden.json';

const DELAY = 4;
const USA = 'n-usa';
const IRAN = 'n-iran';

function check(ok: unknown, what: string): asserts ok {
  if (ok) return;
  console.error(`FAIL: theatreSeats: ${what}`);
  process.exit(1);
}

type Order = GameCommandInput extends infer C ? (C extends { seq: number } ? Omit<C, 'seq'> : never) : never;

/** One machine: a simulation with its bots, stepped with what the relay would send. */
class Peer {
  readonly sim: Simulation;
  private readonly bots: LocalAIDriver;
  private seq = 0;

  constructor(config: MatchConfig) {
    this.sim = new Simulation(JSON.parse(JSON.stringify(config)) as MatchConfig);
    this.bots = LocalAIDriver.forSim(this.sim)!;
  }

  step(orders: readonly (readonly [string, Order])[] = []): void {
    const tick = this.sim.state.tick + 1;
    const commands = orders.map(([playerId, c]) => ({ ...c, playerId, tick, seq: this.seq++ }) as GameCommand).sort(compareCommands);
    this.sim.step(this.bots.merge(tick, commands));
    this.bots.afterStep(tick);
  }

  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
  }

  seat(id: string): SeatState {
    return this.sim.findSeat(id)!;
  }

  view(nation: string) {
    return this.sim.theatreView(nation)!;
  }

  purse(nation: string, chair: number): number {
    return this.view(nation).purses[chairIndex(chair)];
  }
}

const config = (people: readonly CrisisPerson[], seed = 122): MatchConfig =>
  matchConfigFor({
    def: getTheatre('proving'),
    matchId: 'CABINET',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: DELAY,
    people,
    vacantIds: ['usa', 'iran'].map((c) => Array.from({ length: PEOPLE_PER_SIDE - people.filter((p) => p.countryId === c).length }, (_, i) => `v-${c}-${i}`)) as [string[], string[]],
  });
const person = (id: string, countryId: string, chairs = 0): CrisisPerson => ({ id, name: id, countryId, chairs });
const join1 = (seat: string, roles: number, name = seat): readonly [string, Order] => [RELAY_SEAT_ID, { type: 'SEAT_JOINED', seat, name, roles }];
const left = (seat: string): readonly [string, Order] => [RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat }];

function checkPartition(sim: Simulation, when: string): void {
  sim.state.players.forEach((p, i) => {
    const seats = sim.state.seats.filter((s) => s.nationIndex === i);
    check(isRolePartition(seats.map((s) => s.roles), { all: ALL_CHAIRS }), `${when}: the chairs of ${p.id} are not held once each: ${seats.map((s) => `${s.id}=${s.roles}`).join(' ')}`);
    check(seats.every((s) => s.active || s.roles === 0), `${when}: an empty seat holds a chair`);
  });
}

function checkStart(): void {
  const start = cabinetRoles([0, CHAIR_AIR | CHAIR_NAVY, CHAIR_NAVY, 0]);
  check(start.people.join() === [CHAIR_DEFENCE, CHAIR_AIR | CHAIR_NAVY, 128, CHAIR_GROUND].join() && start.bot === (CHAIR_PRESIDENT | CHAIR_FINANCE | 64), 'claims stand and the others get what CHAIR_OFFER has left');
  const { sim } = new Peer(config([person('ann', 'usa', CHAIR_PRESIDENT)]));
  check(sim.state.seats.filter((s) => s.nationIndex === 0).length === 9, 'nine seats a side');
  check(sim.findSeat('ann')!.roles === CHAIR_PRESIDENT && sim.findSeat('ai-usa')!.roles === ALL_CHAIRS - CHAIR_PRESIDENT, 'the bot holds what Ann does not');
  let threw = false;
  try {
    new Simulation({ ...config([]), mapId: 'world' });
  } catch {
    threw = true;
  }
  check(threw, 'a theatre refuses another map');
}

function checkHandover(): void {
  const m = new Peer(config([person('ann', 'usa', CHAIR_PRESIDENT)]));
  const roles = (id: string) => m.seat(id).roles;
  m.step([join1('v-usa-0', CHAIR_FINANCE, 'Ben')]);
  check(roles('v-usa-0') === CHAIR_FINANCE && m.seat('v-usa-0').name === 'Ben', 'a joiner gets the chair he asked for');
  m.step([join1('v-usa-1', CHAIR_FINANCE)]);
  check(roles('v-usa-1') === CHAIR_OFFER[0], 'a joiner whose chair is taken gets the first offered one');
  m.step([['v-usa-1', { type: 'CLAIM_VACANT_ROLE', role: CHAIR_NAVY }]]);
  check(roles('v-usa-1') === (CHAIR_AIR | CHAIR_NAVY), 'a chair of the bot is taken at once');
  m.step([['v-usa-1', { type: 'CLAIM_VACANT_ROLE', role: CHAIR_FINANCE }]]);
  check(roles('v-usa-0') === CHAIR_FINANCE, 'a chair of somebody present is not');
  m.step([['ann', { type: 'ASSIGN_ROLE', seat: 'v-usa-1', role: CHAIR_FINANCE }]]);
  check(roles('v-usa-0') === CHAIR_FINANCE, "nobody's last chair is given away");
  m.step([['ann', { type: 'ASSIGN_ROLE', seat: 'ai-usa', role: CHAIR_NAVY }]]);
  check(roles('v-usa-1') === CHAIR_AIR && (roles('ai-usa') & CHAIR_NAVY) !== 0, 'the President hands a chair to the bot');
  m.step([['v-usa-0', { type: 'RELEASE_ROLE', role: CHAIR_FINANCE }], ['v-usa-1', { type: 'RELEASE_ROLE', role: CHAIR_NAVY }]]);
  check(roles('v-usa-0') === 0 && (roles('ai-usa') & CHAIR_FINANCE) !== 0, 'a chair is given back, but only by its holder');
  m.step([left('v-usa-1'), [RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat: 'ann', surrender: true }]]);
  check(roles('ai-usa') === ALL_CHAIRS && !m.sim.getPlayer(USA).defeated, 'everything returns to the bot, and leaving is not giving up');
  m.step([['ann', { type: 'CLAIM_VACANT_ROLE', role: CHAIR_AIR }], ['v-usa-0', { type: 'SEAT_JOINED', seat: 'ann', name: 'x', roles: 255 } as Order]]);
  check(roles('ann') === 0 && !m.seat('ann').active, 'an empty seat commands nothing, and only the relay seats people');

  // Eight people on seven others' chairs: the last one gets one of the richest person's.
  const full = new Peer(config([person('ann', 'usa', ALL_CHAIRS)]));
  full.step([join1('v-usa-0', 0)]);
  check(full.seat('v-usa-0').roles === CHAIR_AIR && full.seat('ann').roles === ALL_CHAIRS - CHAIR_AIR, 'with nothing left at the bot a joiner shares with who holds most');
  for (let i = 1; i < 7; i++) full.step([join1(`v-usa-${i}`, 0)]);
  check(full.sim.state.seats.every((s) => s.nationIndex !== 0 || s.kind === 'ai' || s.roles !== 0), 'eight people have a chair each');
  checkPartition(full.sim, 'eight people');
}

function checkIdle(): void {
  const m = new Peer(config([person('ann', 'usa', CHAIR_AIR), person('ben', 'usa', CHAIR_NAVY)]));
  m.run(1_000);
  m.step([join1('v-usa-0', CHAIR_GROUND)]);
  while (m.sim.state.tick < VACANT_ROLE_IDLE + 300) m.step(m.sim.state.tick % 500 === 0 ? [['ben', { type: 'PRESENT' }]] : []);
  check(m.seat('ann').roles === 0 && m.seat('ben').roles === CHAIR_NAVY && m.seat('v-usa-0').roles === CHAIR_GROUND, 'only who was silent for three minutes loses the chairs, counted from joining');
  m.step([['ann', { type: 'CLAIM_VACANT_ROLE', role: CHAIR_AIR }]]);
  check(m.seat('ann').roles === CHAIR_AIR, 'and takes them back with one press');
}

/** The Finance bot plans a budget DELAY ticks ahead; whoever takes the chair before that tick is not overruled. */
function checkDroppedPlan(): void {
  for (const takeOver of [false, true]) {
    const m = new Peer(config([person('ann', 'usa', CHAIR_PRESIDENT)]));
    m.run(50);
    const before = m.view(USA).shares.join();
    m.step([['ann', { type: 'ASK_CHAIR', chair: CHAIR_GROUND, ask: 'hold', target: { x: 20, y: 70 } }]]);
    const interval = 40;
    while ((m.sim.state.tick + chairIndex(CHAIR_FINANCE) * 5) % interval !== 0) m.step();
    m.step(takeOver ? [['ann', { type: 'CLAIM_VACANT_ROLE', role: CHAIR_FINANCE }]] : []);
    m.run(DELAY + 1);
    const moved = m.view(USA).shares.join() !== before;
    check(moved === !takeOver, takeOver ? "a bot's order planned before the handover was carried out" : 'the Finance bot favours who was asked for something');
  }
}

function checkMoney(): void {
  // People hold every chair that could fight, so that nothing but these orders happens.
  const people = [person('fin', 'iran', CHAIR_FINANCE), person('def', 'iran', CHAIR_DEFENCE), person('gro', 'iran', CHAIR_GROUND), person('air', 'iran', CHAIR_AIR | CHAIR_NAVY | CHAIR_PRESIDENT), person('nav', 'usa', CHAIR_NAVY | CHAIR_AIR | CHAIR_PRESIDENT | CHAIR_DEFENCE), person('usg', 'usa', CHAIR_GROUND)];
  const m = new Peer(config(people));
  const present = people.map((p) => [p.id, { type: 'PRESENT' }] as const);
  const at = (type: string, owner = IRAN) => m.sim.state.entities.find((e) => e.typeId === type && e.ownerId === owner)!;
  const units = (type: string, owner = IRAN) => m.sim.state.entities.filter((e) => e.typeId === type && e.ownerId === owner).length;
  m.step([['fin', { type: 'SET_BUDGET', shares: [100, 0, 0, 0, 0, 1] }], ['def', { type: 'SET_BUDGET', shares: [100, 0, 0, 0, 0, 0] }]]);
  check(m.view(IRAN).shares.join() === DEFAULT_SHARES.join(), 'a budget over 100 percent, or from another chair, is refused');
  m.step([['fin', { type: 'SET_BUDGET', shares: [50, 0, 0, 33, 0, 0] }]]);
  const before = [m.purse(IRAN, CHAIR_DEFENCE), m.purse(IRAN, CHAIR_AIR), m.view(IRAN).treasury];
  while (m.sim.state.tick < 100) m.step();
  const income = m.view(IRAN).income.reduce((n, l) => n + l.credits, 0);
  check(income === 200 && m.purse(IRAN, CHAIR_DEFENCE) - before[0] === 100 && m.purse(IRAN, CHAIR_AIR) - before[1] === 66 && m.view(IRAN).treasury - before[2] === 34, 'payday: each service its share, the rest to the treasury');

  m.step([['fin', { type: 'GRANT_FUNDS', chair: CHAIR_GROUND, amount: 1_000 }], ['fin', { type: 'GRANT_FUNDS', chair: CHAIR_GROUND, amount: 5_000 }]]);
  check(m.purse(IRAN, CHAIR_GROUND) === 2_000 && m.view(IRAN).treasury === 534, 'a grant moves money, but never more than there is');

  // Building: from the purse of the thing's chair, only by that chair, only where the ground is open.
  const army = at('army_base');
  const ground = m.purse(IRAN, CHAIR_GROUND);
  const tank = m.sim.getPlayer(IRAN).techTree.units.light_tank;
  m.step([
    ['gro', { type: 'BUILD_UNIT', producerId: army.id, unitTypeId: 'light_tank' }],
    ['air', { type: 'BUILD_UNIT', producerId: army.id, unitTypeId: 'light_tank' }],
    ['gro', { type: 'BUILD_UNIT', producerId: army.id, unitTypeId: 'ballistic_launcher' }],
    ['def', { type: 'SET_PRIORITY', chair: CHAIR_GROUND }],
  ]);
  check(army.productionQueue.join() === 'light_tank' && ground - m.purse(IRAN, CHAIR_GROUND) === tank.cost, 'a tank is ordered by Ground alone and paid from its purse');
  const tanks = units('light_tank');
  m.run(Math.ceil((tank.buildTimeTicks * 100) / 140) + 1);
  check(units('light_tank') === tanks + 1, 'the service with priority builds at 140 percent');

  const spot = { x: 74, y: 70 };
  const defence = m.purse(IRAN, CHAIR_DEFENCE);
  m.step([['def', { type: 'BUILD_STRUCTURE', structureTypeId: 'sam_point', position: spot }], ['gro', { type: 'BUILD_STRUCTURE', structureTypeId: 'sam_point', position: { x: 76, y: 70 } }]]);
  const sam = at('sam_point');
  check(sam && units('sam_point') === 1 && defence - m.purse(IRAN, CHAIR_DEFENCE) === m.sim.getPlayer(IRAN).techTree.structures.sam_point.cost, 'a battery is placed by Defence alone and paid from its purse');
  check(!m.sim.canPlaceStructure(IRAN, 'sam_point', { x: 26, y: 40 }) && m.sim.canPlaceStructure(USA, 'sam_point', { x: 34, y: 73 }) && m.sim.getBuildZone(USA)[73 * 128 + 34] === 1, 'only on open ground: at home or where bases were opened');
  m.step([['def', { type: 'SELL', structureId: army.id }], ['def', { type: 'SELL', structureId: sam.id }]]);
  check(army.hp > 0 && units('sam_point') === 0 && m.purse(IRAN, CHAIR_DEFENCE) > defence - 500, 'only what was bought can be sold');

  army.hp = Math.floor(army.maxHp * 0.3);
  m.step([['gro', { type: 'BUILD_UNIT', producerId: army.id, unitTypeId: 'rifleman' }]]);
  m.run(5);
  check(!army.productionActive, 'a base that is down builds nothing');
  m.step([['def', { type: 'REPAIR', structureIds: [army.id], enabled: true }]]);
  const men = units('rifleman');
  m.run(1_500);
  check(army.hp > army.maxHp * 0.4 && units('rifleman') === men + 1, 'and works again once Defence has repaired it');

  // The other side: ground forces from a base abroad, and a landing group with everybody aboard.
  const anchorage = at('fleet_anchorage', USA);
  check(m.sim.producedAt(m.sim.getPlayer(USA), at('air_base', USA)).includes('light_tank') && !m.sim.producedAt(m.sim.getPlayer(IRAN), at('air_base')).includes('light_tank'), 'an air base takes in ground forces only abroad');
  m.step([['nav', { type: 'BUILD_UNIT', producerId: anchorage.id, unitTypeId: 'landing_group' }], ['usg', { type: 'BUILD_UNIT', producerId: anchorage.id, unitTypeId: 'landing_group' }]]);
  check(anchorage.productionQueue.length === 1, 'a landing group is ordered by Ground');
  const ships = units('hover_transport', USA);
  while (anchorage.productionQueue.length > 0 && m.sim.state.tick < 9_000) m.step(m.sim.state.tick % 1_000 === 0 ? present : []);
  const ship = m.sim.state.entities.filter((e) => e.typeId === 'hover_transport' && e.ownerId === USA).at(-1)!;
  check(units('hover_transport', USA) === ships + 1 && m.sim.passengersOf(ship.id).length === 5, 'and comes with five aboard');
  check(m.sim.getStructureDef(m.sim.state.entities.find((e) => e.ownerId === 'neutral' && e.typeId === 'air_base') ?? at('air_base'))?.name === 'Air Base', "a state's own base has a name");
}

function checkRequests(): void {
  const m = new Peer(config([person('ann', 'usa', CHAIR_NAVY)]));
  const ask: Order = { type: 'ASK_CHAIR', chair: CHAIR_FINANCE, ask: 'money', target: { x: 5, y: 5 } };
  const had = m.purse(USA, CHAIR_NAVY);
  m.step([['ann', ask], ['ann', { type: 'ASK_CHAIR', chair: CHAIR_AIR, ask: 'money', target: { x: 5, y: 5 } }]]);
  check(m.view(USA).requests.length === 1 && m.view(IRAN).requests.length === 0, 'one request, and only its own side sees it');
  m.run(80);
  check(m.purse(USA, CHAIR_NAVY) === had + 600 && m.view(USA).requests.length === 0, 'the Finance bot grants the money that was asked for');
  check(m.view(USA).news.some((n) => n.kind === 'request_done') && !m.view(IRAN).news.some((n) => n.kind === 'request_done'), 'news stay with the side');
  m.step([['ann', ask]]);
  check(m.view(USA).requests.length === 0 && m.sim.theatreRefusal('ann', ask) !== null, 'but not twice within a minute');
}

/** Random joins, leaves, claims and orders, the way sixteen strangers would. `each` sees every tick's orders. */
function randomMatch(seed: number, ticks: number, peers: readonly Peer[], each: (tick: number) => void): void {
  const rng = new Mulberry32(seed);
  const { sim } = peers[0];
  const lead = Array.from({ length: PEOPLE_PER_SIDE * 2 }, (_, i) => `v-${i % 2 ? 'iran' : 'usa'}-${i >> 1}`);
  for (let t = 0; t < ticks; t++) {
    const orders: (readonly [string, Order])[] = [];
    if (rng.nextInt(40) === 0) {
      const id = lead[rng.nextInt(lead.length)];
      const seat = sim.findSeat(id)!;
      const role = CHAIR_ORDER[rng.nextInt(8)];
      const mates = lead.filter((o) => sim.findSeat(o)!.nationIndex === seat.nationIndex);
      const what = rng.nextInt(9);
      if (!seat.active) orders.push(join1(id, rng.nextInt(256)));
      else if (what === 0) orders.push(left(id));
      else if (what <= 2) orders.push([id, { type: 'CLAIM_VACANT_ROLE', role }]);
      else if (what === 3) orders.push([id, { type: 'RELEASE_ROLE', role }]);
      else if (what === 4) orders.push([id, { type: 'ASSIGN_ROLE', seat: mates[rng.nextInt(mates.length)], role }]);
      else if (what === 5) orders.push([id, { type: 'ASK_CHAIR', chair: CHAIR_FINANCE, ask: 'money', target: { x: 9, y: 9 } }]);
      else if (what === 6) orders.push([id, { type: 'SET_BUDGET', shares: Array.from({ length: 6 }, () => rng.nextInt(17)) }]);
      else {
        const own = sim.state.entities.filter((e) => e.ownerId === sim.state.players[seat.nationIndex].id);
        const e = own[rng.nextInt(own.length)];
        if (e.kind === 'unit') orders.push([id, { type: 'MOVE', unitIds: [e.id], target: { x: rng.nextInt(128), y: rng.nextInt(128) } }]);
        else orders.push([id, { type: 'BUILD_UNIT', producerId: e.id, unitTypeId: ['rifleman', 'missile_boat', 'drone_launcher'][rng.nextInt(3)] }]);
      }
    }
    for (const p of peers) p.step(orders);
    each(t);
  }
}

const SAMPLE_TICKS = 300;
const GOLDEN_TICKS = 6_000;
const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');

function goldenRun(seed: number): string[] {
  const out: string[] = [];
  const a = new Peer(config([], seed));
  const b = new Peer(config([], seed));
  const joined = new Map<string, number>();
  randomMatch(seed, GOLDEN_TICKS, [a, b], (t) => {
    checkPartition(a.sim, `random match ${seed}, tick ${t}`);
    for (const s of a.sim.state.seats) {
      if (s.kind === 'ai') continue;
      if (!s.active) joined.delete(s.id);
      else if (!joined.has(s.id)) {
        joined.set(s.id, t);
        check(s.roles !== 0, `${s.id} joined at ${t} without a chair`);
      }
    }
    if (t % 20 === 0) check(a.sim.checksum() === b.sim.checksum(), `two machines differ at tick ${t}`);
    if (t % SAMPLE_TICKS === 0) out.push(a.sim.stateHashParts().map(hex).join('.'));
  });
  check(joined.size > 5, 'the random match has people in it');
  return out;
}

const GOLDEN_SEEDS = [122, 20261214];

export function checkTheatreSeats(): void {
  checkStart();
  checkHandover();
  checkIdle();
  checkDroppedPlan();
  checkMoney();
  checkRequests();
  const want: Record<string, string[]> = golden;
  for (const seed of GOLDEN_SEEDS) {
    goldenRun(seed).forEach((h, i) => check(h === want[seed]?.[i], `seed ${seed} differs from theatreGolden.json at tick ${i * SAMPLE_TICKS}: ${want[seed]?.[i]} -> ${h}`));
  }
  // Two people who hold every chair and do nothing: war weariness alone does not decide it.
  const end = new Peer(config([person('ann', 'usa', ALL_CHAIRS), person('ben', 'iran', ALL_CHAIRS)]));
  const still = ['ann', 'ben'].map((id) => [id, { type: 'PRESENT' }] as const);
  // Neither do ships that meet, nor a friend who falls out with one of them.
  const { s } = (end.sim as unknown as { theatre: { s: { quarrels: unknown[] } } }).theatre;
  s.quarrels = [];
  while (end.sim.state.phase === 'running' && end.sim.state.tick <= TIME_LIMIT_TICKS) {
    for (const e of end.sim.state.entities) if (e.naval && e.kind === 'unit') e.hp = 0;
    end.step(end.sim.state.tick % 1_000 === 0 ? still : []);
  }
  const { reason } = end.sim.theatreOutcome() ?? {};
  check(end.sim.state.tick === TIME_LIMIT_TICKS && reason === 'time' && end.sim.state.winnerId === null && JOIN_UNTIL_TICK < TIME_LIMIT_TICKS, `a match nobody wins ends in a draw at the time limit: ${reason} at ${end.sim.state.tick}, will ${end.view(USA).will.join('/')}`);
  console.log(`theatreSeats: chairs, handover, idle, purses, requests; ${GOLDEN_SEEDS.length} random matches of ${GOLDEN_TICKS} ticks alike on two machines and as recorded`);
}

if (process.argv.includes('--record')) {
  const file = join(process.cwd(), 'src/engine/__checks__/theatreGolden.json');
  writeFileSync(file, `${JSON.stringify(Object.fromEntries(GOLDEN_SEEDS.map((s) => [s, goldenRun(s)])), null, 1)}\n`);
  console.log(`recorded ${file}`);
}
