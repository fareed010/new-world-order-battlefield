/**
 * Backlog M1.9 acceptance checks: seat commands (design (b) "Role and seat commands",
 * updateDiplomacy step 3, (c) CLAIM_VACANT_ROLE row, (j) item 5 and 8).
 * - Reducer equivalence: random ASSIGN_ROLE / CLAIM_VACANT_ROLE / SEAT_LEFT sequences (plus
 *   activity, forged relay commands and junk) give the same seats in the sim as in a relay-style
 *   mirror that runs the shared `reduceRoles` with the coarse gate, after every tick.
 * - Abandonment: a nation whose last seat left is defeated exactly ABANDON_GRACE ticks later (not
 *   one tick earlier), its units go, its structures stay as inert husks, and it drops out of its
 *   alliance, so it is never in winnerMask; one remaining seat keeps the nation alive. When every
 *   nation still manned is in one alliance (a 1v1's survivor) the abandoned go at once.
 * - CLAIM_VACANT_ROLE fails before VACANT_ROLE_IDLE idle ticks and succeeds at exactly that many;
 *   a role-less seat may claim; ASSIGN_ROLE moves a bit (PRES too) and is refused to AI seats;
 *   SEAT_LEFT passes the leaver's roles to the lowest-order active seat.
 */

import { RELAY_SEAT_ID, STATE_HASH_PARTS, compareCommands, type DiplomacyMode, type GameCommand, type MatchConfig, type MatchSeat } from '@/shared/types';
import {
  ALL_ROLES,
  ROLE_MILITARY,
  ROLE_MINING,
  ROLE_PREMIER,
  ROLE_PRESIDENT,
  VACANT_ROLE_IDLE,
  commandAllowed,
  reduceRoles,
  type RoleCommand,
  type RoleSeat,
} from '@/shared/roles';
import { Simulation } from '../Simulation';
import { Mulberry32 } from '../prng';
import { ABANDON_GRACE } from '../constants';

function fail(msg: string): never {
  console.error(`FAIL: seatCommands: ${msg}`);
  process.exit(1);
}
function eq(label: string, got: unknown, want: unknown): void {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) fail(`${label}: got ${g}, expected ${w}`);
}

const PRES = ROLE_PRESIDENT;
const PREM = ROLE_PREMIER;
const MINE = ROLE_MINING;
const MIL = ROLE_MILITARY;
const COUNTRIES = ['usa', 'china', 'united_kingdom', 'russia', 'germany'];
const nid = (i: number) => `n-${i}`;

function makeConfig(nations: number, seats?: MatchSeat[], blocs?: (string | null)[], diplomacy?: DiplomacyMode, seed = 9191): MatchConfig {
  return {
    matchId: 'SEATCMD',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    ...(diplomacy ? { diplomacy } : {}),
    players: Array.from({ length: nations }, (_, i) => ({
      id: nid(i),
      name: `N${i}`,
      slot: i,
      countryId: COUNTRIES[i % COUNTRIES.length],
      ...(blocs ? { blocId: blocs[i] } : {}),
    })),
    ...(seats ? { seats } : {}),
  };
}

const seat = (id: string, nation: number, roles: number, order: number, kind: 'human' | 'ai' = 'human'): MatchSeat => ({
  id,
  name: id,
  nationId: nid(nation),
  roles,
  order,
  kind,
});

type Body = Record<string, unknown>;
function makeCmds(tick: number, list: [string, Body][], seqs: Map<string, number>): GameCommand[] {
  const out = list.map(([sender, body]) => {
    const seq = seqs.get(sender) ?? 0;
    seqs.set(sender, seq + 1);
    return { ...body, playerId: sender, tick, seq } as unknown as GameCommand;
  });
  return out.sort(compareCommands);
}

/** Steps with no commands until the next step() simulates tick `t`, then steps tick `t` with `list`. */
function stepAt(sim: Simulation, t: number, list: [string, Body][], seqs: Map<string, number>): void {
  if (sim.tick >= t) fail(`stepAt: already at tick ${sim.tick}, wanted ${t}`);
  while (sim.tick < t - 1) sim.step([]);
  sim.step(makeCmds(t, list, seqs));
}

