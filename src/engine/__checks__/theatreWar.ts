/**
 * World Crisis, long-range war (docs/theatre-design.md, sections 9 to 13): what gets through air defence, weapons that arrive
 * together, reach and targets, a warning before every impact, hidden units, mines, will, aims and peace; and a random stream of
 * orders that plays the same on two machines.
 */
import {
  AIM_COUNT_FROM_TICK,
  AIM_IDS,
  ALL_CHAIRS,
  BATTERIES,
  CHAIR_AIR,
  CHAIR_DEFENCE,
  CHAIR_FINANCE,
  CHAIR_NAVY,
  FIRE_POLICIES,
  FLIGHTS,
  HYPERSONIC_READY_TICKS,
  MINES,
  OP_IDS,
  PEACE,
  PEOPLE_PER_SIDE,
  STATE_ACTS,
  STOCK,
  STOCK_IDS,
  UPKEEP,
  aimTakenOf,
  WILL_CAUSES,
  chairIndex,
  getTheatre,
  matchConfigFor,
  type BatteryId,
  type FlightKind,
} from '@/config/theatre';
import { compareCommands, type GameCommand, type MatchConfig, type TheatreId } from '@/shared/types';
import { Simulation } from '../Simulation';
import { LocalAIDriver } from '../ai/LocalAIDriver';
import { Mulberry32 } from '../prng';
import { airDefence, armBattery } from '../theatre/airDefence';
import { tileAt, type Field } from '../theatre/field';
import { flightPosition } from '../theatre/flights';
import { createTheatreState, type Flight } from '../theatre/state';
import type { TheatreOrder } from '../theatre/Theatre';
import { SUBTILES_PER_TILE as S, type Entity } from '../types';

const USA = 'n-usa';
const IRAN = 'n-iran';

function check(ok: unknown, what: string): asserts ok {
  if (ok) return;
  console.error(`FAIL: theatreWar: ${what}`);
  process.exit(1);
}

/** Both sides led by one person each, so that no bot disturbs what is measured; or by the bots alone. */
export function configOf(theatre: TheatreId, seed: number, people: boolean): MatchConfig {
  return matchConfigFor({
    def: getTheatre(theatre),
    matchId: 'WAR',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 4,
    people: people ? ['usa', 'iran'].map((c) => ({ id: c, name: c, countryId: c, chairs: ALL_CHAIRS })) : [],
    vacantIds: ['usa', 'iran'].map((c) => Array.from({ length: PEOPLE_PER_SIDE - (people ? 1 : 0) }, (_, i) => `v-${c}-${i}`)) as [string[], string[]],
  });
}

export class War {
  readonly sim: Simulation;
  private readonly bots: LocalAIDriver;
  private seq = 0;

  constructor(config: MatchConfig) {
    this.sim = new Simulation(JSON.parse(JSON.stringify(config)) as MatchConfig);
    this.bots = LocalAIDriver.forSim(this.sim)!;
  }

  step(orders: readonly (readonly [string, TheatreOrder])[] = []): void {
    const tick = this.sim.state.tick + 1;
    const here = tick % 1_000 === 0 ? this.sim.state.seats.filter((s) => s.kind === 'human' && s.active).map((s) => [s.id, { type: 'PRESENT' }] as const) : [];
    const commands = [...orders, ...here].map(([playerId, c]) => ({ ...c, playerId, tick, seq: this.seq++ }) as GameCommand).sort(compareCommands);
    this.sim.step(this.bots.merge(tick, commands));
    this.bots.afterStep(tick);
  }

  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
  }

  view(nation: string) {
    return this.sim.theatreView(nation)!;
  }

  one(type: string, owner: string): Entity {
    const e = this.sim.state.entities.find((o) => o.typeId === type && o.ownerId === owner && o.hp > 0);
    check(e, `no ${type} of ${owner}`);
    return e;
  }

  refused(seat: string, order: TheatreOrder): boolean {
    return this.sim.theatreRefusal(seat, order) !== null;
  }
}
const proving = (seed = 126) => new War(configOf('proving', seed, true));

