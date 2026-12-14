/**
 * Backlog M1.7 acceptance checks: seats (design (a), (b) step 0-2, (j)).
 * - No `seats` (absent, [], or only invalid entries) gives implicit seats only and the exact same
 *   hash parts as before seats existed (the golden baseline proves the absent case on its own).
 * - A partial seats list: listed nations are commanded by their seats (not by the nation id),
 *   every other nation keeps an implicit seat and stays commandable by its nation id.
 * - Invalid seats (duplicate id, '#relay', '', a nation id, unknown nation, bad roles / order /
 *   kind, more than MAX_SEATS_PER_NATION, bad partition) are dropped or repaired the same way
 *   whatever the order of MatchConfig.seats; the resulting runs hash identically.
 * - SEAT_LEFT from a non-relay sender is dropped (hash-identical to not sending it); from
 *   RELAY_SEAT_ID it deactivates the seat (even for a defeated nation) and later commands from
 *   that seat are dropped; the relay can send nothing else.
 */

import {
  RELAY_SEAT_ID,
  STATE_HASH_PARTS,
  compareCommands,
  type GameCommand,
  type MatchConfig,
  type MatchSeat,
  type TilePos,
} from '@/shared/types';
import { ALL_ROLES, ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT, effectiveRoles } from '@/shared/roles';
import { Simulation } from '../Simulation';
import { Mulberry32 } from '../prng';
import type { Entity, PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: seats: ${msg}`);
  process.exit(1);
}
function eq(label: string, got: unknown, want: unknown): void {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) fail(`${label}: got ${g}, expected ${w}`);
}

const COUNTRIES = ['usa', 'china', 'united_kingdom', 'russia', 'germany'];
const nid = (i: number) => `n-${i}`;

function makeConfig(nations: number, seats?: unknown): MatchConfig {
  return {
    matchId: 'SEATS',
    matchSeed: 5150,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: Array.from({ length: nations }, (_, i) => ({ id: nid(i), name: `N${i}`, slot: i, countryId: COUNTRIES[i % COUNTRIES.length] })),
    ...(seats === undefined ? {} : { seats: seats as MatchSeat[] }),
  };
}

const seat = (id: unknown, nationId: unknown, roles: unknown, order: unknown = 0, kind: unknown = 'human'): Record<string, unknown> => ({
  id,
  name: `Seat ${String(id)}`,
  nationId,
  roles,
  order,
  kind,
});

/** First idle ground unit of a nation (stable: entities are sorted by id). */
function idleUnit(sim: Simulation, nation: string, skip = 0): Entity {
  const list = sim.state.entities.filter((e) => e.kind === 'unit' && e.ownerId === nation && e.order === 'idle' && !e.naval && e.layer !== 'air');
  if (list.length <= skip) fail(`no idle unit #${skip} for ${nation}`);
  return list[skip];
}

/** A tile a few steps from the nation's spawn (MOVE target; only has to be in bounds). */
function near(sim: Simulation, nation: string, d: number): TilePos {
  const p = sim.state.players.find((q) => q.id === nation)!;
  return { x: Math.min(sim.state.width - 1, p.spawn.x + d), y: Math.min(sim.state.height - 1, p.spawn.y + d) };
}

type Body = Record<string, unknown>;
/** Builds canonical-ordered commands for one tick from [sender, body] pairs (per-sender seq). */
function makeCmds(tick: number, list: [string, Body][], seqs: Map<string, number>): GameCommand[] {
  const out = list.map(([sender, body]) => {
    const seq = seqs.get(sender) ?? 0;
    seqs.set(sender, seq + 1);
    return { ...body, playerId: sender, tick, seq } as unknown as GameCommand;
  });
  return out.sort(compareCommands);
}

const seatView = (sim: Simulation) =>
  sim.state.seats.map((s) => ({ id: s.id, nation: s.nationIndex, roles: s.roles, order: s.order, kind: s.kind, active: s.active, implicit: s.implicit }));

// The sim parts other than 'diplomacy'. A config with a kind 'ai' seat also carries the trailing
// 'ai' part (M2.5: the LocalAIDriver's state), which a seatless config lacks, so it is left out too.
const nonDiplomacyParts = (parts: number[]) =>
  parts.filter((_, i) => STATE_HASH_PARTS[i] !== 'diplomacy' && STATE_HASH_PARTS[i] !== 'ai').join('.');