const roleView = (sim: Simulation) => sim.state.seats.map((s) => `${s.id}:${s.roles}:${s.active ? 1 : 0}`).join(' ');
const seatOf = (sim: Simulation, id: string) => {
  const s = sim.findSeat(id);
  if (!s) fail(`no seat ${id}`);
  return s;
};

// ---------------------------------------------------------------------------------------------
// 1. Reducer equivalence on random sequences
// ---------------------------------------------------------------------------------------------

const ROLE_CHOICES = [PRES, PREM, MINE, MIL, PRES, PREM, MINE, MIL, PRES | MIL, 0, 16, -1, 2.5];

function checkReducerEquivalence(seed: number, ticks: number): Record<string, number> {
  const seats: MatchSeat[] = [
    seat('a0', 0, PRES | MINE, 0),
    seat('a1', 0, PREM, 1),
    seat('a2', 0, MIL, 2, 'ai'),
    seat('a3', 0, 0, 3),
    seat('b0', 1, PRES | MIL, 0),
    seat('b1', 1, PREM | MINE, 1),
    seat('c0', 2, ALL_ROLES, 0, 'ai'),
  ];
  const sim = new Simulation(makeConfig(4, seats, undefined, undefined, seed));
  // Mirror: what a relay would track (design (h)), seeded from the sim's initial seats.
  let mirror: RoleSeat[] = sim.state.seats.map((s) => ({
    id: s.id,
    nation: s.nationIndex,
    roles: s.roles,
    order: s.order,
    active: s.active,
    kind: s.kind,
    lastCommandTick: s.lastCommandTick,
  }));
  const ids = mirror.map((s) => s.id);
  const rng = new Mulberry32(seed);
  const seqs = new Map<string, number>();
  const stats: Record<string, number> = { ASSIGN_ROLE: 0, CLAIM_VACANT_ROLE: 0, SEAT_LEFT: 0, inherit: 0, idleClaim: 0, defeatedNations: 0 };
  const pick = <T>(arr: readonly T[]): T => arr[rng.nextInt(arr.length)];

  for (let t = 1; t <= ticks; t++) {
    const list: [string, Body][] = [];
    if (rng.nextInt(6) === 0) {
      // Seats talk in alternating 5000-tick phases, so roles of quiet seats become claimable.
      const phase = Math.floor(t / 5000);
      const talkers = ids.filter((_, i) => (i + phase) % 2 === 0);
      const k = 1 + rng.nextInt(3);
      for (let j = 0; j < k; j++) {
        const r = rng.nextInt(100);
        const role = pick(ROLE_CHOICES);
        if (r < 3 && rng.nextInt(40) === 0) list.push([RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat: pick([...ids, 'ghost', RELAY_SEAT_ID]) }]);
        else if (r < 6) list.push([RELAY_SEAT_ID, { type: pick(['ASSIGN_ROLE', 'CLAIM_VACANT_ROLE']), seat: pick(ids), role }]);
        else if (r < 10) list.push([pick([...ids, 'ghost']), { type: 'SEAT_LEFT', seat: pick(ids) }]);
        else if (r < 40) list.push([pick(talkers), { type: 'ASSIGN_ROLE', seat: pick([...ids, RELAY_SEAT_ID, 'ghost']), role }]);
        else if (r < 75) list.push([pick([...talkers, 'ghost']), { type: 'CLAIM_VACANT_ROLE', role }]);
        else if (r < 90) list.push([pick(talkers), { type: 'MOVE', unitIds: [] }]); // activity only (MIL|MINING|PREM)
        else list.push([pick(talkers), { type: 'USE_POWER', powerId: 'nope', target: { x: 0, y: 0 } }]); // activity (PRES)
      }
    }
    const cmds = makeCmds(t, list, seqs);
    const now = sim.tick + 1;
    const defeated = sim.state.players.map((p) => p.defeated);
    // A finished match applies no commands (and the relay stops forwarding them).
    if (sim.state.phase !== 'running') cmds.length = 0;
    // The relay-style mirror: design (b) steps 0-4, with reduceRoles for the role commands.
    for (const c of cmds) {
      const rc = c as unknown as RoleCommand & { type: string };
      if (c.playerId === RELAY_SEAT_ID) {
        if (c.type !== 'SEAT_LEFT') continue;
        const target = mirror.find((s) => s.id === (c as { seat: string }).seat);
        const res = reduceRoles(mirror, rc, target ? defeated[target.nation as number] : false, now);
        if (res.changed) {
          stats.SEAT_LEFT++;
          if (target && target.roles !== 0 && res.seats.some((s) => s.id !== target.id && s.nation === target.nation && s.active)) stats.inherit++;
        }
        mirror = res.seats;
        continue;
      }
      const s = mirror.find((x) => x.id === c.playerId);
      if (!s || !s.active || defeated[s.nation as number] || !commandAllowed(c.type, s.roles)) continue;
      mirror = mirror.map((x) => (x === s ? { ...x, lastCommandTick: now } : x));
      if (c.type === 'ASSIGN_ROLE' || c.type === 'CLAIM_VACANT_ROLE') {
        const before = mirror;
        const res = reduceRoles(mirror, rc, false, now);
        if (res.changed) {
          stats[c.type]++;
          if (c.type === 'CLAIM_VACANT_ROLE') {
            const holder = before.find((x) => x.nation === s.nation && x.id !== s.id && (x.roles & (rc as { role: number }).role) !== 0);
            if (holder && holder.active) stats.idleClaim++;
          }
        }
        mirror = res.seats;
      }
    }
    sim.step(cmds);
    const got = sim.state.seats.map((x) => `${x.id}:${x.nationIndex}:${x.roles}:${x.active ? 1 : 0}:${x.lastCommandTick}`).join(' ');
    const want = mirror.map((x) => `${x.id}:${x.nation}:${x.roles}:${x.active ? 1 : 0}:${x.lastCommandTick}`).join(' ');
    if (got !== want) fail(`seed ${seed} tick ${sim.tick}: sim seats ${got} != reducer ${want}`);
    // Every nation's roles stay a partition of ALL_ROLES (inactive holders included).
    for (const p of sim.state.players) {
      let seen = 0;
      for (const x of sim.state.seats) {
        if (x.nationIndex !== p.index) continue;
        if (seen & x.roles) fail(`seed ${seed} tick ${sim.tick}: two holders of a role in ${p.id}`);
        seen |= x.roles;
      }
      if (seen !== ALL_ROLES) fail(`seed ${seed} tick ${sim.tick}: ${p.id} roles ${seen} are not a partition`);
    }
  }
  stats.defeatedNations = sim.state.players.filter((p) => p.defeated).length;
  return stats;
}

