/**
 * World Crisis, neighbours and operations (docs/theatre-design.md, section 12): what moves a state's standing and by how much, what
 * it grants and takes back, pacts and aid, and each operation when it works and when it is found out.
 */
import { CABINET_ROLES, commandAllowed } from '@/shared/roles';
import {
  AID_EVERY_TICKS,
  AID_TIERS,
  CHAIR_FINANCE,
  CHAIR_INTEL,
  CHAIR_SPECIAL,
  COUNTER_SPY,
  DECOY,
  DRIFT_TICKS,
  FIRM_FAULT_PCT,
  ENVOY,
  GARRISON,
  GRANT_NEEDS,
  GRANT_NOTICE_TICKS,
  GRANT_SLACK,
  INFLUENCE,
  LANE_CLOSE_WEIGHT,
  OFFENCE,
  OPS,
  OP_IDS,
  PACT,
  PACT_INCOME,
  RAID_GUARDS,
  REBUILD_TICKS,
  SABOTAGE,
  SATELLITE,
  SHORE,
  SPOT,
  SUPPLY_INCOME,
  TROOPS_MEND,
  WARN,
  WILL,
  WILL_CAUSES,
  chairIndex,
  getTheatre,
  type OpId,
} from '@/config/theatre';
import { isDown } from '../theatre/field';
import { laneWeights } from '../theatre/money';
import { isHost } from '../theatre/state';
import { envoyGain, overfly, struck } from '../theatre/states';
import type { Theatre } from '../theatre/Theatre';
import { guards } from '../theatre/troops';
import { SUBTILES_PER_TILE as S, type Entity } from '../types';
import { War, configOf } from './theatreWar';

const USA = 'n-usa';
const IRAN = 'n-iran';
const [KWT, IRQ, OMN] = [0, 1, 2];

function check(ok: unknown, what: string): asserts ok {
  if (ok) return;
  console.error(`FAIL: theatreStates: ${what}`);
  process.exit(1);
}

/** A quiet field, one person on each side, with a hand on the hidden state. */
export class Desk extends War {
  readonly theatre: Theatre;
  constructor(seed = 127) {
    super(configOf('proving', seed, true));
    this.theatre = (this.sim as unknown as { theatre: Theatre }).theatre;
    this.step();
  }
  get s() {
    return this.theatre.s;
  }
  site(id: string): Entity {
    const spec = getTheatre('proving').sites.find((q) => q.id === id)!;
    const e = this.sim.state.entities.find((o) => o.kind === 'structure' && Math.floor(o.x / S) === spec.x && Math.floor(o.y / S) === spec.y);
    check(e, `no ${id}`);
    return e;
  }
  /** Runs to the next tick divisible by this. */
  until(every: number): void {
    do this.step();
    while (this.sim.state.tick % every !== 0);
  }
  /** Orders an operation and runs until it is over: whether it worked. */
  operate(seat: 'usa' | 'iran', order: { op: OpId; stateId?: string; targetId?: number; target?: { x: number; y: number } }): boolean {
    const no = this.sim.theatreRefusal(seat, { type: 'RUN_OP', ...order });
    check(no === null, `${order.op} is refused: ${no}`);
    const from = this.sim.state.tick;
    this.step([[seat, { type: 'RUN_OP', ...order }]]);
    while (this.view(`n-${seat}`).ops.some((o) => o.op === order.op) && this.sim.state.tick < from + 3_000) this.step();
    const end = this.view(`n-${seat}`).news.findLast((n) => n.id === order.op && n.tick > from && (n.kind === 'op_done' || n.kind === 'op_failed'));
    check(end, `${order.op} never ends`);
    return end.kind === 'op_done';
  }
}

/** Plays it on one field after another until the dice gave the wanted end. */
function whenever(want: boolean, play: (d: Desk) => boolean): Desk {
  for (let seed = 1; seed <= 40; seed++) {
    const d = new Desk(seed);
    if (play(d) === want) return d;
  }
  check(false, `40 fields and it never ${want ? 'worked' : 'failed'}`);
}