const DIPLOMACY_PART = STATE_HASH_PARTS.indexOf('diplomacy');

// ---------------------------------------------------------------------------------------------

/**
 * Drives a sim for `ticks` ticks: every 40 ticks each nation's first idle unit is moved, issued by
 * `senderOf(nation)`. Returns the hash parts every 20 ticks.
 */
function drive(sim: Simulation, ticks: number, senderOf: (nation: string) => string, junk?: (t: number) => [string, Body][]): string[] {
  const seqs = new Map<string, number>();
  const out: string[] = [];
  for (let t = 0; t < ticks; t++) {
    const list: [string, Body][] = [];
    if (t % 40 === 5) {
      for (const p of sim.state.players) {
        const u = sim.state.entities.find((e) => e.kind === 'unit' && e.ownerId === p.id && !e.naval && e.layer !== 'air');
        if (u) list.push([senderOf(p.id), { type: 'MOVE', unitIds: [u.id], target: near(sim, p.id, (t % 7) - 3) }]);
      }
    }
    if (junk) list.push(...junk(t));
    sim.step(makeCmds(t, list, seqs));
    if (t % 20 === 0) out.push(sim.stateHashParts().join('.'));
  }
  return out;
}

function checkNoSeats(): void {
  const variants: [string, unknown][] = [
    ['[]', []],
    ['invalid only', [seat(RELAY_SEAT_ID, nid(0), 15), seat('ghost', 'n-99', 15), seat('', nid(1), 15), seat(nid(2), nid(1), 15), 'junk', null]],
    ['not an array', { id: 'x' }],
  ];
  const base = new Simulation(makeConfig(3));
  eq('implicit seats', seatView(base), [0, 1, 2].map((i) => ({ id: nid(i), nation: i, roles: ALL_ROLES, order: 0, kind: 'human', active: true, implicit: true })));
  const want = drive(base, 400, (n) => n);
  for (const [label, seats] of variants) {
    const sim = new Simulation(makeConfig(3, seats));
    if (!sim.state.seats.every((s) => s.implicit)) fail(`${label}: expected implicit seats only`);
    const got = drive(sim, 400, (n) => n);
    for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) fail(`${label}: hash differs from no seats at sample ${i}`);
  }
  console.log('seats: no seats / [] / invalid-only give implicit seats and identical hashes');
}