// --- air defence -----------------------------------------------------------------------------

/** What the document's table says gets through, for a target beside the batteries. */
const THROUGH: readonly { kind: FlightKind; count: number; by: readonly BatteryId[]; left: number }[] = [
  { kind: 'drone', count: 6, by: ['point'], left: 1.4 },
  { kind: 'drone', count: 12, by: ['point'], left: 7.0 },
  { kind: 'drone', count: 24, by: ['point'], left: 19 },
  { kind: 'drone', count: 12, by: ['medium'], left: 8.1 },
  { kind: 'drone', count: 12, by: ['long'], left: 12 },
  { kind: 'drone', count: 12, by: ['point', 'medium'], left: 3.2 },
  { kind: 'cruise', count: 8, by: ['point'], left: 5.6 },
  { kind: 'cruise', count: 8, by: ['medium'], left: 5.6 },
  { kind: 'cruise', count: 8, by: ['long'], left: 4.3 },
  { kind: 'cruise', count: 8, by: ['point', 'medium'], left: 3.2 },
  { kind: 'cruise', count: 16, by: ['point', 'medium', 'long'], left: 7.4 },
  { kind: 'ballistic', count: 4, by: ['point'], left: 4 },
  { kind: 'ballistic', count: 4, by: ['long'], left: 0.3 },
  { kind: 'ballistic', count: 8, by: ['long'], left: 3.5 },
  { kind: 'ballistic', count: 2, by: ['medium'], left: 1.3 },
  { kind: 'ballistic', count: 6, by: ['medium', 'long'], left: 1.0 },
  { kind: 'strike_jet', count: 4, by: ['medium'], left: 3.0 },
  { kind: 'strike_jet', count: 8, by: ['long'], left: 3.5 },
  { kind: 'strike_jet', count: 8, by: ['point', 'medium', 'long'], left: 2.0 },
];
const RUNS = 400;
/** One that does not exist among them. */
const STATE_IDS = [...getTheatre('proving').states.map((s) => s.id), 'nowhere'];

/** The rule itself, with nothing else in the world: batteries on one spot, one flight straight at it. */
function through(kind: FlightKind, count: number, by: readonly BatteryId[], seed: number, alert = false): number {
  const s = createTheatreState(getTheatre('proving'), seed);
  s.sides[1].policy = 'all';
  if (alert) s.sides[1].alert = { x: 60, y: 0, untilTick: 1e9 };
  const from = 60 * S;
  const ticks = Math.ceil(from / FLIGHTS[kind].speed);
  const entities = by.map((id, i) => {
    const e = { id: i + 1, kind: 'unit', typeId: id, ownerId: IRAN, x: from, y: 0, hp: 1, maxHp: 1, complete: true, transportId: null, tileW: 1, tileH: 1 } as unknown as Entity;
    armBattery(e, id, true);
    return e;
  });
  const f: Flight = { id: 1, kind, side: 0, sourceId: -1, count, launched: count, phase: 'out', x0: 0, y0: 0, x1: from, y1: 0, legStart: 0, legEnd: ticks, arriveAt: ticks, via: null, target: { x: 60, y: 0 }, targetId: null, loiterUntil: -1, trackedUntil: [0, 1e9], warned: true, shots: 0 };
  s.flights.push(f);
  let tick = 0;
  const field = {
    s,
    get tick() {
      return tick;
    },
    host: { state: { entities }, defOf: (e: Entity) => ({ airDefence: e.typeId }) },
    sideOf: () => 1,
    tell: () => undefined,
    loseWill: () => undefined,
  } as unknown as Field;
  for (; tick <= ticks; tick++) airDefence(field, () => undefined);
  return f.count;
}