const ask = (stateId: string, act: 'envoy' | 'overflight' | 'base' | 'supply' | 'warn') => ({ type: 'ASK_STATE', stateId, act }) as const;

// --- standing --------------------------------------------------------------------------------

function checkStanding(): void {
  const d = new Desk();
  const { s } = d;
  const omn = s.states[OMN];
  // Envoys.
  d.step([['usa', ask('omn', 'envoy')]]);
  check(d.view(USA).states[OMN].envoyAt > 0 && d.view(IRAN).states[OMN].envoyAt < 0, 'an envoy travels, and the enemy does not know');
  check(d.refused('usa', ask('irq', 'envoy')) && !d.refused('iran', ask('irq', 'envoy')), 'one envoy of a side at a time');
  d.run(ENVOY.ticks - 1);
  const before = omn.standing[0];
  d.step();
  check(omn.standing[0] === before + ENVOY.gain && d.view(USA).states[OMN].envoyGain === ENVOY.gain - ENVOY.less && envoyGain(9) === ENVOY.least, 'each envoy to the same state brings less');

  // A warning.
  const [own, foe] = omn.standing;
  d.step([['usa', ask('omn', 'warn')]]);
  check(omn.standing[0] === own - WARN.own && omn.standing[1] === foe - WARN.enemy && d.refused('usa', ask('kwt', 'warn')), 'a warning costs the enemy more, and is not given twice');

  // Aid.
  const money = d.view(USA).treasury;
  const had = omn.standing[0];
  d.step([['usa', { type: 'SEND_AID', stateId: 'omn', tier: 1 }]]);
  check(omn.standing[0] === had + AID_TIERS[1].standing && money - d.view(USA).treasury === AID_TIERS[1].cost, 'aid is paid from the treasury');
  check(d.refused('usa', { type: 'SEND_AID', stateId: 'omn', tier: 0 }) && d.refused('usa', { type: 'SEND_AID', stateId: 'irq', tier: 2 }) && d.refused('usa', { type: 'SEND_AID', stateId: 'irq', tier: 7 }), 'not twice at once, and not beyond what is there');
  const aided = d.sim.state.tick;

  // Pacts.
  s.states[IRQ].standing[0] = PACT.needs - 1;
  check(d.refused('usa', { type: 'TRADE_PACT', stateId: 'irq', on: true }), 'nobody trades with whom he does not like');
  const income = () => d.view(USA).income.reduce((n, l) => n + l.credits, 0);
  const poor = income();
  s.states[OMN].standing[0] = 20;
  d.step([['usa', { type: 'TRADE_PACT', stateId: 'omn', on: true }]]);
  check(income() === poor + PACT_INCOME, 'a pact pays');
  d.until(PACT.everyTicks);
  const after = omn.standing[0];
  check(after === 20 + PACT.gain || after === 20 + PACT.gain - 1, `and brings the two together: ${after}`);
  omn.standing[0] = -1;
  d.run(20);
  check(!d.view(USA).states[OMN].pact[0], 'until they fall out');

  d.run(Math.max(0, aided + AID_EVERY_TICKS - d.sim.state.tick));
  check(!d.refused('usa', { type: 'SEND_AID', stateId: 'omn', tier: 0 }), 'a minute later they take aid again');

  // Drift.
  s.states[IRQ].standing[1] = 60;
  // A question nobody answers would cost goodwill too.
  do {
    s.deals = [];
    d.run(1);
  } while (d.sim.state.tick % DRIFT_TICKS !== 0);
  check(s.states[IRQ].standing[1] === 59, 'time brings a state back to where it began');
}