function checkPartial(): void {
  const seats = [seat('s-a1', nid(0), ROLE_PRESIDENT | ROLE_MILITARY, 0), seat('s-a2', nid(0), ROLE_PREMIER | ROLE_MINING, 1, 'ai')];
  const sim = new Simulation(makeConfig(3, seats));
  eq('partial seat ids', sim.state.seats.map((s) => s.id), [nid(1), nid(2), 's-a1', 's-a2']);
  eq(
    'partial seats',
    seatView(sim),
    [
      { id: nid(1), nation: 1, roles: 15, order: 0, kind: 'human', active: true, implicit: true },
      { id: nid(2), nation: 2, roles: 15, order: 0, kind: 'human', active: true, implicit: true },
      { id: 's-a1', nation: 0, roles: 9, order: 0, kind: 'human', active: true, implicit: false },
      { id: 's-a2', nation: 0, roles: 6, order: 1, kind: 'ai', active: true, implicit: false },
    ],
  );
  if (sim.nationOfSeat('s-a2')?.id !== nid(0) || sim.nationOfSeat(nid(1))?.id !== nid(1) || sim.nationOfSeat(nid(0)))
    fail('nationOfSeat resolves wrongly');

  // Construction: only the 'diplomacy' part (seats now hashed) differs from the same config without seats.
  const plain = new Simulation(makeConfig(3));
  if (nonDiplomacyParts(sim.stateHashParts()) !== nonDiplomacyParts(plain.stateHashParts())) fail('seats changed a non-diplomacy part');
  if (sim.stateHashParts()[DIPLOMACY_PART] === plain.stateHashParts()[DIPLOMACY_PART]) fail('explicit seats are not hashed');

  const seqs = new Map<string, number>();
  for (let t = 0; t < 3; t++) sim.step([]);
  const ua = idleUnit(sim, nid(0));
  const ub = idleUnit(sim, nid(1));
  const uc = idleUnit(sim, nid(2));
  const ua2 = idleUnit(sim, nid(0), 1);
  sim.step(
    makeCmds(
      3,
      [
        [nid(0), { type: 'MOVE', unitIds: [ua.id], target: near(sim, nid(0), 3) }], // nation id of a seated nation: no seat
        [nid(1), { type: 'MOVE', unitIds: [ub.id], target: near(sim, nid(1), 3) }], // implicit seat
        [nid(2), { type: 'MOVE', unitIds: [uc.id], target: near(sim, nid(2), 3) }], // implicit seat
        ['s-a1', { type: 'MOVE', unitIds: [ub.id], target: near(sim, nid(1), -3) }], // not its nation's unit
      ],
      seqs,
    ),
  );
  eq('nation-id command for a seated nation dropped', ua.order, 'idle');
  eq('implicit nation 1 commandable', ub.order, 'move');
  eq('implicit nation 2 commandable', uc.order, 'move');
  eq('lastCommandTick of implicit seat', sim.findSeat(nid(1))?.lastCommandTick, 3);
  eq('lastCommandTick of seat a1 (dispatched, no effect)', sim.findSeat('s-a1')?.lastCommandTick, 3);
  // s-a2 holds PREM|MINING (M1.8 duties): the MCV (PREM duty) moves, the combat unit (MIL) does not.
  const mcvA = sim.state.entities.find((e) => e.kind === 'unit' && e.ownerId === nid(0) && e.typeId === 'mcv');
  if (!mcvA) fail('nation 0 has no MCV');
  sim.step(
    makeCmds(
      4,
      [
        ['s-a2', { type: 'MOVE', unitIds: [ua2.id], target: near(sim, nid(0), 2) }],
        ['s-a2', { type: 'MOVE', unitIds: [mcvA.id], target: near(sim, nid(0), 6) }],
      ],
      seqs,
    ),
  );
  eq('seat a2 commands its nation (PREM-duty MCV)', mcvA.order, 'move');
  eq('seat a2 cannot command a MIL-duty unit', ua2.order, 'idle');
  eq('lastCommandTick of seat a2', sim.findSeat('s-a2')?.lastCommandTick, 4);
  eq('a1 untouched', sim.findSeat('s-a1')?.lastCommandTick, 3);
  // Unknown command types do not count as activity.
  sim.step(makeCmds(5, [['s-a2', { type: 'NOT_A_COMMAND' }]], seqs));
  eq('unknown type is not activity', sim.findSeat('s-a2')?.lastCommandTick, 4);

  // Deterministic across two runs.
  const r1 = drive(new Simulation(makeConfig(3, seats)), 300, (n) => (n === nid(0) ? 's-a1' : n));
  const r2 = drive(new Simulation(makeConfig(3, JSON.parse(JSON.stringify(seats)))), 300, (n) => (n === nid(0) ? 's-a1' : n));
  eq('partial seats deterministic', r1, r2);
  console.log('seats: partial list leaves the other nations commandable via implicit seats');
}