/** Percent of the President's missiles that get past a long-range battery on alert. */
export function hypersonicThrough(): number {
  let past = 0;
  for (let i = 0; i < RUNS; i++) past += through('hypersonic', 1, ['long'], 7_919 * i + 1, true);
  return Math.round((past * 100) / RUNS);
}

function checkAirDefence(): void {
  for (const { kind, count, by, left } of THROUGH) {
    let sum = 0;
    for (let i = 0; i < RUNS; i++) sum += through(kind, count, by, 7_919 * i + count);
    const mean = sum / RUNS;
    check(Math.abs(mean - left) <= Math.max(0.35, left * 0.15), `${count} ${kind} against ${by.join(' + ')}: ${mean.toFixed(2)} get through, the table says ${left}`);
  }
  // Magazines empty and fill again.
  const m = proving();
  const sam = m.one('sam_medium', IRAN);
  sam.battery!.rounds = 0;
  const { upkeep } = m.view(IRAN);
  const purse = m.view(IRAN).purses[chairIndex(CHAIR_DEFENCE)];
  m.run(BATTERIES.medium.refillTicks * 4 - 20);
  check(sam.battery!.rounds >= 3 && m.view(IRAN).upkeep < upkeep + UPKEEP.income * 3 && m.view(IRAN).purses[chairIndex(CHAIR_DEFENCE)] > purse, 'rounds are loaded one by one, from the line for upkeep');
  sam.hp = Math.floor(sam.maxHp * 0.3);
  const rounds = sam.battery!.rounds;
  m.run(300);
  check(sam.battery!.rounds === rounds, 'not while the battery is down');
}

// --- launches --------------------------------------------------------------------------------

function checkLaunch(): void {
  const m = proving();
  m.step();
  const carrier = m.one('carrier', USA);
  const ship = m.one('destroyer', USA);
  const cc = m.one('command_centre', IRAN);
  const air = m.one('air_base', IRAN);
  const middle = (e: Entity) => ({ x: Math.floor(e.x / S) + (e.tileW >> 1), y: Math.floor(e.y / S) + (e.tileH >> 1) });
  const jets: TheatreOrder = { type: 'LAUNCH', sourceIds: [carrier.id], weapon: 'strike_jet', count: 4, target: middle(air), targetId: air.id };
  const loads = m.sim.theatreRefusal('usa', jets);
  check(loads === null, `jets reach the air base: ${loads}`);
  check(m.refused('usa', { ...jets, weapon: 'fighter', target: middle(cc), targetId: cc.id }), 'a fighter does not reach the command centre: it is too far');
  check(m.refused('usa', { ...jets, sourceIds: [air.id] }), "nobody launches from the enemy's base");
  check(m.refused('usa', { type: 'LAUNCH', sourceIds: [carrier.id], weapon: 'strike_jet', count: 2, target: { x: 26, y: 40 } }), 'a neutral state is no target');
  check(m.refused('usa', { type: 'LAUNCH', sourceIds: [carrier.id], weapon: 'hypersonic', count: 1, target: middle(air) }), 'the hypersonic missile is not launched like the others');
  const launcher = m.one('ballistic_launcher', IRAN);
  check(m.refused('usa', { type: 'LAUNCH', sourceIds: [ship.id], weapon: 'cruise', count: 1, target: middle(launcher), targetId: launcher.id }), 'nobody aims at a launcher he has not seen');
  check(m.sim.theatreRefusal('usa', { type: 'LAUNCH', sourceIds: [carrier.id], weapon: 'recon_drone', count: 1, target: { x: 26, y: 40 } }) === null, 'eyes may go anywhere');

  // Drones first, then missiles with them: one arrival.
  m.step([['usa', { type: 'LAUNCH', sourceIds: [carrier.id], weapon: 'drone', count: 5, target: middle(air), targetId: air.id }]]);
  const drones = m.view(USA).flights.find((f) => f.kind === 'drone')!;
  check(drones && drones.count === 5 && carrier.load![0] === 3, 'the drones left the deck');
  m.run(60);
  m.step([['usa', { type: 'LAUNCH', sourceIds: [ship.id], weapon: 'cruise', count: 2, target: middle(air), targetId: air.id, withId: drones.id }], ['usa', jets]]);
  const both = m.view(USA).flights.filter((f) => f.kind !== 'strike_jet');
  check(both.length === 2 && both[0].arriveAt === both[1].arriveAt, 'weapons sent together arrive together');
  while (m.view(USA).flights.some((f) => f.kind === 'strike_jet' && f.phase !== 'back') && m.sim.state.tick < 2_000) m.step();
  check(m.view(USA).flights.some((f) => f.kind === 'strike_jet') || m.view(USA).news.some((n) => n.kind === 'aircraft_lost'), 'jets that are left fly home');
  while (m.view(USA).flights.length && m.sim.state.tick < 3_000) m.step();
  const hurt = air.hp < air.maxHp;
  check(hurt && m.view(USA).news.some((n) => n.kind === 'impact'), 'what got through did damage');
  check(m.view(IRAN).contacts.some((c) => c.typeId === 'fleet_anchorage' && c.site), 'where bases stand is known to all');

  // Reloading takes from the store.
  const stock = m.view(USA).stock.drone;
  m.run(FLIGHTS.drone.reloadTicks + 10);
  check(m.view(USA).stock.drone < 24 && m.view(USA).stock.drone <= stock, 'loads come from the store');
  const money = m.view(USA).purses[chairIndex(CHAIR_AIR)];
  m.step([['usa', { type: 'BUY', item: 'drone', count: 3 }]]);
  check(money - m.view(USA).purses[chairIndex(CHAIR_AIR)] === 3 * STOCK.drone.cost, 'and the store is filled from the purse');

  // The President's missile.
  const strike: TheatreOrder = { type: 'USE_POWER', powerId: 'hypersonic', target: middle(cc) };
  check(m.refused('usa', strike), 'not before it is ready');
  while (m.sim.state.tick < HYPERSONIC_READY_TICKS) m.step();
  check(!m.refused('usa', strike), 'ready after seven minutes');
  const hp = cc.hp;
  m.step([['usa', strike]]);
  m.run(400);
  check(cc.hp < hp && hp - cc.hp <= cc.maxHp * 0.6 && m.refused('usa', strike), 'it takes at most 60 percent, and is loaded anew');
}

