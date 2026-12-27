/**
 * Nation roles shared by the engine, relay and client (design (a)). Pure TS, no runtime deps.
 *
 * - M1.7: the role bits, the default splits and `effectiveRoles` (used by the sim to repair a nation
 *   whose configured seats do not partition the roles).
 * - M1.8: the coarse command table `COMMAND_ROLE_MASK`, `maxClaimable` and the pure `reduceRoles`.
 * - M1.9: ASSIGN_ROLE / CLAIM_VACANT_ROLE in the table; the sim applies every role/seat command
 *   through `reduceRoles`. Unit/structure duties live in src/config/roles.ts.
 * - World Crisis (docs/theatre-design.md) has eight chairs instead of four roles. The functions below take the match's RoleSet
 *   (roleSetOf) as their last argument; without one they work with the four roles.
 */

import {
  ALL_CHAIRS,
  CHAIR_AIR,
  CHAIR_DEFENCE,
  CHAIR_FINANCE,
  CHAIR_GROUND,
  CHAIR_INTEL,
  CHAIR_NAVY,
  CHAIR_OFFER,
  CHAIR_ORDER,
  CHAIR_PRESIDENT,
  CHAIR_SPECIAL,
  CHAIR_TITLES,
  SEATS_PER_SIDE,
  firstOffered,
} from '../config/theatre/chairs';
import { RELAY_SEAT_ID, type CommandType, type MatchConfig } from './types';

export const ROLE_PRESIDENT = 1;
export const ROLE_PREMIER = 2;
export const ROLE_MINING = 4;
export const ROLE_MILITARY = 8;
export const ALL_ROLES = 15;
/** Role bitmask: any subset of ALL_ROLES. */
export type RoleMask = number;

/** Canonical role order (tie-break order when assigning unclaimed roles). */
export const ROLE_ORDER: readonly RoleMask[] = [ROLE_PRESIDENT, ROLE_PREMIER, ROLE_MINING, ROLE_MILITARY];

/** Generic titles, the same for every nation. */
export const ROLE_TITLES: Readonly<Record<RoleMask, string>> = {
  [ROLE_PRESIDENT]: 'President',
  [ROLE_PREMIER]: 'Premier',
  [ROLE_MINING]: 'Mining Command',
  [ROLE_MILITARY]: 'Chief of Defence',
};

export const MAX_SEATS_PER_NATION = 4;

/** Default role split by seat count, in join order (index = seats - 1). */
export const DEFAULT_ROLE_SPLITS: readonly (readonly RoleMask[])[] = [
  [ALL_ROLES],
  [ROLE_PRESIDENT | ROLE_MILITARY, ROLE_PREMIER | ROLE_MINING],
  [ROLE_PRESIDENT | ROLE_MINING, ROLE_PREMIER, ROLE_MILITARY],
  [ROLE_PRESIDENT, ROLE_PREMIER, ROLE_MINING, ROLE_MILITARY],
];

/** The roles of one kind of match and what they may do. */
export interface RoleSet {
  all: RoleMask;
  order: readonly RoleMask[];
  titles: Readonly<Record<RoleMask, string>>;
  /** Default split by seat count (index = seats - 1); empty with a bot heir. */
  splits: readonly (readonly RoleMask[])[];
  maxSeats: number;
  commands: Readonly<Record<CommandType, RoleMask>>;
  /** A bot seat per nation holds every role no person holds, and takes over from whoever leaves. */
  botHeir: boolean;
}

/** True for an integer mask within the set's roles (0 allowed: a spectating seat). */
export function isRoleMask(v: unknown, set: Pick<RoleSet, 'all'> = NATION_ROLES): v is RoleMask {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= set.all;
}

/** True when the masks are pairwise disjoint and together cover every role of the set. */
export function isRolePartition(masks: readonly RoleMask[], set: Pick<RoleSet, 'all'> = NATION_ROLES): boolean {
  let seen = 0;
  for (const m of masks) {
    if (!isRoleMask(m, set) || (seen & m) !== 0) return false;
    seen |= m;
  }
  return seen === set.all;
}

