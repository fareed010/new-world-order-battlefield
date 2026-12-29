/**
 * Backlog M1.8 acceptance checks: roles and duties (design (a), (b) entity-level checks, (c)).
 * - Unit tests: effectiveRoles assigns every role exactly once for 1-4 seats and any claims
 *   (exhaustive), claims stand, no claims = DEFAULT_ROLE_SPLITS; maxClaimable; the coarse table;
 *   the duty data (including inheritance through `replaces`); reduceRoles basics.
 * - Fine rules, directly: per-unit duty for MOVE and LOAD (transport and boarders), MCV deploy
 *   PREM only, structure duty for BUILD_STRUCTURE, REPAIR (PREM any; MINING mining-duty only).
 *   BUILD_UNIT unit duty and SET_RALLY (MIL) are covered by the filter-equivalence junk.
 * - Role-filter equivalence: an AI-driven match whose commands are routed to the seats that hold
 *   the right roles, run once clean and once with forbidden junk added (coarse-forbidden commands
 *   from every seat, fine-forbidden ones from seats that also act that tick), hashes identically
 *   at every sampled tick.
 * - (Golden unchanged for ALL_ROLES seats is proven by checkGolden in determinism.ts.)
 */

import { COMMAND_TYPES, compareCommands, type GameCommand, type MatchConfig, type MatchSeat, type TilePos } from '@/shared/types';
import {
  ALL_ROLES,
  COMMAND_ROLE_MASK,
  DEFAULT_ROLE_SPLITS,
  ROLE_MILITARY,
  ROLE_MINING,
  ROLE_ORDER,
  ROLE_PREMIER,
  ROLE_PRESIDENT,
  VACANT_ROLE_IDLE,
  commandAllowed,
  effectiveRoles,
  isRolePartition,
  maxClaimable,
  reduceRoles,
  type RoleMask,
  type RoleSeat,
} from '@/shared/roles';
import { structureDuty, unitDuty } from '@/config/roles';
import { BASE_UNITS } from '@/config/units';
import { BASE_STRUCTURES } from '@/config/structures';
import { COUNTRY_IDS, OLD_MATCH_RULES, getCountryTechTree } from '@/config/countries';
import { Simulation } from '../Simulation';
import { AIController } from '../ai/AIController';
import type { Entity } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: roles: ${msg}`);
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

// ---------------------------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------------------------

function checkEffectiveRoles(): void {
  let cases = 0;
  for (let n = 1; n <= 4; n++) {
    const total = 16 ** n;
    for (let code = 0; code < total; code++) {
      const claims: RoleMask[] = [];
      for (let i = 0, c = code; i < n; i++, c = Math.floor(c / 16)) claims.push(c % 16);
      const out = effectiveRoles(claims);
      cases++;
      if (out.length !== n) fail(`effectiveRoles(${claims}) has ${out.length} entries`);
      if (!isRolePartition(out)) fail(`effectiveRoles(${claims}) = ${out} is not a partition of ALL_ROLES`);
      // Every role exactly once.
      for (const bit of ROLE_ORDER) if (out.filter((m) => (m & bit) !== 0).length !== 1) fail(`role ${bit} not held exactly once for ${claims}`);
      if (claims.every((c) => c === 0)) {
        eq(`defaults for ${n} seats`, out, DEFAULT_ROLE_SPLITS[n - 1]);
        continue;
      }
      // Claims stand (made disjoint in join order: an earlier seat keeps a contested bit).
      let taken = 0;
      for (let i = 0; i < n; i++) {
        const own = claims[i] & ~taken;
        taken |= own;
        if ((out[i] & own) !== own) fail(`claim ${own} of seat ${i} lost in ${claims} -> ${out}`);
      }
    }
  }
  // Unclaimed bits go to the seat with the fewest roles, ties to the earliest seat.
  eq('fill: fewest roles first', effectiveRoles([PRES | PREM, 0, 0]), [PRES | PREM, MINE, MIL]);
  eq('fill: ties to the earliest', effectiveRoles([0, MIL]), [PRES | PREM, MIL | MINE]);
  eq('fill: contested claim', effectiveRoles([PRES, PRES | MIL]), [PRES | PREM, MIL | MINE]);
  console.log(`roles: effectiveRoles partitions ALL_ROLES for ${cases} claim combinations (1-4 seats)`);
}

function checkTables(): void {
  eq('maxClaimable', [0, 1, 2, 3, 4].map(maxClaimable), [0, 4, 2, 2, 1]);
  eq('ALL_ROLES', ALL_ROLES, PRES | PREM | MINE | MIL);
  // Every command type has an entry; the table is exactly design (c).
  for (const t of COMMAND_TYPES) if (!Object.prototype.hasOwnProperty.call(COMMAND_ROLE_MASK, t)) fail(`no role mask for ${t}`);
  const want: Record<string, number> = {
    MOVE: MIL | MINE | PREM,
    ATTACK: MIL | MINE | PREM,
    LOAD: MIL | MINE | PREM,
    UNLOAD: MIL | MINE | PREM,
    STOP: MIL | MINE | PREM,
    BUILD_UNIT: MIL | MINE | PREM,
    BUILD_STRUCTURE: PREM | MINE | PRES,
    REPAIR: PREM | MINE,
    SELL: PREM,
    SET_RALLY: MIL | MINE,
    USE_POWER: PRES,
    PROPOSE_ALLIANCE: PRES,
    RESPOND_ALLIANCE: PRES,
    CANCEL_PROPOSAL: PRES,
    VETO_PROPOSAL: PRES,
    LEAVE_ALLIANCE: PRES,
    ASSIGN_ROLE: PRES,
    CLAIM_VACANT_ROLE: PRES | PREM | MINE | MIL,
    CANCEL_QUEUE_ITEM: PRES | PREM | MINE | MIL,
    DRIVE: MIL | MINE | PREM,
    FIRE_AT: MIL | MINE | PREM,
    RELEASE_UNIT: MIL | MINE | PREM,
    USE_ABILITY: MIL | MINE | PREM,
    SEAT_LEFT: 0,
  };
  // The commands of World Crisis are for nobody in an ordinary battle.
  const crisis = COMMAND_TYPES.slice(COMMAND_TYPES.indexOf('SEAT_JOINED'));
  for (const t of crisis) want[t] = 0;
  eq('COMMAND_ROLE_MASK', Object.fromEntries(Object.keys(COMMAND_ROLE_MASK).sort().map((k) => [k, COMMAND_ROLE_MASK[k as keyof typeof COMMAND_ROLE_MASK]])), Object.fromEntries(Object.keys(want).sort().map((k) => [k, want[k]])));
  if (commandAllowed('SEAT_LEFT', ALL_ROLES) || commandAllowed('NOPE', ALL_ROLES) || commandAllowed('toString', ALL_ROLES)) fail('commandAllowed accepts a non-seat type');
  for (const t of COMMAND_TYPES) if (t !== 'SEAT_LEFT' && !crisis.includes(t) && !commandAllowed(t, ALL_ROLES)) fail(`ALL_ROLES may not issue ${t}`);
  // ALL = any seat (M1.9): a role-less seat may still claim a vacant role or cancel its own queue
  // items (M1.10), and nothing else.
  for (const t of COMMAND_TYPES) if (commandAllowed(t, 0) !== (t === 'CLAIM_VACANT_ROLE' || t === 'CANCEL_QUEUE_ITEM')) fail(`a role-less seat: commandAllowed(${t}) is wrong`);

  // Duties (design (a) src/config).
  const units = BASE_UNITS as Record<string, (typeof BASE_UNITS)[keyof typeof BASE_UNITS]>;
  const unitWant: Record<string, number> = { harvester: MINE, engineer: MINE | MIL, hover_transport: MINE | MIL, recon_buggy: MINE | MIL, mcv: PREM };
  for (const id of Object.keys(units).sort()) eq(`duty of ${id}`, unitDuty(units[id]), unitWant[id] ?? MIL);
  const structs = BASE_STRUCTURES as Record<string, (typeof BASE_STRUCTURES)[keyof typeof BASE_STRUCTURES]>;
  const structWant: Record<string, number> = { refinery: MINE | PREM, naval_yard: MINE | PREM, superweapon_site: PRES | PREM };
  for (const id of Object.keys(structs).sort()) eq(`duty of ${id}`, structureDuty(structs[id]), structWant[id] ?? PREM);
  // Exclusive units inherit the duty of the unit they replace (data-driven: every country).
  let inherited = 0;
  for (const cid of COUNTRY_IDS) {
    const tree = getCountryTechTree(cid, null, OLD_MATCH_RULES);
    for (const uid of tree.unitIds) {
      const u = tree.units[uid];
      if (u.replaces) {
        inherited++;
        eq(`${cid}/${uid} inherits ${u.replaces}'s duty`, unitDuty(u), unitDuty(units[u.replaces]));
      } else if (!u.exclusive) eq(`${cid}/${uid} keeps its base duty`, unitDuty(u), unitDuty(units[uid]));
    }
  }
  if (inherited === 0) fail('no exclusive unit with `replaces` was found');

  // reduceRoles basics (the sim wiring and the sim/reducer equivalence are M1.9).
  const s = (id: string, nation: number, roles: number, order: number, extra: Partial<RoleSeat> = {}): RoleSeat => ({
    id,
    nation,
    roles,
    order,
    active: true,
    kind: 'human',
    lastCommandTick: 100,
    ...extra,
  });
  const seats = [s('a', 0, PRES | MIL, 0), s('b', 0, PREM | MINE, 1), s('c', 1, ALL_ROLES, 0)];
  const roleOf = (r: { seats: RoleSeat[] }) => r.seats.map((x) => `${x.id}:${x.roles}:${x.active ? 1 : 0}`).join(' ');
  eq('assign MIL to b', roleOf(reduceRoles(seats, { type: 'ASSIGN_ROLE', playerId: 'a', seat: 'b', role: MIL }, false, 200)), 'a:1:1 b:14:1 c:15:1');
  eq('assign by non-PRES rejected', reduceRoles(seats, { type: 'ASSIGN_ROLE', playerId: 'b', seat: 'a', role: MINE }, false, 200).changed, false);
  eq('assign across nations rejected', reduceRoles(seats, { type: 'ASSIGN_ROLE', playerId: 'a', seat: 'c', role: MIL }, false, 200).changed, false);
  eq('assign multi-bit rejected', reduceRoles(seats, { type: 'ASSIGN_ROLE', playerId: 'a', seat: 'b', role: MIL | PRES }, false, 200).changed, false);
  eq('assign by AI seat rejected', reduceRoles([s('a', 0, PRES | MIL, 0, { kind: 'ai' }), seats[1]], { type: 'ASSIGN_ROLE', playerId: 'a', seat: 'b', role: MIL }, false, 200).changed, false);
  eq('assign in defeated nation rejected', reduceRoles(seats, { type: 'ASSIGN_ROLE', playerId: 'a', seat: 'b', role: MIL }, true, 200).changed, false);
  eq('claim too early', reduceRoles(seats, { type: 'CLAIM_VACANT_ROLE', playerId: 'b', role: MIL }, false, 100 + VACANT_ROLE_IDLE - 1).changed, false);
  eq('claim after idle', roleOf(reduceRoles(seats, { type: 'CLAIM_VACANT_ROLE', playerId: 'b', role: MIL }, false, 100 + VACANT_ROLE_IDLE)), 'a:1:1 b:14:1 c:15:1');
  eq('seat left from a seat rejected', reduceRoles(seats, { type: 'SEAT_LEFT', playerId: 'a', seat: 'b' }, false, 200).changed, false);
  eq('seat left: heir is lowest order', roleOf(reduceRoles(seats, { type: 'SEAT_LEFT', playerId: '#relay', seat: 'b' }, true, 200)), 'a:15:1 b:0:0 c:15:1');
  eq('seat left: last seat keeps its roles', roleOf(reduceRoles(seats, { type: 'SEAT_LEFT', playerId: '#relay', seat: 'c' }, false, 200)), 'a:9:1 b:6:1 c:15:0');
  if (seats[1].roles !== (PREM | MINE) || !seats[1].active) fail('reduceRoles mutated its input');
  console.log('roles: maxClaimable, COMMAND_ROLE_MASK, unit/structure duties (incl. replaces), reduceRoles basics ok');
}