/** What flies at something that is gone goes on to the next target its side knows, and to nothing it does not. */
function checkNextTarget(): void {
  for (const [near, type, name] of [[5, 'command_centre', 'near'], [20, 'command_centre', 'far'], [5, 'ballistic_launcher', 'hidden']] as const) {
    const m = proving();
    m.step();
    const carrier = m.one('carrier', USA);
    const air = m.one('air_base', IRAN);
    const other = m.one(type, IRAN);
    for (const e of m.sim.state.entities) if (e.ownerId === IRAN && e !== air && e !== other) e.hp = 0;
    other.x = other.prevX = air.x + near * S;
    other.y = other.prevY = air.y;
    m.run(5);
    const target = { x: Math.floor(air.x / S) + 1, y: Math.floor(air.y / S) + 1 };
    m.step([['usa', { type: 'LAUNCH', sourceIds: [carrier.id], weapon: 'drone', count: 5, target, targetId: air.id }]]);
    const drones = () => m.view(USA).flights.find((f) => f.kind === 'drone' && f.phase !== 'ready');
    while (!drones() && m.sim.state.tick < 200) m.step();
    m.run(30);
    check(drones()?.targetId === air.id, `${name}: the drones left for the air base`);
    air.hp = 0;
    m.step();
    const { contacts } = (m.sim as unknown as { theatre: { s: ReturnType<typeof createTheatreState> } }).theatre.s.sides[0];
    const c = contacts.find((o) => o.id === other.id);
    check(!c === (name === 'hidden'), `${name}: what the side knows of ${type}`);
    // Where it stands is known, not that it was moved for this check.
    if (c) Object.assign(c, { x: Math.floor(other.x / S) + 1, y: Math.floor(other.y / S) + 1 });
    contacts.splice(0, contacts.length, ...contacts.filter((o) => o.id === other.id));
    m.run(25);
    const goal = drones()?.targetId;
    check(goal === (name === 'near' ? other.id : air.id), `${name}: the drones go to ${goal}, the next base is ${other.id}, the lost one ${air.id}`);
  }
}