// ---------------------------------------------------------------------------------------------
// 2. Abandonment
// ---------------------------------------------------------------------------------------------

function checkAbandonment(): void {
  const leave = (s: string): [string, Body] => [RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat: s }];
  // n-0 and n-2 start allied (bloc x, cap (3+1)>>1 = 2); n-1 is solo.
  const seats = [seat('s0a', 0, PRES | MIL, 0), seat('s0b', 0, PREM | MINE, 1)];
  const sim = new Simulation(makeConfig(3, seats, ['x', null, 'x'], 'blocs'));
  const twin = new Simulation(makeConfig(3, seats, ['x', null, 'x'], 'blocs'));
  const seqs = new Map<string, number>();
  const p0 = sim.state.players[0];
  const p1 = sim.state.players[1];
  const p2 = sim.state.players[2];
  eq('start alliances', sim.state.players.map((p) => p.allianceId), [0, 1, 0]);

  // Inheritance: s0a leaves, s0b (the only other seat) gets PRES|MIL; the nation is not abandoned.
  stepAt(sim, 10, [leave('s0a')], seqs);
  eq('inherit on SEAT_LEFT', roleView(sim).split(' ').filter((x) => x.startsWith('s0')), ['s0a:0:0', `s0b:${ALL_ROLES}:1`]);
  stepAt(sim, 10 + ABANDON_GRACE + 50, [], seqs);
  eq('one active seat keeps the nation', [p0.abandonedAtTick, p0.defeated], [-1, false]);

  // Last seat leaves at T: abandonedAtTick = T; defeat exactly at T + ABANDON_GRACE.
  const T = 1300;
  stepAt(sim, T, [leave('s0b')], seqs);
  eq('abandonedAtTick', p0.abandonedAtTick, T);
  eq('roles stay with the last seat', seatOf(sim, 's0b').roles, ALL_ROLES);
  for (let t = twin.tick; t < T; t++) twin.step(t === 9 ? makeCmds(10, [leave('s0a')], new Map()) : []);
  const a = sim.stateHashParts();
  const b = twin.stateHashParts();
  const DIP = STATE_HASH_PARTS.indexOf('diplomacy');
  if (a[DIP] === b[DIP]) fail('abandonedAtTick is not reflected in the diplomacy part');
  const units0 = () => sim.state.entities.filter((e) => e.ownerId === p0.id && e.kind === 'unit').length;
  const structs0 = () => sim.state.entities.filter((e) => e.ownerId === p0.id && e.kind === 'structure' && e.hp > 0).length;
  if (units0() === 0 || structs0() === 0) fail('scenario needs units and structures for n-0');
  const structsBefore = structs0();

  // n-1 and n-2 (hostile to each other) are still manned: the grace runs in full.
  stepAt(sim, T + ABANDON_GRACE - 1, [], seqs);
  eq('not defeated one tick early', [p0.defeated, sim.state.phase], [false, 'running']);
  if (units0() === 0) fail('units removed early');
  stepAt(sim, T + ABANDON_GRACE, [], seqs);
  eq('defeated at the exact tick', p0.defeated, true);
  eq('abandoned nation leaves its alliance', sim.state.players.map((p) => p.allianceId), [0, 1, 2]);
  eq('units removed', units0(), 0);
  eq('structures stay as husks', structs0(), structsBefore);
  if (sim.state.entities.some((e) => e.ownerId === p0.id && (e.productionQueue.length > 0 || e.repairing))) fail('a husk still produces or repairs');
  eq('match continues (n-1 and n-2 are hostile)', [sim.state.phase, p1.defeated, p2.defeated], ['running', false, false]);
  // n-1's implicit seat leaves later: n-2 is then the only nation manned, so the result is decided
  // and n-1 goes at once instead of after the grace (SIM_VERSION 26).
  const T1 = T + ABANDON_GRACE + 30;
  stepAt(sim, T1, [leave(nid(1))], seqs);
  eq('last opponent abandons: defeated that tick', [p1.abandonedAtTick, p1.defeated], [T1, true]);
  // n-2 is the only nation alive; n-0 was its ally but abandoned, so it is not a winner.
  eq('finished', sim.state.phase, 'finished');
  eq('winnerMask excludes the abandoned ally', sim.state.winnerMask, 1 << 2);
  eq('winnerId', sim.state.winnerId, nid(2));

  // 1v1 with implicit seats: once the opponent's seat is released the survivor wins that tick.
  const ffa = new Simulation(makeConfig(2));
  const s2 = new Map<string, number>();
  stepAt(ffa, 4, [], s2);
  eq('1v1: running before the leave', ffa.state.phase, 'running');
  stepAt(ffa, 5, [leave(nid(0))], s2);
  eq('1v1: finished at once', [ffa.state.phase, ffa.state.winnerMask, ffa.state.winnerId], ['finished', 1 << 1, nid(1)]);

  // Three-way FFA: one nation abandons while two still fight, so its grace runs in full.
  const ffa3 = new Simulation(makeConfig(3));
  const s4 = new Map<string, number>();
  stepAt(ffa3, 5, [leave(nid(0))], s4);
  stepAt(ffa3, 5 + ABANDON_GRACE - 1, [], s4);
  eq('ffa3: running one tick early', [ffa3.state.phase, ffa3.state.players[0].defeated], ['running', false]);
  stepAt(ffa3, 5 + ABANDON_GRACE, [], s4);
  eq('ffa3: defeated at the exact tick, match goes on', [ffa3.state.players[0].defeated, ffa3.state.phase], [true, 'running']);

  // Surrender (SIM_VERSION 17): a deliberate leave by the last active seat defeats the nation on
  // that tick; while another seat of the nation is active it is an ordinary leave.
  const surrender = (s: string): [string, Body] => [RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat: s, surrender: true }];
  const sur = new Simulation(makeConfig(2, seats));
  const s3 = new Map<string, number>();
  stepAt(sur, 5, [surrender('s0a')], s3);
  eq('surrender with a seat left: not defeated', [sur.state.players[0].defeated, sur.state.players[0].abandonedAtTick], [false, -1]);
  stepAt(sur, 9, [surrender('s0b')], s3);
  eq('surrender by the last seat: defeated that tick', [sur.state.players[0].defeated, sur.state.players[0].abandonedAtTick], [true, 9]);
  eq('surrender: units removed', sur.state.entities.filter((e) => e.ownerId === nid(0) && e.kind === 'unit' && e.hp > 0).length, 0);
  eq('surrender: opponent wins at once', [sur.state.phase, sur.state.winnerId], ['finished', nid(1)]);
  // Forged (non-relay) surrender is still dropped.
  const forged = new Simulation(makeConfig(2));
  stepAt(forged, 5, [[nid(0), { type: 'SEAT_LEFT', seat: nid(0), surrender: true }]], new Map());
  eq('forged surrender dropped', [forged.state.players[0].defeated, forged.state.phase], [false, 'running']);

  // Determinism: two identical runs agree (abandonment uses no Map/Set order).
  const run = () => {
    const s = new Simulation(makeConfig(3, seats, ['x', null, 'x'], 'blocs'));
    const q = new Map<string, number>();
    stepAt(s, 7, [leave('s0a'), leave('s0b')], q);
    stepAt(s, 7 + ABANDON_GRACE + 5, [], q);
    return s.stateHashParts().join('.');
  };
  eq('abandonment runs agree', run(), run());
  console.log(`seatCommands: abandonment defeats at abandonedAtTick + ${ABANDON_GRACE} exactly, husks stay, the nation leaves winnerMask`);
}