function checkInvalid(): void {
  const P = ROLE_PRESIDENT;
  const list: Record<string, unknown>[] = [
    seat('dup', nid(0), 15), // duplicate id: both copies dropped -> n-0 implicit
    seat('dup', nid(0), 15),
    seat(RELAY_SEAT_ID, nid(1), 15),
    seat('', nid(1), 15),
    seat(nid(3), nid(1), 15), // a nation's id
    seat('ghost', 'n-99', 15), // unknown nation
    seat('bad-roles', nid(1), 16),
    seat('frac-roles', nid(1), 1.5),
    seat('neg-order', nid(1), 1, -1),
    seat('frac-order', nid(1), 1, 0.5),
    seat('robot', nid(1), 1, 0, 'robot'),
    seat('b1', nid(1), P, 0), // overlapping roles: bad partition -> effectiveRoles
    seat('b2', nid(1), P | ROLE_PREMIER, 1),
    seat('c5', nid(2), 0, 9), // ranked 5th: dropped
    seat('c3', nid(2), 0, 2),
    seat('c1', nid(2), 0, 0),
    seat('c4', nid(2), 0, 3),
    seat('c2', nid(2), 0, 1),
    seat('d1', nid(3), ALL_ROLES, 3), // valid partition (d2 spectates)
    seat('d2', nid(3), 0, 1),
    seat('e1', nid(4), P, 0), // incomplete: e1 gets the rest
  ];
  const expected = [
    { id: 'b1', nation: 1, roles: P | ROLE_MINING, order: 0, kind: 'human', active: true, implicit: false },
    { id: 'b2', nation: 1, roles: ROLE_PREMIER | ROLE_MILITARY, order: 1, kind: 'human', active: true, implicit: false },
    { id: 'c1', nation: 2, roles: P, order: 0, kind: 'human', active: true, implicit: false },
    { id: 'c2', nation: 2, roles: ROLE_PREMIER, order: 1, kind: 'human', active: true, implicit: false },
    { id: 'c3', nation: 2, roles: ROLE_MINING, order: 2, kind: 'human', active: true, implicit: false },
    { id: 'c4', nation: 2, roles: ROLE_MILITARY, order: 3, kind: 'human', active: true, implicit: false },
    { id: 'd1', nation: 3, roles: ALL_ROLES, order: 3, kind: 'human', active: true, implicit: false },
    { id: 'd2', nation: 3, roles: 0, order: 1, kind: 'human', active: true, implicit: false },
    { id: 'e1', nation: 4, roles: ALL_ROLES, order: 0, kind: 'human', active: true, implicit: false },
    { id: nid(0), nation: 0, roles: ALL_ROLES, order: 0, kind: 'human', active: true, implicit: true },
  ];
  // effectiveRoles sanity (the rules the expectations above rely on).
  eq('effectiveRoles defaults', [1, 2, 3, 4].map((n) => effectiveRoles(new Array<number>(n).fill(0))), [[15], [9, 6], [5, 2, 8], [1, 2, 4, 8]]);
  for (let n = 1; n <= 4; n++) {
    for (let mask = 0; mask < 1 << (4 * n); mask += 1 + (mask % 7)) {
      const claims = Array.from({ length: n }, (_, i) => (mask >> (4 * i)) & 15);
      const r = effectiveRoles(claims);
      let or = 0;
      let sum = 0;
      for (const m of r) {
        or |= m;
        sum += m;
      }
      if (or !== ALL_ROLES || sum !== ALL_ROLES) fail(`effectiveRoles(${claims}) = ${r} is not a partition`);
    }
  }

  const rng = new Mulberry32(0x5ea7);
  const orders: [string, Record<string, unknown>[]][] = [
    ['as listed', list],
    ['reversed', [...list].reverse()],
  ];
  for (let k = 0; k < 3; k++) {
    const sh = [...list];
    for (let i = sh.length - 1; i > 0; i--) {
      const r = rng.nextInt(i + 1);
      [sh[i], sh[r]] = [sh[r], sh[i]];
    }
    orders.push([`shuffled #${k}`, JSON.parse(JSON.stringify(sh)) as Record<string, unknown>[]]);
  }
  // Senders: valid seats, plus junk from every dropped id (must have no effect).
  const sender = (n: string) => ({ [nid(0)]: nid(0), [nid(1)]: 'b2', [nid(2)]: 'c4', [nid(3)]: 'd2', [nid(4)]: 'e1' })[n]!;
  const junk = (t: number): [string, Body][] =>
    t % 40 === 6 ? ['dup', RELAY_SEAT_ID, '', nid(3), 'ghost', 'bad-roles', 'c5', nid(1)].map((s) => [s, { type: 'BUILD_STRUCTURE', structureTypeId: 'power_plant', position: { x: 1, y: 1 } }]) : [];
  let first: string[] | null = null;
  for (const [label, seats] of orders) {
    const sim = new Simulation(makeConfig(5, seats));
    eq(`invalid seats (${label})`, seatView(sim), expected);
    const run = drive(sim, 300, sender, junk);
    if (first === null) first = run;
    else eq(`invalid seats run (${label})`, run, first);
  }
  const clean = drive(new Simulation(makeConfig(5, list)), 300, sender);
  eq('junk from dropped ids has no effect', clean, first);
  console.log('seats: invalid seats dropped/repaired identically for any list order');
}