/** A destroyer that hears a submarine sinks it before it is sunk, though barely when it lies right beside it: torpedoes are made for large ships. */
function checkHunters(): void {
  const m = new War(configOf('gulf', 126, true));
  m.step();
  const ship = m.one('destroyer', USA);
  const sub = m.one('submarine', IRAN);
  for (const e of m.sim.state.entities) if (e !== ship && e !== sub) e.hp = 0;
  sub.x = sub.prevX = ship.x + 4 * S;
  sub.y = sub.prevY = ship.y;
  const from = m.sim.state.tick;
  while (sub.hp > 0 && ship.hp > 0 && m.sim.state.tick < from + 1_200) m.step();
  check(sub.hp <= 0 && ship.hp > 0, `after ${m.sim.state.tick - from} ticks: submarine ${sub.hp}, destroyer ${ship.hp}/${ship.maxHp}`);
  console.log(`  a destroyer sinks a submarine beside it in ${((m.sim.state.tick - from) / 20).toFixed(0)} s and keeps ${Math.round((ship.hp * 100) / ship.maxHp)}% of itself`);
}

// --- seeing ----------------------------------------------------------------------------------

function checkSight(): void {
  const m = proving();
  m.step();
  const launcher = m.one('ballistic_launcher', IRAN);
  const sub = m.one('submarine', USA);
  const boat = m.one('missile_boat', IRAN);
  // Six tiles off, in plain sight: hidden. Three: seen.
  boat.x = boat.prevX = sub.x + 5 * S;
  boat.y = boat.prevY = sub.y;
  m.run(5);
  check(m.sim.getVisibility(IRAN)[Math.floor(sub.y / S) * m.sim.state.width + Math.floor(sub.x / S)] === 2 && !m.sim.canSee(IRAN, sub) && m.sim.isHiddenFrom(IRAN, sub) && !m.sim.isHiddenFrom(USA, sub), 'a submarine is not seen from five tiles');
  check(m.sim.canSee(USA, boat) && m.sim.canSee(USA, sub), 'but it sees, and its own side sees it');
  boat.x = boat.prevX = sub.x + 2 * S;
  m.run(4);
  check(m.sim.canSee(IRAN, sub), 'from two tiles it is');

  const home = m.one('fleet_anchorage', USA);
  const at = { x: Math.floor(home.x / S) + 1, y: Math.floor(home.y / S) + 1 };
  check(!m.view(USA).contacts.some((c) => c.id === launcher.id), 'the launcher is unknown');
  m.step([['iran', { type: 'LAUNCH', sourceIds: [launcher.id], weapon: 'ballistic', count: 2, target: at, targetId: home.id }]]);
  const f = m.view(IRAN).flights.find((o) => o.kind === 'ballistic');
  check(f && !m.view(USA).flights.length, 'nobody sees a missile being prepared');
  while (m.sim.state.tick < f.legStart) m.step();
  check(m.view(USA).flights.length === 1 && m.view(USA).contacts.some((c) => c.id === launcher.id) && m.view(USA).news.some((n) => n.kind === 'launch_seen'), 'its launch is seen from space, and where it came from');
  const pos = flightPosition(m.view(USA).flights[0], m.sim.state.tick + 10);
  check(pos.x !== launcher.x || pos.y !== launcher.y, 'and it flies');
  m.step([['usa', { type: 'SET_FIRE_POLICY', policy: 'hold' }]]);
  check(m.view(USA).policy === 'hold' && m.view(IRAN).policy === 'save', 'each side has its own rule for its batteries');
}