function checkOffences(): void {
  const d = new Desk();
  const { s, theatre } = d;
  const set = (v: number) => s.states.forEach((n) => ((n.standing = [v, v]), (n.grudge = [0, 0])));
  const all = (side: 0 | 1) => s.states.map((n) => n.standing[side]).join();
  const at = (x: number, y: number) => ({ x: (x + 1) * S, y: (y + 1) * S });

  set(50);
  struck(theatre, 1, at(100, 106), false);
  check(all(1) === [50 - OFFENCE.struck.elsewhere, 50 - OFFENCE.struck.elsewhere, 50 - OFFENCE.struck.here].join() && all(0) === '50,50,50', `whoever hits a state that has nothing to do with it answers to all: ${all(1)}`);
  set(50);
  struck(theatre, 1, at(32, 68), true);
  check(all(1) === `${50 - OFFENCE.guestStruck.here},50,50` && s.states[KWT].standing[0] === 50 - (OFFENCE.guestStruck.here * OFFENCE.guestStruck.userPct * FIRM_FAULT_PCT) / 10_000, 'a strike on a guest is held against both');
  for (let i = 0; i < 9; i++) struck(theatre, 1, at(32, 68), true);
  check(s.states[KWT].standing[1] === 50 - OFFENCE.mostAMinute, 'up to so much a minute');
  set(50);
  overfly(theatre, 0, 'cruise', at(100, 100), null, { x: 100, y: 112 });
  check(all(0) === `50,50,${50 - OFFENCE.overflown.here}`, 'a flight without leave');
  s.states[OMN].grant[0] = 1;
  overfly(theatre, 0, 'cruise', at(100, 100), null, { x: 100, y: 112 });
  overfly(theatre, 1, 'ballistic', at(100, 100), null, { x: 100, y: 112 });
  check(all(0) === `50,50,${50 - OFFENCE.overflown.here}` && all(1) === '50,50,50', 'with leave it costs nothing, and what leaves the air crosses nobody');

  // Ground units where nobody asked them.
  s.states[OMN].grant[0] = 0;
  const squad = d.sim.state.entities.find((e) => e.ownerId === IRAN && e.typeId === 'rifleman')!;
  d.until(OFFENCE.trespass.everyTicks);
  set(50);
  squad.x = squad.prevX = 101 * S;
  squad.y = squad.prevY = 112 * S;
  d.until(OFFENCE.trespass.everyTicks);
  check(all(1) === [50 - OFFENCE.trespass.elsewhere, 50 - OFFENCE.trespass.elsewhere, 50 - OFFENCE.trespass.here].join(), `soldiers without leave: ${all(1)}`);
}

// --- grants ----------------------------------------------------------------------------------