function checkSeatLeft(): void {
  const seats = [seat('s-a1', nid(0), ROLE_PRESIDENT | ROLE_MILITARY, 0), seat('s-a2', nid(0), ROLE_PREMIER | ROLE_MINING, 1)];
  const left = (s: string): Body => ({ type: 'SEAT_LEFT', seat: s });

  // Non-relay SEAT_LEFT is dropped: identical hashes to a run without it.
  const forged = (t: number): [string, Body][] =>
    t === 10 ? [['s-a1', left('s-a2')], [nid(1), left(nid(1))], ['s-a2', left('s-a2')], [nid(2), left('s-a1')]] : [];
  const control = drive(new Simulation(makeConfig(3, seats)), 120, (n) => (n === nid(0) ? 's-a1' : n));
  const simF = new Simulation(makeConfig(3, seats));
  const withForged = drive(simF, 120, (n) => (n === nid(0) ? 's-a1' : n), forged);
  eq('forged SEAT_LEFT dropped (hashes)', withForged, control);
  if (!simF.state.seats.every((s) => s.active)) fail('a forged SEAT_LEFT deactivated a seat');
  // It is not activity either.
  eq('forged SEAT_LEFT is not activity', simF.findSeat('s-a2')?.lastCommandTick, 0);

  // Relay SEAT_LEFT deactivates; the relay cannot send anything else.
  if (compareCommands({ playerId: RELAY_SEAT_ID, seq: 0 } as GameCommand, { playerId: nid(0), seq: 0 } as GameCommand) >= 0)
    fail('relay commands must sort before seat commands');
  const sim = new Simulation(makeConfig(3, seats));
  const twin = new Simulation(makeConfig(3, seats));
  const seqs = new Map<string, number>();
  const seqs2 = new Map<string, number>();
  for (let t = 0; t < 3; t++) {
    sim.step([]);
    twin.step([]);
  }
  // A MIL-duty unit (not the MCV): s-a1 (PRES|MIL) may command it (M1.8 duties).
  const u = idleUnit(sim, nid(0), idleUnit(sim, nid(0)).typeId === 'mcv' ? 1 : 0);
  const ub = idleUnit(sim, nid(1));
  sim.step(makeCmds(3, [[RELAY_SEAT_ID, { type: 'MOVE', unitIds: [u.id], target: near(sim, nid(0), 3) }]], seqs));
  twin.step([]);
  eq('relay MOVE dropped', u.order, 'idle');
  eq('relay MOVE dropped (hash)', sim.stateHashParts(), twin.stateHashParts());
  sim.step(makeCmds(4, [[RELAY_SEAT_ID, left('s-a2')], [RELAY_SEAT_ID, left('nobody')]], seqs));
  twin.step(makeCmds(4, [[RELAY_SEAT_ID, left('nobody')]], seqs2));
  eq('seat a2 inactive', sim.findSeat('s-a2')?.active, false);
  eq('seat a1 still active', sim.findSeat('s-a1')?.active, true);
  eq('unknown seat SEAT_LEFT is a no-op', twin.stateHashParts(), (() => {
    const t2 = new Simulation(makeConfig(3, seats));
    for (let t = 0; t < 5; t++) t2.step([]);
    return t2.stateHashParts();
  })());
  const a = sim.stateHashParts();
  const b = twin.stateHashParts();
  if (nonDiplomacyParts(a) !== nonDiplomacyParts(b)) fail('SEAT_LEFT changed a non-diplomacy part');
  if (a[DIPLOMACY_PART] === b[DIPLOMACY_PART]) fail('SEAT_LEFT is not reflected in the diplomacy part');
  sim.step(makeCmds(5, [['s-a2', { type: 'MOVE', unitIds: [u.id], target: near(sim, nid(0), 7) }]], seqs));
  eq('inactive seat command dropped', u.order, 'idle');
  eq('inactive seat lastCommandTick unchanged', sim.findSeat('s-a2')?.lastCommandTick, 0);
  sim.step(makeCmds(6, [['s-a1', { type: 'MOVE', unitIds: [u.id], target: near(sim, nid(0), 7) }]], seqs));
  eq('remaining seat still commands', u.order, 'move');

  // Implicit seats: relay SEAT_LEFT deactivates the nation's only seat and turns seat hashing on.
  sim.step(makeCmds(7, [[RELAY_SEAT_ID, left(nid(1))]], seqs));
  eq('implicit seat inactive', sim.findSeat(nid(1))?.active, false);
  sim.step(makeCmds(8, [[nid(1), { type: 'MOVE', unitIds: [ub.id], target: near(sim, nid(1), 7) }]], seqs));
  eq('left implicit seat dropped', ub.order, 'idle');
  const implicitOnly = new Simulation(makeConfig(3));
  const implicitTwin = new Simulation(makeConfig(3));
  implicitOnly.step(makeCmds(0, [[RELAY_SEAT_ID, left(nid(2))]], new Map()));
  implicitTwin.step([]);
  if (implicitOnly.stateHashParts()[DIPLOMACY_PART] === implicitTwin.stateHashParts()[DIPLOMACY_PART])
    fail('an inactive implicit seat is not hashed');

  // Applied even when the seat's nation is defeated.
  const def = new Simulation(makeConfig(3, seats));
  def.step([]);
  (def.state.players[0] as PlayerState).defeated = true;
  def.step(makeCmds(1, [['s-a1', { type: 'MOVE', unitIds: [idleUnit(def, nid(0)).id], target: near(def, nid(0), 3) }], [RELAY_SEAT_ID, left('s-a1')]], new Map()));
  eq('SEAT_LEFT applies to a defeated nation', def.findSeat('s-a1')?.active, false);
  eq('defeated nation commands dropped', def.findSeat('s-a1')?.lastCommandTick, 0);
  console.log('seats: SEAT_LEFT only from the relay; relay sends nothing else');
}