/** Bot matches: whoever is hit was warned, and hidden units are never seen by who must not see them. */
function checkWarnings(): void {
  let impacts = 0;
  for (const seed of [11, 12]) {
    const m = new War(configOf('gulf', seed, false));
    const warned = new Set<string>();
    let lit: { x: number; y: number; radiusTiles: number }[][] = [[], []];
    while (m.sim.state.tick < 7_000 && m.sim.state.phase === 'running') {
      m.step();
      for (const [i, id] of [USA, IRAN].entries()) {
        for (const n of m.view(id).news.filter((o) => o.tick === m.sim.state.tick)) {
          if (n.kind === 'siren' || n.kind === 'launch_seen') warned.add(`${i}:${n.x},${n.y}`);
          if (n.kind !== 'leaked') continue;
          impacts++;
          // What moves may be hit a tile or two from where the siren said.
          const near = [...warned].some((w) => {
            const [side, x, y] = w.split(/[:,]/).map(Number);
            return side === i && Math.max(Math.abs(x - n.x!), Math.abs(y - n.y!)) <= 14;
          });
          check(near, `seed ${seed}, tick ${n.tick}: ${n.id} hit at ${n.x},${n.y} without a warning`);
        }
      }
      // What a satellite, a team or a drone that was shot down saw is lit for the few ticks until sight is worked out again.
      if (m.sim.state.tick % 40 === 36) lit = [USA, IRAN].map((id) => [...m.view(id).watches, ...m.view(id).flights.flatMap((f) => (f.own && f.phase !== 'ready' && FLIGHTS[f.kind].seesTiles ? [{ ...tileAt(flightPosition(f, m.sim.state.tick)), radiusTiles: FLIGHTS[f.kind].seesTiles ?? 0 }] : []))]);
      if (m.sim.state.tick % 40 !== 0) continue;
      for (const e of m.sim.state.entities) {
        const def = e.kind === 'unit' ? m.sim.getUnitDef(e) : undefined;
        if (!def?.stealth || (e.exposedUntil ?? 0) > m.sim.state.tick - 4) continue;
        const enemy = e.ownerId === USA ? IRAN : USA;
        if (!m.sim.canSee(enemy, e)) continue;
        const close = m.sim.state.entities.some((o) => o.ownerId === enemy && (o.x - e.x) ** 2 + (o.y - e.y) ** 2 <= (12 * S) ** 2);
        const drone = m.view(enemy).flights.some((q) => q.own && FLIGHTS[q.kind].seesTiles);
        const watched = [...lit[enemy === USA ? 0 : 1], ...m.view(enemy).watches].some((w) => (w.x * S - e.x) ** 2 + (w.y * S - e.y) ** 2 <= ((w.radiusTiles + 2) * S) ** 2);
        check(close || drone || watched, `seed ${seed}: ${e.typeId} ${e.id} is seen by nobody's eyes`);
      }
    }
  }
  check(impacts > 20, `only ${impacts} impacts in the bot matches`);
}

// --- mines, will, aims, peace -----------------------------------------------------------------

function checkMines(): void {
  const m = proving();
  m.step();
  const lane = getTheatre('proving').lanes[0];
  const boats = m.sim.state.entities.filter((e) => e.typeId === 'missile_boat').map((e) => e.id);
  const order: TheatreOrder = { type: 'LAY_MINES', unitIds: boats, target: { x: lane.x, y: lane.y } };
  check(m.sim.theatreRefusal('iran', order) === null && m.refused('usa', order), 'who has a boat may lay mines');
  const purse = m.view(IRAN).purses[chairIndex(CHAIR_NAVY)];
  m.step([['iran', order]]);
  check(m.view(IRAN).purses[chairIndex(CHAIR_NAVY)] === purse, 'mines are paid for when they are laid');
  while (!m.view(IRAN).minefields.length && m.sim.state.tick < 2_000) m.step();
  check(m.view(IRAN).minefields.length === 1 && m.view(USA).minefields.length === 0, 'the enemy does not see the field');
  const ship = m.one('destroyer', USA);
  const spot = m.view(IRAN).minefields[0];
  ship.x = ship.prevX = (spot.x + 1) * S;
  ship.y = ship.prevY = spot.y * S;
  m.step();
  check(m.view(USA).minefields.length === 1, 'until a ship is near');
  for (const e of m.sim.state.entities) if (e.ownerId === IRAN && e.naval) e.hp = 0;
  m.run(MINES.sweepTicks * MINES.perField + 100);
  check(m.view(IRAN).minefields.length === 0, 'a destroyer that waits beside it sweeps it');
}