// ---------------------------------------------------------------------------------------------
// Scenario helpers
// ---------------------------------------------------------------------------------------------

const seatDef = (id: string, nationId: string, roles: number, order: number): MatchSeat => ({ id, name: id, nationId, roles, order, kind: 'human' });

/** Nation A: four single-role seats; nation B: two seats (default 2-split); nation C: implicit. */
const SEATS: MatchSeat[] = [
  seatDef('a-pres', 'n-a', PRES, 0),
  seatDef('a-prem', 'n-a', PREM, 1),
  seatDef('a-mine', 'n-a', MINE, 2),
  seatDef('a-mil', 'n-a', MIL, 3),
  seatDef('b-1', 'n-b', PRES | MIL, 0),
  seatDef('b-2', 'n-b', PREM | MINE, 1),
];

function makeConfig(seed: number): MatchConfig {
  return {
    matchId: 'ROLES',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'n-a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'n-b', name: 'B', slot: 1, countryId: 'russia' },
      { id: 'n-c', name: 'C', slot: 2, countryId: 'china' },
    ],
    seats: SEATS,
  };
}

type Body = Record<string, unknown>;
type Sent = [string, Body];

/** Seats of a nation, sorted by id (the routing order). */
function seatsOf(sim: Simulation, nationId: string) {
  return sim.state.seats.filter((s) => sim.state.players[s.nationIndex].id === nationId).slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function unitDutyOf(sim: Simulation, id: unknown): number {
  const e = typeof id === 'number' ? sim.getEntity(id) : undefined;
  const def = e && e.kind === 'unit' ? sim.getUnitDef(e) : undefined;
  return def ? unitDuty(def) : 0;
}

/**
 * Routes an AI command (issued for the whole nation) to the seats allowed to execute it. Unit-list
 * commands are split by unit duty (each id goes to the first seat, by id, that may command it).
 */
function route(sim: Simulation, nationId: string, c: Body): Sent[] {
  const seats = seatsOf(sim, nationId);
  const firstWith = (mask: number) => seats.find((s) => (s.roles & mask) !== 0);
  const nation = sim.findPlayer(nationId)!;
  switch (c.type) {
    case 'MOVE':
    case 'ATTACK': {
      const ids = (c.unitIds as number[]) ?? [];
      const out: Sent[] = [];
      const given = new Set<number>();
      for (const s of seats) {
        if (!commandAllowed(c.type, s.roles)) continue;
        const mine = ids.filter((id) => !given.has(id) && (unitDutyOf(sim, id) & s.roles) !== 0);
        for (const id of mine) given.add(id);
        if (mine.length) out.push([s.id, { ...c, unitIds: mine }]);
      }
      return out;
    }
    case 'BUILD_UNIT': {
      const def = nation.techTree.units[c.unitTypeId as string];
      const s = def ? firstWith(unitDuty(def)) : undefined;
      return s ? [[s.id, c]] : [];
    }
    case 'BUILD_STRUCTURE': {
      const def = nation.techTree.structures[c.structureTypeId as string];
      const s = def ? firstWith(def.role === 'construction' ? PREM : structureDuty(def)) : undefined;
      return s ? [[s.id, c]] : [];
    }
    case 'REPAIR': {
      const s = firstWith(PREM);
      return s ? [[s.id, c]] : [];
    }
    case 'SET_RALLY': {
      const s = firstWith(MIL);
      return s ? [[s.id, c]] : [];
    }
    default: {
      const s = firstWith(COMMAND_ROLE_MASK[c.type as keyof typeof COMMAND_ROLE_MASK] ?? 0);
      return s ? [[s.id, c]] : [];
    }
  }
}

/** Forbidden junk for one tick, given the legit commands already routed for it. */
function junkFor(sim: Simulation, legit: Sent[], t: number): Sent[] {
  const out: Sent[] = [];
  const actors = new Set(legit.map(([id]) => id));
  const others = sim.state.players.map((p) => p.id);
  for (const nationId of ['n-a', 'n-b']) {
    const nation = sim.findPlayer(nationId)!;
    const units = sim.state.entities.filter((e) => e.kind === 'unit' && e.ownerId === nationId && e.hp > 0);
    const structs = sim.state.entities.filter((e) => e.kind === 'structure' && e.ownerId === nationId && e.hp > 0);
    const producer = structs.find((e) => sim.getStructureDef(e)?.productionQueue);
    const spot: TilePos = { x: nation.spawn.x + 2, y: nation.spawn.y + 2 };
    const enemy = sim.state.players.find((p) => p.id !== nationId)!;
    const samples: Body[] = [
      { type: 'MOVE', unitIds: units.map((u) => u.id), target: spot },
      { type: 'ATTACK', unitIds: units.map((u) => u.id), targetId: sim.state.entities.find((e) => e.ownerId === enemy.id && e.hp > 0)?.id ?? 0 },
      { type: 'BUILD_UNIT', producerId: producer?.id ?? 0, unitTypeId: 'rifleman' },
      { type: 'BUILD_STRUCTURE', structureTypeId: 'power_plant', position: spot },
      { type: 'REPAIR', structureIds: structs.map((e) => e.id), enabled: true },
      { type: 'SELL', structureId: structs[0]?.id ?? 0 },
      { type: 'SET_RALLY', structureIds: structs.map((e) => e.id), target: spot },
      { type: 'USE_POWER', powerId: nation.techTree.superweapon.id, target: enemy.spawn },
      ...nation.techTree.supportPowers.map((sp) => ({ type: 'USE_POWER', powerId: sp.id, target: enemy.spawn })),
      { type: 'PROPOSE_ALLIANCE', to: others.find((o) => o !== nationId) },
      { type: 'LEAVE_ALLIANCE' },
      { type: 'LOAD', unitIds: units.map((u) => u.id), transportId: units[0]?.id ?? 0 },
      { type: 'UNLOAD', transportIds: units.map((u) => u.id) },
      { type: 'STOP', unitIds: units.map((u) => u.id) },
    ];
    for (const s of seatsOf(sim, nationId)) {
      // Coarse-forbidden: never reaches dispatch, never counts as activity.
      for (const b of samples) if (!commandAllowed(b.type as string, s.roles)) out.push([s.id, b]);
      if (!actors.has(s.id)) continue;
      // Fine-forbidden (passes the coarse gate, so only from a seat that acts this tick anyway).
      const foreign = units.filter((u) => (unitDutyOf(sim, u.id) & s.roles) === 0).map((u) => u.id);
      if (foreign.length && commandAllowed('MOVE', s.roles)) {
        out.push([s.id, { type: 'MOVE', unitIds: foreign, target: spot }]);
        const tgt = sim.state.entities.find((e) => e.ownerId === enemy.id && e.hp > 0);
        if (tgt) out.push([s.id, { type: 'ATTACK', unitIds: foreign, targetId: tgt.id }]);
        out.push([s.id, { type: 'UNLOAD', transportIds: foreign }]);
        out.push([s.id, { type: 'STOP', unitIds: foreign }]);
      }
      if (commandAllowed('BUILD_UNIT', s.roles)) {
        for (const uid of nation.techTree.unitIds) {
          if ((unitDuty(nation.techTree.units[uid]) & s.roles) !== 0) continue;
          for (const p of structs) if (sim.getStructureDef(p)?.productionQueue === nation.techTree.units[uid].producedBy) out.push([s.id, { type: 'BUILD_UNIT', producerId: p.id, unitTypeId: uid }]);
        }
      }
      if (commandAllowed('BUILD_STRUCTURE', s.roles)) {
        // Copies of other seats' legit placements this seat may not make (they would take the spot).
        for (const [sid, b] of legit) {
          if (sid === s.id || b.type !== 'BUILD_STRUCTURE') continue;
          const def = nation.techTree.structures[b.structureTypeId as string];
          if (!def) continue;
          const need = def.role === 'construction' ? PREM : structureDuty(def);
          if ((need & s.roles) === 0) out.push([s.id, b]);
        }
        // A placeable structure this seat has no duty for (it would change the state if accepted).
        if (t % 10 === 0) {
          for (const sid of nation.techTree.structureIds) {
            const def = nation.techTree.structures[sid];
            if (!def.buildable || (structureDuty(def) & s.roles) !== 0) continue;
            const pos = placeableNear(sim, nationId, sid);
            if (pos) out.push([s.id, { type: 'BUILD_STRUCTURE', structureTypeId: sid, position: pos }]);
          }
        }
      }
      if (commandAllowed('REPAIR', s.roles) && (s.roles & PREM) === 0) {
        const nonMining = structs.filter((e) => (structureDuty(sim.getStructureDef(e)!) & MINE) === 0).map((e) => e.id);
        if (nonMining.length) out.push([s.id, { type: 'REPAIR', structureIds: nonMining, enabled: true }]);
      }
      // SET_RALLY from a MINING-only seat is legitimate since M1.10 (it sets miningRally).
      // CANCEL_QUEUE_ITEM (M1.10): items another seat queued, from a seat without PREM/PRES.
      if ((s.roles & (PREM | PRES)) === 0) {
        const me = sim.state.seats.indexOf(s);
        for (const p of structs) {
          for (let i = 0; i < p.productionSeats.length; i++) {
            if (p.productionSeats[i] !== me) out.push([s.id, { type: 'CANCEL_QUEUE_ITEM', producerId: p.id, index: i }]);
          }
        }
      }
    }
  }
  return out;
}

function placeableNear(sim: Simulation, nationId: string, sid: string): TilePos | null {
  const sp = sim.findPlayer(nationId)!.spawn;
  for (let r = 2; r < 10; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const p = { x: sp.x + dx, y: sp.y + dy };
        if (sim.canPlaceStructure(nationId, sid, p)) return p;
      }
  return null;
}

function stamp(tick: number, list: Sent[], seqs: Map<string, number>): GameCommand[] {
  return list
    .map(([sender, body]) => {
      const seq = seqs.get(sender) ?? 0;
      seqs.set(sender, seq + 1);
      return { ...body, playerId: sender, tick, seq } as unknown as GameCommand;
    })
    .sort(compareCommands);
}

interface RunStats {
  hashes: string[];
  routed: Record<string, number>;
  junk: number;
  structuresA: number;
}

/**
 * AI-driven run (one AIController per nation, nation C via its implicit seat). Junk is stamped
 * with its own per-sender seq counter so the legit commands keep identical seqs in both runs.
 */
function runRouted(seed: number, ticks: number, withJunk: boolean): RunStats {
  const sim = new Simulation(makeConfig(seed));
  const nations = ['n-a', 'n-b', 'n-c'];
  const bots = nations.map((id) => new AIController(sim, id, 'hard'));
  const seqs = new Map<string, number>();
  const junkSeqs = new Map<string, number>();
  const routed: Record<string, number> = {};
  let junk = 0;
  const hashes: string[] = [];
  let pending: GameCommand[] = [];
  for (let t = 0; t <= ticks; t++) {
    sim.step(pending);
    if (t % 50 === 0) hashes.push(sim.stateHashParts().join('.'));
    const legit: Sent[] = [];
    bots.forEach((bot, i) => {
      for (const c of bot.update()) {
        const body = c as unknown as Body;
        const sent = nations[i] === 'n-c' ? ([['n-c', body]] as Sent[]) : route(sim, nations[i], body);
        for (const [sid, b] of sent) routed[`${sid}:${b.type as string}`] = (routed[`${sid}:${b.type as string}`] ?? 0) + 1;
        legit.push(...sent);
      }
    });
    pending = stamp(t + 1, legit, seqs);
    if (withJunk) {
      // Junk seqs start far above any legit seq: compareCommands then orders it after the legit
      // commands of the same sender, and the legit seqs are untouched.
      const j = junkFor(sim, legit, t);
      junk += j.length;
      const stamped = j.map(([sender, body]) => {
        const seq = (junkSeqs.get(sender) ?? 1_000_000) + 1;
        junkSeqs.set(sender, seq);
        return { ...body, playerId: sender, tick: t + 1, seq } as unknown as GameCommand;
      });
      pending = [...pending, ...stamped].sort(compareCommands);
    }
  }
  const structuresA = sim.state.entities.filter((e: Entity) => e.kind === 'structure' && e.ownerId === 'n-a' && e.hp > 0).length;
  return { hashes, routed, junk, structuresA };
}

function checkFilterEquivalence(): void {
  const TICKS = 2400;
  for (const seed of [4242, 777]) {
    const clean = runRouted(seed, TICKS, false);
    const dirty = runRouted(seed, TICKS, true);
    if (dirty.junk < 1000) fail(`too little junk (${dirty.junk})`);
    for (let i = 0; i < clean.hashes.length; i++) {
      if (clean.hashes[i] !== dirty.hashes[i]) fail(`seed ${seed}: junk changed the hash at sample ${i} (tick ${i * 50})`);
    }
    eq(`seed ${seed}: routed commands`, dirty.routed, clean.routed);
    // The routed run really exercised the split roles.
    for (const key of ['a-prem:BUILD_STRUCTURE', 'a-mil:BUILD_UNIT', 'a-mine:BUILD_UNIT', 'b-1:BUILD_UNIT', 'b-2:BUILD_STRUCTURE']) {
      if (!clean.routed[key]) fail(`seed ${seed}: no ${key} was routed (${JSON.stringify(clean.routed)})`);
    }
    if (clean.structuresA < 4) fail(`seed ${seed}: nation A built too little (${clean.structuresA} structures)`);
    console.log(`roles: filter equivalence seed ${seed}: ${clean.hashes.length} samples identical with ${dirty.junk} forbidden commands`);
  }
}

// ---------------------------------------------------------------------------------------------
// Direct fine-rule checks
// ---------------------------------------------------------------------------------------------

function checkFineRules(): void {
  const sim = new Simulation(makeConfig(99));
  const seqs = new Map<string, number>();
  let t = 0;
  const step = (list: Sent[]) => sim.step(stamp(t++, list, seqs));
  for (let i = 0; i < 3; i++) step([]);
  const a = sim.findPlayer('n-a')!;
  const mine = (pred: (e: Entity) => boolean) => sim.state.entities.find((e) => e.ownerId === 'n-a' && e.hp > 0 && pred(e));
  const mcv = mine((e) => e.typeId === 'mcv');
  const fighter = mine((e) => e.kind === 'unit' && unitDutyOf(sim, e.id) === MIL && e.order === 'idle' && !e.naval && e.layer !== 'air');
  if (!mcv || !fighter) fail('nation A needs an MCV and a combat unit');
  const target = { x: a.spawn.x + 3, y: a.spawn.y + 1 };

  // MOVE: per-unit duty.
  step([['a-mil', { type: 'MOVE', unitIds: [mcv.id], target }], ['a-mine', { type: 'MOVE', unitIds: [fighter.id], target }]]);
  eq('MIL cannot move the MCV', mcv.order, 'idle');
  eq('MINING cannot move a combat unit', fighter.order, 'idle');
  eq('fine-rule rejection still counts as activity', sim.findSeat('a-mil')?.lastCommandTick, t - 1);
  eq('PRES fails the coarse MOVE gate (no activity)', (step([['a-pres', { type: 'MOVE', unitIds: [fighter.id], target }]]), sim.findSeat('a-pres')?.lastCommandTick), 0);
  step([['a-mil', { type: 'MOVE', unitIds: [fighter.id, mcv.id], target }]]);
  eq('MIL moves the combat unit', fighter.order, 'move');
  eq('MIL still cannot move the MCV', mcv.order, 'idle');

  // MCV deploy: PREM only (MINING / PRES pass the coarse BUILD_STRUCTURE gate).
  const cy = a.techTree.structureIds.find((id) => a.techTree.structures[id].role === 'construction')!;
  // Drive the MCV (as PREM) to open ground where a yard fits around it.
  const anchorAround = (): TilePos | null => {
    const tx = Math.floor(mcv.x / 256);
    const ty = Math.floor(mcv.y / 256);
    for (let dy = -2; dy <= 0; dy++) for (let dx = -2; dx <= 0; dx++) if (sim.canPlaceStructure('n-a', cy, { x: tx + dx, y: ty + dy })) return { x: tx + dx, y: ty + dy };
    return null;
  };
  let at = mcv.order === 'idle' ? anchorAround() : null;
  for (const [dx, dy] of [[8, 0], [0, 8], [-8, 0], [0, -8], [8, 8], [-8, -8], [8, -8], [-8, 8]]) {
    if (at) break;
    const dest = { x: Math.max(1, Math.min(sim.state.width - 2, a.spawn.x + dx)), y: Math.max(1, Math.min(sim.state.height - 2, a.spawn.y + dy)) };
    step([['a-prem', { type: 'MOVE', unitIds: [mcv.id], target: dest }]]);
    for (let i = 0; i < 600 && mcv.order !== 'idle'; i++) step([]);
    at = anchorAround();
  }
  if (!at) fail('no deploy spot for the MCV');
  const yards = () => sim.state.entities.filter((e) => e.ownerId === 'n-a' && e.kind === 'structure' && e.typeId === cy && e.hp > 0).length;
  const before = yards();
  step([['a-mine', { type: 'BUILD_STRUCTURE', structureTypeId: cy, position: at }], ['a-pres', { type: 'BUILD_STRUCTURE', structureTypeId: cy, position: at }]]);
  eq('MINING/PRES cannot deploy the MCV', yards(), before);
  step([['a-prem', { type: 'BUILD_STRUCTURE', structureTypeId: cy, position: at }]]);
  step([]);
  eq('PREM deploys the MCV', yards(), before + 1);
  for (let i = 0; i < 5; i++) step([]);

  // BUILD_STRUCTURE duty: MINING may not place a power plant; PREM may. MINING may place a refinery.
  const findSpot = (sid: string): TilePos => {
    for (let r = 2; r < 14; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const p = { x: a.spawn.x + dx, y: a.spawn.y + dy };
          if (sim.canPlaceStructure('n-a', sid, p)) return p;
        }
    return fail(`no spot for ${sid}`);
  };
  const count = (sid: string) => sim.state.entities.filter((e) => e.ownerId === 'n-a' && e.kind === 'structure' && e.typeId === sid && e.hp > 0).length;
  const pp = findSpot('power_plant');
  step([['a-mine', { type: 'BUILD_STRUCTURE', structureTypeId: 'power_plant', position: pp }], ['a-pres', { type: 'BUILD_STRUCTURE', structureTypeId: 'power_plant', position: pp }]]);
  eq('MINING/PRES cannot place a power plant', count('power_plant'), 0);
  step([['a-prem', { type: 'BUILD_STRUCTURE', structureTypeId: 'power_plant', position: pp }]]);
  eq('PREM places a power plant', count('power_plant'), 1);
  for (let i = 0; i < 1200 && !mine((e) => e.typeId === 'power_plant' && e.complete); i++) step([]);
  if (!mine((e) => e.typeId === 'power_plant' && e.complete)) fail('power plant never completed');
  const rf = findSpot('refinery');
  step([['a-mine', { type: 'BUILD_STRUCTURE', structureTypeId: 'refinery', position: rf }]]);
  eq('MINING places a refinery', count('refinery'), 1);
  for (let i = 0; i < 2000 && !mine((e) => e.typeId === 'refinery' && e.complete); i++) step([]);
  const refinery = mine((e) => e.typeId === 'refinery' && e.complete);
  const plant = mine((e) => e.typeId === 'power_plant' && e.complete);
  if (!refinery || !plant) fail('refinery never completed');

  // REPAIR: MINING on the (mining-duty) refinery only; PREM on anything.
  refinery.hp -= 100;
  plant.hp -= 100;
  step([['a-mine', { type: 'REPAIR', structureIds: [refinery.id, plant.id], enabled: true }]]);
  eq('MINING repairs the refinery', refinery.repairing, true);
  eq('MINING cannot repair the power plant', plant.repairing, false);
  step([['a-prem', { type: 'REPAIR', structureIds: [plant.id], enabled: true }]]);
  eq('PREM repairs the power plant', plant.repairing, true);

  // BUILD_UNIT duty and SET_RALLY (MIL only until miningRally lands in M1.10).
  const harvester = mine((e) => e.kind === 'unit' && e.typeId === 'harvester');
  if (!harvester) fail('the refinery gave no harvester');
  step([['a-mil', { type: 'MOVE', unitIds: [harvester.id], target }]]);
  eq('MIL cannot move a harvester', harvester.order === 'move', false);
  step([['a-mine', { type: 'MOVE', unitIds: [harvester.id], target }]]);
  eq('MINING moves a harvester', harvester.order, 'move');
  console.log('roles: fine rules (unit duty, MCV deploy, structure duty, REPAIR) ok');
}

/**
 * LOAD (design (b)): the seat must be allowed to command the transport as well as each boarder.
 * Throwaway sim: an idle combat unit is retyped into a hover_transport (MINING|MIL duty), so the
 * Premier (who may command the MCV boarder) must still be refused, while MIL may load its unit.
 */
function checkLoadDuty(): void {
  const sim = new Simulation(makeConfig(99));
  const seqs = new Map<string, number>();
  let t = 0;
  const step = (list: Sent[]) => sim.step(stamp(t++, list, seqs));
  for (let i = 0; i < 3; i++) step([]);
  const idleMil = sim.state.entities.filter(
    (e) => e.ownerId === 'n-a' && e.hp > 0 && e.kind === 'unit' && unitDutyOf(sim, e.id) === MIL && e.order === 'idle' && !e.naval && e.layer !== 'air',
  );
  const mcv = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.hp > 0 && e.typeId === 'mcv');
  if (!mcv || idleMil.length < 2) fail('LOAD check: nation A needs an MCV and two idle combat units');
  const [tr, boarder] = idleMil;
  (tr as { typeId: string }).typeId = 'hover_transport';
  if (!sim.getUnitDef(tr)?.transportCapacity) fail('LOAD check: retyped unit is not a transport');
  step([['a-prem', { type: 'LOAD', transportId: tr.id, unitIds: [mcv.id] }]]);
  eq('PREM cannot load the MCV into a transport it may not command', mcv.order === 'board' || mcv.transportId === tr.id, false);
  step([['a-mil', { type: 'LOAD', transportId: tr.id, unitIds: [boarder.id] }]]);
  eq('MIL loads its unit into the transport', boarder.order === 'board' || boarder.transportId === tr.id, true);
  console.log('roles: LOAD needs duty for the transport and the boarders ok');
}

export function checkRoles(): void {
  checkEffectiveRoles();
  checkTables();
  checkFineRules();
  checkLoadDuty();
  checkFilterEquivalence();
}