/** How many roles a mask holds. */
export function countRoles(mask: RoleMask): number {
  let n = 0;
  for (let m = mask; m !== 0; m &= m - 1) n++;
  return n;
}

/**
 * Effective roles of one nation's seats, given in join order (1..MAX_SEATS_PER_NATION entries),
 * from their claims (design (a)):
 * - nobody claimed anything: DEFAULT_ROLE_SPLITS;
 * - otherwise claims stand (made disjoint in join order: an earlier seat keeps a contested bit) and
 *   each unclaimed bit, in ROLE_ORDER, goes to the seat with the fewest roles (ties: earliest seat).
 * Every role ends up with exactly one holder. Pure and deterministic.
 * With a bot heir the last seat is the bot's (BOT_SEAT_ORDER) and gets every unclaimed role.
 */
export function effectiveRoles(claims: readonly RoleMask[], set: RoleSet = NATION_ROLES): RoleMask[] {
  const n = claims.length;
  if (n === 0) return [];
  if (n > set.maxSeats) throw new Error(`effectiveRoles: at most ${set.maxSeats} seats`);
  let taken = 0;
  const out = claims.map((c) => {
    const own = (isRoleMask(c, set) ? c : 0) & ~taken;
    taken |= own;
    return own;
  });
  if (set.botHeir) {
    out[n - 1] |= set.all & ~taken;
    return out;
  }
  if (taken === 0) return [...set.splits[n - 1]];
  for (const bit of set.order) {
    if ((taken & bit) !== 0) continue;
    let best = 0;
    for (let i = 1; i < n; i++) if (countRoles(out[i]) < countRoles(out[best])) best = i;
    out[best] |= bit;
    taken |= bit;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Command permissions (design (c)) — M1.8
// ---------------------------------------------------------------------------------------------

/** Roles that may command units (MOVE, ATTACK, LOAD, UNLOAD) and queue units; per-unit duty decides. */
const UNIT_COMMANDERS = ROLE_MILITARY | ROLE_MINING | ROLE_PREMIER;

/**
 * Coarse permission table (design (c)): a seat may issue a command only if it holds at least one
 * of these roles. The relay (M2) and the sim's first gate use it; the sim then applies the fine
 * per-entity duty rules. Relay-only commands (SEAT_LEFT) have mask 0 and take a separate path.
 */
export const COMMAND_ROLE_MASK: Readonly<Record<CommandType, RoleMask>> = {
  MOVE: UNIT_COMMANDERS,
  ATTACK: UNIT_COMMANDERS,
  LOAD: UNIT_COMMANDERS,
  UNLOAD: UNIT_COMMANDERS,
  BUILD_UNIT: UNIT_COMMANDERS,
  BUILD_STRUCTURE: ROLE_PREMIER | ROLE_MINING | ROLE_PRESIDENT,
  REPAIR: ROLE_PREMIER | ROLE_MINING,
  SELL: ROLE_PREMIER,
  SET_RALLY: ROLE_MILITARY | ROLE_MINING,
  USE_POWER: ROLE_PRESIDENT,
  PROPOSE_ALLIANCE: ROLE_PRESIDENT,
  RESPOND_ALLIANCE: ROLE_PRESIDENT,
  CANCEL_PROPOSAL: ROLE_PRESIDENT,
  VETO_PROPOSAL: ROLE_PRESIDENT,
  LEAVE_ALLIANCE: ROLE_PRESIDENT,
  ASSIGN_ROLE: ROLE_PRESIDENT,
  CLAIM_VACANT_ROLE: ALL_ROLES,
  CANCEL_QUEUE_ITEM: ALL_ROLES,
  STOP: UNIT_COMMANDERS,
  DRIVE: UNIT_COMMANDERS,
  FIRE_AT: UNIT_COMMANDERS,
  RELEASE_UNIT: UNIT_COMMANDERS,
  USE_ABILITY: UNIT_COMMANDERS,
  SEAT_LEFT: 0,
  // World Crisis only (CABINET_ROLES).
  SEAT_JOINED: 0,
  RELEASE_ROLE: 0,
  PRESENT: 0,
  ASK_CHAIR: 0,
  SET_BUDGET: 0,
  GRANT_FUNDS: 0,
  SET_PRIORITY: 0,
  BUY: 0,
  LAUNCH: 0,
  LAY_MINES: 0,
  SET_FIRE_POLICY: 0,
  SET_AIM: 0,
  OFFER_PEACE: 0,
  ANSWER_PEACE: 0,
  ASK_STATE: 0,
  TRADE_PACT: 0,
  SEND_AID: 0,
  RUN_OP: 0,
  ACCEPT_DEAL: 0,
};

/** The four roles of an ordinary battle. */
export const NATION_ROLES: RoleSet = {
  all: ALL_ROLES,
  order: ROLE_ORDER,
  titles: ROLE_TITLES,
  splits: DEFAULT_ROLE_SPLITS,
  maxSeats: MAX_SEATS_PER_NATION,
  commands: COMMAND_ROLE_MASK,
  botHeir: false,
};

/** Chairs that lead units; each unit's duty decides which of them. */
const FORCES = CHAIR_GROUND | CHAIR_NAVY | CHAIR_AIR;

/** The eight chairs of World Crisis (docs/theatre-design.md, sections 3 and 14). */
export const CABINET_ROLES: RoleSet = {
  all: ALL_CHAIRS,
  order: CHAIR_ORDER,
  titles: CHAIR_TITLES,
  splits: [],
  maxSeats: SEATS_PER_SIDE,
  botHeir: true,
  commands: {
    MOVE: FORCES,
    ATTACK: FORCES,
    STOP: FORCES,
    LOAD: FORCES,
    UNLOAD: FORCES,
    DRIVE: FORCES,
    FIRE_AT: FORCES,
    RELEASE_UNIT: FORCES,
    USE_ABILITY: FORCES,
    BUILD_UNIT: FORCES,
    SET_RALLY: FORCES,
    BUILD_STRUCTURE: CHAIR_DEFENCE,
    REPAIR: CHAIR_DEFENCE,
    SELL: CHAIR_DEFENCE,
    USE_POWER: CHAIR_PRESIDENT,
    ASSIGN_ROLE: CHAIR_PRESIDENT,
    CLAIM_VACANT_ROLE: ALL_CHAIRS,
    CANCEL_QUEUE_ITEM: ALL_CHAIRS,
    PROPOSE_ALLIANCE: 0,
    RESPOND_ALLIANCE: 0,
    CANCEL_PROPOSAL: 0,
    VETO_PROPOSAL: 0,
    LEAVE_ALLIANCE: 0,
    SEAT_LEFT: 0,
    SEAT_JOINED: 0,
    RELEASE_ROLE: ALL_CHAIRS,
    PRESENT: ALL_CHAIRS,
    ASK_CHAIR: ALL_CHAIRS,
    SET_BUDGET: CHAIR_FINANCE,
    GRANT_FUNDS: CHAIR_FINANCE,
    SET_PRIORITY: CHAIR_DEFENCE,
    BUY: CHAIR_NAVY | CHAIR_AIR | CHAIR_INTEL,
    LAUNCH: CHAIR_NAVY | CHAIR_AIR | CHAIR_INTEL,
    LAY_MINES: CHAIR_NAVY,
    SET_FIRE_POLICY: CHAIR_DEFENCE,
    SET_AIM: CHAIR_PRESIDENT,
    OFFER_PEACE: CHAIR_PRESIDENT,
    ANSWER_PEACE: CHAIR_PRESIDENT,
    ASK_STATE: CHAIR_PRESIDENT,
    TRADE_PACT: CHAIR_FINANCE,
    SEND_AID: CHAIR_FINANCE,
    RUN_OP: CHAIR_SPECIAL | CHAIR_INTEL | CHAIR_DEFENCE | CHAIR_PRESIDENT | CHAIR_FINANCE | CHAIR_GROUND | CHAIR_NAVY,
    ACCEPT_DEAL: CHAIR_PRESIDENT | CHAIR_FINANCE,
  },
};

/** The roles a match (or room) is played with. */
export function roleSetOf(c: { theatre?: MatchConfig['theatre'] | null }): RoleSet {
  return c.theatre ? CABINET_ROLES : NATION_ROLES;
}

/**
 * True when a seat holding `roles` passes the coarse gate for `type` (unknown types: false).
 * A mask of every role means "any seat" (design (b): any active seat may CLAIM_VACANT_ROLE), so it
 * also admits a seat holding no role (a spectator of its nation).
 */
export function commandAllowed(type: string, roles: RoleMask, set: RoleSet = NATION_ROLES): boolean {
  if (!Object.prototype.hasOwnProperty.call(set.commands, type)) return false;
  const mask = set.commands[type as CommandType];
  return mask === set.all || (mask & roles) !== 0;
}

/**
 * Most roles one seat may claim in the lobby while the other seats of its nation have no claim
 * (anti-hoarding): ceil(4 / seatsInNation). 0 or fewer seats: 0.
 */
export function maxClaimable(seatsInNation: number): number {
  if (!Number.isInteger(seatsInNation) || seatsInNation <= 0) return 0;
  const n = Math.min(seatsInNation, MAX_SEATS_PER_NATION);
  return Math.floor((ROLE_ORDER.length + n - 1) / n);
}

/** True for exactly one role bit. */
export function isSingleRole(v: unknown, set: Pick<RoleSet, 'all'> = NATION_ROLES): v is RoleMask {
  return isRoleMask(v, set) && v !== 0 && (v & (v - 1)) === 0;
}

// ---------------------------------------------------------------------------------------------
// Role reducer (design (a), (b) "Role and seat commands") — shared by the sim (M1.9) and the
// relay mirror (M2). Pure: never mutates its input.
// ---------------------------------------------------------------------------------------------

/** Ticks a role holder must be idle before another seat of its nation may claim the role. */
export const VACANT_ROLE_IDLE = 3600;

/** The seat fields the reducer reads and writes. `nation` is any stable nation key. */
export interface RoleSeat {
  id: string;
  nation: number | string;
  roles: RoleMask;
  order: number;
  active: boolean;
  kind: 'human' | 'ai';
  lastCommandTick: number;
}

/** The role/seat commands the reducer understands (structurally matches the GameCommand variants). */
export type RoleCommand =
  | { type: 'ASSIGN_ROLE'; playerId: string; seat: string; role: RoleMask }
  | { type: 'CLAIM_VACANT_ROLE'; playerId: string; role: RoleMask }
  | { type: 'SEAT_LEFT'; playerId: string; seat: string }
  | { type: 'RELEASE_ROLE'; playerId: string; role: RoleMask }
  | { type: 'SEAT_JOINED'; playerId: string; seat: string; roles: RoleMask };
export const ROLE_COMMAND_TYPES = ['ASSIGN_ROLE', 'CLAIM_VACANT_ROLE', 'SEAT_LEFT', 'RELEASE_ROLE', 'SEAT_JOINED'] as const satisfies readonly RoleCommand['type'][];

export function isRoleCommand(cmd: { type: string }): cmd is RoleCommand {
  return (ROLE_COMMAND_TYPES as readonly string[]).includes(cmd.type);
}

export interface RoleReduction<S extends RoleSeat> {
  /** The new seats (same array instance when nothing changed). */
  seats: S[];
  /** False when the command was rejected or had no effect. */
  changed: boolean;
}

const byOrderThenId = (a: RoleSeat, b: RoleSeat): number => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Applies one ASSIGN_ROLE / CLAIM_VACANT_ROLE / SEAT_LEFT to `seats` (all nations' seats):
 * - SEAT_LEFT{seat} (only from RELAY_SEAT_ID, applied even when the nation is defeated): the seat
 *   becomes inactive; its roles go to the active seat of the same nation with the lowest order
 *   (ties: lowest id). With no active seat left the roles stay (the sim starts abandonment).
 * - ASSIGN_ROLE{seat, role} (issuer: active, non-AI, holds PRES, nation not defeated): `role` is a
 *   single bit; the target is an active seat of the same nation; the bit moves to the target.
 * - CLAIM_VACANT_ROLE{role} (issuer: active, nation not defeated): succeeds when the current holder
 *   is inactive or its lastCommandTick <= tick - VACANT_ROLE_IDLE.
 * A seat id equal to RELAY_SEAT_ID is never a target. Every other input is rejected unchanged.
 *
 * With a bot heir (World Crisis) the nation's active AI seat holds what no person holds:
 * - SEAT_LEFT gives the leaver's roles to it, CLAIM_VACANT_ROLE takes from it at once, and it issues no role command;
 * - ASSIGN_ROLE never takes a person's last role;
 * - RELEASE_ROLE{role} (issuer: active, not the bot, holds it): the role goes to the bot;
 * - SEAT_JOINED{seat, roles} (only from RELAY_SEAT_ID): an inactive human seat becomes active with those of `roles` the bot
 *   holds; if none, with the first role of CHAIR_OFFER the bot holds; if the bot holds none, with the first one of the person
 *   who holds most (ties: higher order), unless that is his last. Its lastCommandTick is `tick`.
 */
export function reduceRoles<S extends RoleSeat>(seats: S[], cmd: RoleCommand, nationDefeated: boolean, tick: number, set: RoleSet = NATION_ROLES): RoleReduction<S> {
  const none: RoleReduction<S> = { seats, changed: false };
  if (!cmd || typeof cmd !== 'object' || typeof cmd.playerId !== 'string') return none;
  const find = (id: unknown) => (typeof id === 'string' && id !== RELAY_SEAT_ID ? seats.findIndex((s) => s.id === id) : -1);
  const replace = (patch: Map<number, Partial<RoleSeat>>): RoleReduction<S> => ({
    seats: seats.map((s, i) => (patch.has(i) ? { ...s, ...patch.get(i) } : s)),
    changed: true,
  });

  if (cmd.type === 'SEAT_LEFT') {
    if (cmd.playerId !== RELAY_SEAT_ID) return none;
    const ti = find(cmd.seat);
    if (ti < 0 || !seats[ti].active) return none;
    const left = seats[ti];
    const bot = set.botHeir ? botSeat(seats, left.nation) : undefined;
    const heirs = bot ? [bot] : seats.filter((s, i) => i !== ti && s.active && s.nation === left.nation).sort(byOrderThenId);
    const patch = new Map<number, Partial<RoleSeat>>();
    if (heirs.length) {
      const hi = seats.indexOf(heirs[0]);
      patch.set(hi, { roles: seats[hi].roles | left.roles });
      patch.set(ti, { active: false, roles: 0 });
    } else {
      patch.set(ti, { active: false });
    }
    return replace(patch);
  }

  if (cmd.type === 'SEAT_JOINED') {
    if (!set.botHeir || cmd.playerId !== RELAY_SEAT_ID || nationDefeated || !isRoleMask(cmd.roles, set)) return none;
    const ti = find(cmd.seat);
    if (ti < 0 || seats[ti].active || seats[ti].kind !== 'human') return none;
    const joiner = seats[ti];
    const bot = botSeat(seats, joiner.nation);
    let from: S | undefined = bot;
    let roles = bot ? bot.roles & cmd.roles || firstOffered(bot.roles) : 0;
    if (roles === 0) {
      const people = seats.filter((s) => s.active && s.kind === 'human' && s.nation === joiner.nation);
      from = people.sort((a, b) => countRoles(b.roles) - countRoles(a.roles) || -byOrderThenId(a, b))[0];
      roles = from && countRoles(from.roles) > 1 ? (CHAIR_OFFER.find((c) => (from!.roles & c) !== 0) ?? 0) : 0;
    }
    const patch = new Map<number, Partial<RoleSeat>>([[ti, { active: true, roles, lastCommandTick: tick }]]);
    if (from && roles !== 0) patch.set(seats.indexOf(from), { roles: from.roles & ~roles });
    return replace(patch);
  }

  if (cmd.playerId === RELAY_SEAT_ID || nationDefeated) return none;
  const ii = find(cmd.playerId);
  if (ii < 0 || !seats[ii].active) return none;
  const issuer = seats[ii];
  if (!isSingleRole(cmd.role, set) || (set.botHeir && issuer.kind === 'ai')) return none;
  const role = cmd.role;
  const hi = seats.findIndex((s) => s.nation === issuer.nation && (s.roles & role) !== 0);

  if (cmd.type === 'ASSIGN_ROLE') {
    if (issuer.kind === 'ai' || (issuer.roles & ROLE_PRESIDENT) === 0) return none;
    const ti = find(cmd.seat);
    if (ti < 0 || !seats[ti].active || seats[ti].nation !== issuer.nation || (seats[ti].roles & role) !== 0) return none;
    if (set.botHeir && hi >= 0 && seats[hi].kind === 'human' && seats[hi].active && seats[hi].roles === role) return none;
    const patch = new Map<number, Partial<RoleSeat>>([[ti, { roles: seats[ti].roles | role }]]);
    if (hi >= 0) patch.set(hi, { roles: seats[hi].roles & ~role });
    return replace(patch);
  }

  if (cmd.type === 'CLAIM_VACANT_ROLE') {
    if (hi === ii) return none;
    if (hi >= 0 && seats[hi].active && !(set.botHeir && seats[hi].kind === 'ai') && seats[hi].lastCommandTick > tick - VACANT_ROLE_IDLE) return none;
    const patch = new Map<number, Partial<RoleSeat>>([[ii, { roles: issuer.roles | role }]]);
    if (hi >= 0) patch.set(hi, { roles: seats[hi].roles & ~role });
    return replace(patch);
  }

  if (cmd.type === 'RELEASE_ROLE') {
    const bot = set.botHeir ? botSeat(seats, issuer.nation) : undefined;
    if (!bot || hi !== ii) return none;
    return replace(new Map<number, Partial<RoleSeat>>([[ii, { roles: issuer.roles & ~role }], [seats.indexOf(bot), { roles: bot.roles | role }]]));
  }
  return none;
}

function botSeat<S extends RoleSeat>(seats: readonly S[], nation: RoleSeat['nation']): S | undefined {
  return seats.find((s) => s.kind === 'ai' && s.active && s.nation === nation);
}

/** The idle rule of World Crisis runs after the commands of every tick divisible by this, in the sim and in the relay's mirror. */
export const IDLE_CHECK_TICKS = 100;

/** The roles of every person who has been silent for VACANT_ROLE_IDLE pass to the bot of his nation. */
export function reduceIdle<S extends RoleSeat>(seats: S[], tick: number): RoleReduction<S> {
  const gained = new Map<S, RoleMask>();
  const idle = new Set<S>();
  for (const s of seats) {
    if (s.kind !== 'human' || !s.active || s.roles === 0 || s.lastCommandTick > tick - VACANT_ROLE_IDLE) continue;
    const bot = botSeat(seats, s.nation);
    if (!bot) continue;
    idle.add(s);
    gained.set(bot, (gained.get(bot) ?? 0) | s.roles);
  }
  if (idle.size === 0) return { seats, changed: false };
  return { seats: seats.map((s) => (idle.has(s) ? { ...s, roles: 0 } : gained.has(s) ? { ...s, roles: s.roles | gained.get(s)! } : s)), changed: true };
}