function checkEnd(): void {
  const m = proving();
  m.step([['usa', { type: 'SET_AIM', aim: 'blockade' }], ['iran', { type: 'SET_AIM', aim: 'foothold' }]]);
  check(m.view(USA).aim?.id === 'blockade' && m.view(IRAN).aim === null && m.view(IRAN).foeAim === null, 'an aim is one of the side, and secret');
  check(m.refused('usa', { type: 'SET_AIM', aim: 'disarm' }), 'and not changed at once');
  check(m.refused('usa', { type: 'OFFER_PEACE', terms: 'truce' }), 'no peace in the first minutes');
  // Iran's terminals are down: nothing is sold, and the blockade counts.
  for (const e of m.sim.state.entities) if (e.typeId === 'oil_terminal') e.hp = 1;
  while (m.sim.state.tick < AIM_COUNT_FROM_TICK - 20) m.step();
  check(m.view(USA).aim?.progress === 0 && m.view(IRAN).aim?.id === 'strait', 'time counts later, and who does not choose gets the first aim');
  while ((m.view(USA).aim?.progress ?? 100) < 50 && m.sim.state.tick < 9_000) m.step();
  check(m.view(IRAN).foeAim?.id === 'blockade', 'half way it is known');
  while (m.view(USA).aim && m.sim.state.tick < 12_000) m.step();
  check(m.view(USA).aims.find((a) => a.id === 'blockade')?.progress === 100 && m.view(IRAN).willLost[1][WILL_CAUSES.indexOf('aim')] === aimTakenOf(m.view(IRAN).def.sides[1]), 'an aim that is reached costs the enemy will');
  check(m.sim.state.tick >= PEACE.fromTick, 'by now they may talk');
  m.step([['iran', { type: 'OFFER_PEACE', terms: 'demand' }]]);
  check(m.view(USA).offer?.terms === 'demand' && m.refused('usa', { type: 'ANSWER_PEACE', accept: true }), 'a side that is not nearly lost cannot give up');
  m.step([['usa', { type: 'ANSWER_PEACE', accept: false }], ['usa', { type: 'OFFER_PEACE', terms: 'demand' }]]);
  check(m.view(USA).offer === null && m.view(USA).ownOffer !== null, 'one offer was refused, the other made');

  const t = proving();
  while (t.sim.state.tick < PEACE.fromTick) t.step();
  t.step([['usa', { type: 'OFFER_PEACE', terms: 'truce' }]]);
  t.step([['iran', { type: 'ANSWER_PEACE', accept: true }]]);
  check(t.sim.state.phase !== 'running' && t.sim.state.winnerId === null && t.sim.theatreOutcome()?.reason === 'peace', 'two Presidents end it with a truce');
}

// --- anything at all --------------------------------------------------------------------------