// ---------------------------------------------------------------------------------------------
// 3. CLAIM_VACANT_ROLE idle threshold and ASSIGN_ROLE rules in the sim
// ---------------------------------------------------------------------------------------------

function checkClaimAndAssign(): void {
  const seats = [seat('a', 0, PRES | MIL, 0), seat('b', 0, PREM | MINE, 1), seat('c', 0, 0, 2), seat('d', 0, 0, 3, 'ai')];
  const sim = new Simulation(makeConfig(2, seats));
  const seqs = new Map<string, number>();
  const move: Body = { type: 'MOVE', unitIds: [] };
  const claim = (role: number): Body => ({ type: 'CLAIM_VACANT_ROLE', role });
  const assign = (s: string, role: number): Body => ({ type: 'ASSIGN_ROLE', seat: s, role });
  const view = () => roleView(sim).split(' ').filter((x) => !x.startsWith('n-')).join(' ');

  // b is active at tick 100; a may claim PREM only once b has been idle VACANT_ROLE_IDLE ticks.
  stepAt(sim, 100, [['b', move]], seqs);
  eq('b activity', seatOf(sim, 'b').lastCommandTick, 100);
  stepAt(sim, 100 + VACANT_ROLE_IDLE - 1, [['a', claim(PREM)]], seqs);
  eq('claim before idle fails', view(), 'a:9:1 b:6:1 c:0:1 d:0:1');
  eq('a failed claim is still activity', seatOf(sim, 'a').lastCommandTick, 100 + VACANT_ROLE_IDLE - 1);
  stepAt(sim, 100 + VACANT_ROLE_IDLE, [['a', claim(PREM)]], seqs);
  eq('claim at exactly idle succeeds', view(), 'a:11:1 b:4:1 c:0:1 d:0:1');

  // A role-less seat may claim (CLAIM_VACANT_ROLE's coarse mask is ALL = any seat); a is active now.
  const t1 = sim.tick + 1;
  stepAt(sim, t1, [['c', claim(MINE)]], seqs);
  eq('role-less seat claims an idle holder', view(), 'a:11:1 b:0:1 c:4:1 d:0:1');
  stepAt(sim, t1 + 1, [['c', claim(MIL)]], seqs);
  eq('claim from an active holder fails', view(), 'a:11:1 b:0:1 c:4:1 d:0:1');
  // A role-less seat can do nothing else (its MOVE is not activity).
  const bTick = seatOf(sim, 'b').lastCommandTick;
  stepAt(sim, t1 + 2, [['b', move]], seqs);
  eq('role-less MOVE dropped before activity', seatOf(sim, 'b').lastCommandTick, bTick);

  // ASSIGN_ROLE: PRES moves bits, including PRES itself; the AI seat may not assign.
  stepAt(sim, t1 + 3, [['a', assign('b', MIL)]], seqs);
  eq('assign MIL to b', view(), 'a:3:1 b:8:1 c:4:1 d:0:1');
  stepAt(sim, t1 + 4, [['b', assign('c', MIL)], ['a', assign('b', MIL | PREM)], ['a', assign(RELAY_SEAT_ID, PREM)]], seqs);
  eq('non-PRES / multi-bit / relay target assigns refused', view(), 'a:3:1 b:8:1 c:4:1 d:0:1');
  stepAt(sim, t1 + 5, [['a', assign('d', PRES)]], seqs);
  eq('PRES given to the AI seat', view(), 'a:2:1 b:8:1 c:4:1 d:1:1');
  stepAt(sim, t1 + 6, [['d', assign('a', PRES)], ['a', assign('c', PREM)]], seqs);
  eq('AI seat may not assign; ex-President may not either', view(), 'a:2:1 b:8:1 c:4:1 d:1:1');
  // Assign across nations is refused: n-1's implicit seat (all roles, PRES included) is not in n-0.
  stepAt(sim, t1 + 7, [[nid(1), assign('a', MIL)]], seqs);
  eq('cross-nation assign refused', view(), 'a:2:1 b:8:1 c:4:1 d:1:1');
  eq('n-1 keeps its roles', seatOf(sim, nid(1)).roles, ALL_ROLES);

  // SEAT_LEFT: the leaver's roles go to the lowest-order active seat (a, order 0).
  stepAt(sim, t1 + 8, [[RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat: 'b' }]], seqs);
  eq('SEAT_LEFT inheritance (lowest order)', view(), 'a:10:1 b:0:0 c:4:1 d:1:1');
  stepAt(sim, t1 + 9, [[RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat: 'a' }]], seqs);
  eq('SEAT_LEFT inheritance skips inactive seats', view(), 'a:0:0 b:0:0 c:14:1 d:1:1');
  console.log(`seatCommands: CLAIM_VACANT_ROLE fails at ${VACANT_ROLE_IDLE - 1} idle ticks and succeeds at ${VACANT_ROLE_IDLE}; ASSIGN_ROLE and SEAT_LEFT rules ok`);
}

export function checkSeatCommands(): void {
  const t0 = Date.now();
  const total: Record<string, number> = {};
  for (const seed of [31337, 4711]) {
    const stats = checkReducerEquivalence(seed, 12000);
    for (const [k, v] of Object.entries(stats)) total[k] = (total[k] ?? 0) + v;
  }
  for (const k of ['ASSIGN_ROLE', 'CLAIM_VACANT_ROLE', 'SEAT_LEFT', 'inherit', 'idleClaim']) {
    if (!total[k]) fail(`reducer equivalence never exercised ${k} (${JSON.stringify(total)})`);
  }
  console.log(`seatCommands: sim == reduceRoles mirror on random sequences ${JSON.stringify(total)} (${Date.now() - t0} ms)`);
  checkClaimAndAssign();
  checkAbandonment();
}