/**
 * Config the sim reads but that has no other trace in state is in the 'diplomacy' part: seat order
 * (SEAT_LEFT heir) and kind (AI seats may not ASSIGN_ROLE), and a non-'open' diplomacy mode. Only
 * that part changes; an 'open' config hashes exactly like one without the field (golden).
 */
function checkConfigHashCoverage(): void {
  const base = [seat('s-a1', nid(0), ROLE_PRESIDENT | ROLE_MILITARY, 0), seat('s-a2', nid(0), ROLE_PREMIER | ROLE_MINING, 1)];
  const variants: [string, unknown][] = [
    ['seat order', [seat('s-a1', nid(0), ROLE_PRESIDENT | ROLE_MILITARY, 0), seat('s-a2', nid(0), ROLE_PREMIER | ROLE_MINING, 5)]],
    ['seat kind', [seat('s-a1', nid(0), ROLE_PRESIDENT | ROLE_MILITARY, 0), seat('s-a2', nid(0), ROLE_PREMIER | ROLE_MINING, 1, 'ai')]],
  ];
  const ref = new Simulation(makeConfig(3, base)).stateHashParts();
  for (const [label, seats] of variants) {
    const h = new Simulation(makeConfig(3, seats)).stateHashParts();
    if (nonDiplomacyParts(h) !== nonDiplomacyParts(ref)) fail(`${label} changed a non-diplomacy part`);
    if (h[DIPLOMACY_PART] === ref[DIPLOMACY_PART]) fail(`${label} is not hashed`);
  }
  const plain = new Simulation(makeConfig(3)).stateHashParts();
  const open = new Simulation({ ...makeConfig(3), diplomacy: 'open' }).stateHashParts();
  eq("'open' hashes like no diplomacy field", open, plain);
  const modes = (['blocs', 'locked'] as const).map((m) => new Simulation({ ...makeConfig(3), diplomacy: m }).stateHashParts());
  for (const h of modes) if (nonDiplomacyParts(h) !== nonDiplomacyParts(plain)) fail('diplomacy mode changed a non-diplomacy part');
  if (new Set([plain, ...modes].map((h) => h[DIPLOMACY_PART])).size !== 3) fail('diplomacy mode is not hashed');
  console.log('seats: seat order/kind and a non-open diplomacy mode are hashed (diplomacy part only)');
}

export function checkSeats(): void {
  checkNoSeats();
  checkPartial();
  checkInvalid();
  checkSeatLeft();
  checkConfigHashCoverage();
}