/** Orders without sense, right and wrong, from both sides, beside the bots; both machines must agree. */
function checkRandomOrders(): void {
  const a = new War(configOf('proving', 77, true));
  const b = new War(configOf('proving', 77, true));
  const rng = new Mulberry32(4_711);
  const pick = <T,>(list: readonly T[]): T => list[rng.nextInt(list.length)];
  const tile = () => ({ x: rng.nextInt(132) - 2, y: rng.nextInt(132) - 2 });
  const kinds = Object.keys(FLIGHTS) as FlightKind[];
  let flew = 0;
  const ran = new Set<string>();
  for (let t = 0; t < 6_000; t++) {
    const orders: (readonly [string, TheatreOrder])[] = [];
    if (t === 0) for (const s of ['usa', 'iran']) orders.push([s, { type: 'RELEASE_ROLE', role: CHAIR_FINANCE }]);
    if (rng.nextInt(12) === 0) {
      const seat = pick(['usa', 'iran']);
      const all = a.sim.state.entities;
      const mine = all.filter((e) => e.ownerId === `n-${seat}`);
      const sources = mine.filter((e) => e.load);
      const what = rng.nextInt(14);
      if (what < 5 && sources.length) {
        const target = rng.nextInt(2) ? pick(all).id : undefined;
        orders.push([seat, { type: 'LAUNCH', sourceIds: [pick(sources).id, pick(sources).id, pick(all).id], weapon: pick(kinds), count: rng.nextInt(9), target: tile(), ...(target ? { targetId: target } : {}), ...(rng.nextInt(4) ? {} : { via: tile() }), ...(rng.nextInt(3) ? {} : { withId: rng.nextInt(200) }) }]);
      } else if (what === 5) orders.push([seat, { type: 'BUY', item: pick(STOCK_IDS), count: rng.nextInt(5) }]);
      else if (what === 6) orders.push([seat, { type: 'LAY_MINES', unitIds: mine.filter((e) => e.naval).map((e) => e.id), target: tile() }]);
      else if (what === 7) orders.push([seat, { type: 'SET_FIRE_POLICY', policy: pick(FIRE_POLICIES) }]);
      else if (what === 8) orders.push([seat, { type: 'SET_AIM', aim: pick(AIM_IDS) }]);
      else if (what === 9) orders.push([seat, { type: 'ASK_STATE', stateId: pick(STATE_IDS), act: pick(STATE_ACTS) }]);
      else if (what === 9 && rng.nextInt(3) === 0) orders.push([seat, { type: 'ACCEPT_DEAL', dealId: a.view(seat === 'usa' ? USA : IRAN).deals[0]?.id ?? rng.nextInt(400) }]);
      else if (what === 10) orders.push([seat, rng.nextInt(2) ? { type: 'TRADE_PACT', stateId: pick(STATE_IDS), on: rng.nextInt(3) > 0 } : { type: 'SEND_AID', stateId: pick(STATE_IDS), tier: rng.nextInt(4) }]);
      else if (what === 11 || what === 12) {
        const crews = a.view(`n-${seat}`).crews;
        orders.push([seat, { type: 'RUN_OP', op: pick(OP_IDS), stateId: pick(STATE_IDS), targetId: crews.length && rng.nextInt(2) ? pick(crews).id : pick(all).id, target: tile() }]);
      } else if (mine.length) orders.push([seat, { type: 'MOVE', unitIds: [pick(mine).id], target: tile(), attackMove: true }]);
    }
    a.step(orders);
    b.step(orders);
    a.view(USA).ops.forEach((o) => ran.add(o.op));
    a.view(IRAN).ops.forEach((o) => ran.add(o.op));
    flew = Math.max(flew, a.view(USA).flights.length);
    if (t % 20 === 0) check(a.sim.checksum() === b.sim.checksum(), `two machines differ at tick ${t}`);
  }
  check(flew > 2, 'something flew');
  check(ran.size >= 6, `only ${[...ran].join(', ')} were tried`);
}

export function checkTheatreWar(): void {
  checkAirDefence();
  checkLaunch();
  checkNextTarget();
  checkHunters();
  checkSight();
  checkMines();
  checkEnd();
  checkWarnings();
  checkRandomOrders();
  console.log(`theatreWar: ${THROUGH.length} rows of the air-defence table, launches, sight, warnings, mines, will, aims and peace; random orders alike on two machines`);
}