function checkGrants(): void {
  const d = new Desk();
  const { s } = d;
  const omn = s.states[OMN];
  // What friends bear for how long is asked in theatreFair.ts.
  const release = () => (omn.givenAt[0] = -1);
  const base = d.site('omn_air');
  check(base.ownerId !== USA && d.refused('usa', ask('omn', 'overflight')), 'nothing for nothing');
  omn.standing[0] = GRANT_NEEDS[2];
  check(d.refused('usa', ask('omn', 'supply')), 'supply comes after bases');
  d.step([['usa', ask('omn', 'base')]]);
  check(base.ownerId === USA && d.site('omn_bat').ownerId === USA && base.load !== undefined && d.view(USA).states[OMN].grant[0] === 2, 'its bases are at your service');
  check(d.view(IRAN).news.some((n) => n.kind === 'enemy_hosted' && n.id === 'omn'), 'the enemy hears of it');
  omn.standing[1] = 100;
  check(d.refused('iran', ask('omn', 'overflight')) && d.refused('iran', ask('omn', 'base')), 'nobody hosts both');

  omn.standing[0] = GRANT_NEEDS[3];
  const before = d.view(USA).income.reduce((n, l) => n + l.credits, 0);
  const tank = d.sim.state.entities.find((e) => e.ownerId === IRAN && e.typeId === 'light_tank')!;
  d.step([['usa', ask('omn', 'supply')]]);
  check(d.view(USA).income.reduce((n, l) => n + l.credits, 0) === before + SUPPLY_INCOME, 'supply is worth money');
  // A tank of the USA beside the base.
  tank.ownerId = USA;
  tank.x = tank.prevX = base.x + 6 * S;
  tank.y = tank.prevY = base.y + S;
  tank.hp = Math.floor(tank.maxHp / 2);
  d.run(200);
  check(tank.hp > tank.maxHp / 2, 'and repairs what stands beside its bases');

  // Something of our own there, and then the friendship ends.
  const at = [...Array(256).keys()].map((i) => ({ x: base.x / S - 8 + (i % 16), y: base.y / S - 8 + (i >> 4) })).find((p) => d.sim.canPlaceStructureIgnoringFunds(USA, 'sam_point', p));
  check(at, 'there is room beside the base');
  d.step([['usa', { type: 'BUILD_STRUCTURE', structureTypeId: 'sam_point', position: at }]]);
  const own = d.sim.state.entities.find((e) => e.typeId === 'sam_point' && e.ownerId === USA);
  check(own, 'and it may be built there');
  const level = () => d.view(USA).states[OMN].grant[0];
  const lost = () => d.view(USA).willLost[0][WILL_CAUSES.indexOf('politics')];
  release();
  omn.standing[0] = GRANT_NEEDS[2] - GRANT_SLACK;
  d.run(40);
  check(omn.endsAt[0] > 0 && level() === 3, 'less than supply needs: a minute of notice');
  omn.standing[0] = GRANT_NEEDS[3];
  d.run(40);
  check(omn.endsAt[0] < 0, 'which is taken back when the friendship mends');
  omn.standing[0] = -40;
  d.run(GRANT_NOTICE_TICKS + 40);
  check(level() === 0 && base.ownerId !== USA && base.hp > 0 && !d.sim.state.entities.includes(own) && lost() === WILL.grantLost, 'then the bases go back, what was built there is sold, and it hurts at home');
  check(d.view(USA).news.some((n) => n.kind === 'grant_ending') && d.view(USA).news.some((n) => n.kind === 'grant_lost'), 'nobody is surprised');
  check(d.sim.state.entities.includes(tank), 'the army has a minute to go');
  d.run(GRANT_NOTICE_TICKS + OFFENCE.trespass.everyTicks);
  check(!d.sim.state.entities.includes(tank), 'and is then sent home');

  // Without a base there is nothing to open.
  const k = new Desk();
  k.site('kwt_air').hp = 0;
  k.site('kwt_sea').hp = 0;
  k.run(40);
  check(!isHost(k.s.states[KWT], 0) && k.refused('usa', ask('kwt', 'base')), 'a state without a base has none to give');
}

// --- operations ------------------------------------------------------------------------------

const at = (e: Entity) => ({ x: Math.floor(e.x / S), y: Math.floor(e.y / S) });

function checkOperations(): void {
  const rules = new Desk();
  const radar = rules.site('rad_main');
  const special = { type: 'RUN_OP', op: 'sabotage', targetId: radar.id } as const;
  check(!rules.refused('usa', special) && rules.refused('usa', { ...special, targetId: rules.site('post_coast').id }) && rules.refused('usa', { ...special, targetId: rules.site('omn_air').id }), 'a base of the enemy, and no other');
  const hidden = rules.one('ballistic_launcher', IRAN);
  check(rules.refused('usa', { ...special, targetId: hidden.id }) && rules.refused('usa', { type: 'RUN_OP', op: 'rescue', targetId: 1 }), 'a launcher is no base, and nobody waits to be rescued');
  check(rules.refused('usa', { type: 'RUN_OP', op: 'decoy', target: at(radar) }) && !rules.refused('iran', { type: 'RUN_OP', op: 'decoy', target: { x: 70, y: 70 } }), 'false launchers stand on friendly ground');
  const [spec, intel] = [CHAIR_SPECIAL, CHAIR_INTEL].map(chairIndex);
  rules.s.sides[0].purses[intel] = OPS.trace.cost - 1;
  check(rules.refused('usa', { type: 'RUN_OP', op: 'trace', target: { x: 70, y: 70 } }), 'nothing without money');
  rules.s.sides[0].purses[spec] = 5_000;
  const purse = rules.view(USA).purses[spec];
  rules.step([radar, rules.site('oil_1'), rules.site('oil_2'), rules.site('sea_main')].map((e) => ['usa', { type: 'RUN_OP', op: 'sabotage', targetId: e.id }] as const));
  check(rules.view(USA).ops.length === 3 && purse - rules.view(USA).purses[spec] === 3 * OPS.sabotage.cost, 'three at a time, each paid when it leaves');
  check(rules.view(USA).flights.filter((f) => f.kind === 'raid_helo').length === 3, 'each goes by helicopter');
  rules.s.flights.length = 0;
  rules.run(1);
  check(rules.view(USA).ops.length === 0 && rules.view(USA).news.filter((n) => n.kind === 'op_failed').length === 3, 'without the helicopter there is no operation');

  const done = whenever(true, (d) => {
    d.site('sam_main').hp = 0;
    return d.operate('usa', { op: 'sabotage', targetId: d.site('rad_main').id });
  });
  const r = done.site('rad_main');
  check(r.maxHp - r.hp === Math.floor((r.maxHp * SABOTAGE.damagePct) / 100) && isDown(r), `sabotage: ${r.hp} of ${r.maxHp}`);
  r.hp = r.maxHp;
  done.run(SABOTAGE.downTicks - 40);
  check(isDown(r), 'for a minute it does nothing, however well it is repaired');
  done.run(60);
  check(!isDown(r), 'then it works again');
  const again = whenever(true, (d) => {
    d.site('sam_main').hp = 0;
    d.site('rad_main').hp = 5;
    return d.operate('usa', { op: 'sabotage', targetId: d.site('rad_main').id });
  });
  check(again.site('rad_main').hp > 0, 'it never destroys');

  const seen = whenever(true, (d) => d.operate('usa', { op: 'spot', target: { x: 80, y: 66 } }));
  check(seen.view(USA).watches[0]?.radiusTiles === SPOT.radiusTiles && seen.view(IRAN).watches.length === 0, 'a team that watches');
  seen.run(8); // the fog follows a few ticks later
  check(seen.sim.canSee(USA, seen.one('ballistic_launcher', IRAN)), 'sees even what hides');

  const sat = new Desk();
  check(sat.operate('usa', { op: 'satellite', target: { x: 78, y: 62 } }), 'a satellite always works');
  sat.run(8);
  check(sat.view(USA).watches[0].radiusTiles === SATELLITE.radiusTiles && sat.sim.canSee(USA, sat.one('ballistic_launcher', IRAN)) && sat.refused('usa', { type: 'RUN_OP', op: 'satellite', target: { x: 60, y: 60 } }), 'and comes round once a minute');
  sat.run(SATELLITE.ticks + 10);
  check(sat.view(USA).watches.length === 0, 'it moves on');

  const traced = whenever(true, (d) => d.operate('usa', { op: 'trace', target: { x: 78, y: 62 } }));
  check(traced.view(USA).contacts.filter((c) => c.typeId.endsWith('_launcher')).length === 2, 'two launchers were found');

  const swayed = whenever(true, (d) => ((d.s.states[OMN].standing = [20, 25]), d.operate('usa', { op: 'influence', stateId: 'omn' })));
  check(swayed.s.states[OMN].standing.join() === [20 + INFLUENCE.own, 25 - INFLUENCE.enemy].join(), 'influence moves both');
  const caught = whenever(false, (d) => ((d.s.states[OMN].standing = [20, 25]), d.operate('usa', { op: 'influence', stateId: 'omn' })));
  check(caught.s.states[OMN].standing.join() === [20 - INFLUENCE.caught, 25].join() && caught.view(IRAN).news.some((n) => n.kind === 'spy_caught'), 'a spy who is caught does harm');

  // Counter-spies.
  let failed = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const d = new Desk(seed);
    d.s.sides[1].guardUntil = 99_999;
    if (!d.operate('usa', { op: 'influence', stateId: 'omn' })) failed++;
  }
  const expected = 60 * (1 - (OPS.influence.chancePct - COUNTER_SPY.lessPct) / 100);
  check(Math.abs(failed - expected) <= 12, `against counter-spies ${failed} of 60 fail, not about ${expected}`);
  const g = new Desk();
  check(g.operate('iran', { op: 'counter_spy' }) && g.view(IRAN).guardUntil > g.sim.state.tick && g.refused('iran', { type: 'RUN_OP', op: 'counter_spy' }), 'they work for a while');

  // A false launcher.
  const f = new Desk();
  check(f.operate('iran', { op: 'decoy', target: { x: 70, y: 70 } }), 'a false launcher stands');
  const c = f.view(USA).contacts.find((o) => o.x === 70 && o.y === 70);
  check(c && DECOY.types.includes(c.typeId) && f.view(IRAN).decoys.length === 1 && !('decoys' in f.view(USA) && f.view(USA).decoys.length), 'the enemy takes it for a real one');
  const jet = f.sim.theatreRefusal('usa', { type: 'LAUNCH', sourceIds: [f.one('carrier', USA).id], weapon: 'strike_jet', count: 2, target: { x: 70, y: 70 }, targetId: c.id });
  check(jet === null, `and may strike it: ${jet}`);
  f.site('sam_main').hp = 0;
  f.step([['usa', { type: 'LAUNCH', sourceIds: [f.one('carrier', USA).id], weapon: 'strike_jet', count: 4, target: { x: 70, y: 70 }, targetId: c.id }]]);
  while (f.view(IRAN).decoys.length && f.sim.state.tick < 3_000) f.step();
  check(f.view(IRAN).news.some((n) => n.kind === 'decoy_hit') && !f.view(USA).contacts.some((o) => o.id === c.id), 'what was sent at it is wasted');

  // A crew comes home.
  const home = whenever(true, (d) => {
    d.s.crews.push({ id: 900, side: 0, x: 60, y: 100, untilTick: d.sim.state.tick + 2_400 });
    d.s.sides[0].will = 500;
    return d.operate('usa', { op: 'rescue', targetId: 900 });
  });
  check(home.view(USA).crews.length === 0 && home.view(USA).will[0] >= 500 + WILL.crewHome, 'a crew that comes home gives heart');
}

// --- troops ----------------------------------------------------------------------------------

/** A quiet field whose hosts are at rest, and this many soldiers of a nation at a place. */
function post(d: Desk, nation: string, n: number, x: number, y: number): Entity[] {
  const squad = d.sim.state.entities.filter((e) => e.ownerId === IRAN && e.typeId === 'rifleman' && e.hp > 0).slice(0, n);
  check(squad.length === n, `no ${n} soldiers`);
  squad.forEach((e, i) => {
    e.ownerId = nation;
    e.x = e.prevX = (x + i) * S;
    e.y = e.prevY = y * S;
  });
  return squad;
}

function checkTroops(): void {
  // Whoever hosts the enemy, and more where his troops stand guard.
  const d = new Desk();
  const { s } = d;
  const omn = s.states[OMN];
  const base = d.site('omn_air');
  const [bx, by] = [Math.floor(base.x / S), Math.floor(base.y / S)];
  omn.standing[0] = 60;
  s.states.forEach((n, i) => i !== OMN && (n.grant[0] = 0));
  d.step([['usa', ask('omn', 'base')]]);
  omn.givenAt[0] = -1;
  const politics = () => d.view(IRAN).willLost[1][WILL_CAUSES.indexOf('politics')];
  const hosts = () => s.states.filter((n) => n.grant[0] >= 2).length;
  const start = politics();
  d.until(WILL.hostedTicks);
  const alone = politics();
  check(alone - start === WILL.hosted * hosts(), `a host of the enemy costs ${WILL.hosted}: ${alone - start}`);
  post(d, USA, GARRISON.units, bx + 4, by + 5);
  d.until(WILL.hostedTicks);
  check(politics() - alone === WILL.hosted * (hosts() - 1) + WILL.garrisoned, `and ${WILL.garrisoned} where his troops stand guard: ${politics() - alone}`);

  // A garrison is patience, and answers for the strikes on it.
  omn.standing[0] = GRANT_NEEDS[2] - GRANT_SLACK - 1;
  d.run(40);
  check(omn.endsAt[0] < 0, 'a state with a garrison bears more');
  omn.standing[0] = GRANT_NEEDS[2] - GRANT_SLACK - GARRISON.slack - 1;
  d.run(40);
  check(omn.endsAt[0] > 0, 'but not everything');
  omn.standing = [60, 60];
  omn.grudge = [0, 0];
  struck(d.theatre, 1, { x: base.x + S, y: base.y + S }, true);
  check(omn.standing[0] === 60 && omn.standing[1] === 60 - OFFENCE.guestStruck.here, 'a guarded guest is not blamed for a strike');

  // Troops mend what they stand beside.
  base.hp = Math.floor(base.maxHp / 2);
  const before = base.hp;
  d.until(TROOPS_MEND.everyTicks);
  check(base.hp === before + Math.floor((base.maxHp * TROOPS_MEND.permille) / 1000), 'troops patch the base beside them');

  // The shore of a lane.
  const lane = d.theatre.s.def.lanes[0];
  const weigh = (at: number, n: number, owner = USA) =>
    laneWeights(lane, Array.from({ length: n }, () => ({ ...d.one('rifleman', IRAN), ownerId: owner, x: (lane.x + at) * S, y: lane.y * S })), [d.sim.state.players[0], d.sim.state.players[1]], []);
  const edge = lane.radius + SHORE.beyondTiles - 1;
  check(weigh(edge, SHORE.units)[0] === 1 && weigh(edge, 40)[0] === SHORE.most && weigh(edge, SHORE.units - 1)[0] === 0 && weigh(edge + 3, 40)[0] === 0 && weigh(edge, SHORE.units, IRAN)[1] === 1, 'troops on the shore weigh in the lane, up to so much');
  check(SHORE.most < LANE_CLOSE_WEIGHT, 'and never close it alone');

  // A raid is seen by the troops there.
  check(guards(d.theatre, 0, { x: bx + 4, y: by + 5 }) === GARRISON.units * RAID_GUARDS.lessPct && guards(d.theatre, 1, { x: bx + 4, y: by + 5 }) === 0, 'troops spot a raid');

  // What was razed is built again.
  const k = new Desk();
  k.site('kwt_air').hp = 0;
  k.site('kwt_sea').hp = 0;
  k.run(60);
  const up = () => k.sim.state.entities.filter((e) => e.kind === 'structure' && k.theatre.basesOf(KWT).includes(e) && k.theatre.host.defOf(e)?.airDefence === undefined).length;
  check(up() === 0, 'nothing stands');
  k.run(REBUILD_TICKS + 60);
  check(up() === 2 && k.view(USA).news.some((n) => n.kind === 'rebuilt'), 'a state builds its bases again');
}

export function checkTheatreStates(): void {
  check(OP_IDS.length === 19 && OPS.rescue.chair === CHAIR_SPECIAL && chairIndex(CHAIR_FINANCE) >= 0, 'the operations have their chairs');
  for (const op of OP_IDS) check(commandAllowed('RUN_OP', OPS[op].chair, CABINET_ROLES), `${op}: its own chair may not order it`);
  checkStanding();
  checkOffences();
  checkGrants();
  checkOperations();
  checkTroops();
  console.log(`theatreStates: standing, offences, grants given and taken back, pacts, aid; ${OP_IDS.length} operations, found out and not`);
}
