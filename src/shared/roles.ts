/**
 * Nation roles shared by the engine, relay and client (design (a)). Pure TS, no runtime deps.
 *
 * - M1.7: the role bits, the default splits and `effectiveRoles` (used by the sim to repair a nation
 *   whose configured seats do not partition the roles).
 * - M1.8: the coarse command table `COMMAND_ROLE_MASK`, `maxClaimable` and the pure `reduceRoles`.
 * - M1.9: ASSIGN_ROLE / CLAIM_VACANT_ROLE in the table; the sim applies every role/seat command
 *   through `reduceRoles`. Unit/structure duties live in src/config/roles.ts.
 */

import { RELAY_SEAT_ID, type CommandType } from './types';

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

/** True for an integer mask within ALL_ROLES (0 allowed: a spectating seat). */
export function isRoleMask(v: unknown): v is RoleMask {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= ALL_ROLES;
}

/** True when the masks are pairwise disjoint and together cover ALL_ROLES. */
export function isRolePartition(masks: readonly RoleMask[]): boolean {
  let seen = 0;
  for (const m of masks) {
    if (!isRoleMask(m) || (seen & m) !== 0) return false;
    seen |= m;
  }
  return seen === ALL_ROLES;
}

function popcount4(m: number): number {
  return (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);
}

/**
 * Effective roles of one nation's seats, given in join order (1..MAX_SEATS_PER_NATION entries),
 * from their claims (design (a)):
 * - nobody claimed anything: DEFAULT_ROLE_SPLITS;
 * - otherwise claims stand (made disjoint in join order: an earlier seat keeps a contested bit) and
 *   each unclaimed bit, in ROLE_ORDER, goes to the seat with the fewest roles (ties: earliest seat).
 * Every role ends up with exactly one holder. Pure and deterministic.
 */
export function effectiveRoles(claims: readonly RoleMask[]): RoleMask[] {
  const n = claims.length;
  if (n === 0) return [];
  if (n > MAX_SEATS_PER_NATION) throw new Error(`effectiveRoles: at most ${MAX_SEATS_PER_NATION} seats`);
  let taken = 0;
  const out = claims.map((c) => {
    const own = (isRoleMask(c) ? c : 0) & ~taken;
    taken |= own;
    return own;
  });
  if (taken === 0) return [...DEFAULT_ROLE_SPLITS[n - 1]];
  for (const bit of ROLE_ORDER) {
    if ((taken & bit) !== 0) continue;
    let best = 0;
    for (let i = 1; i < n; i++) if (popcount4(out[i]) < popcount4(out[best])) best = i;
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
};

/**
 * True when a seat holding `roles` passes the coarse gate for `type` (unknown types: false).
 * A mask of ALL_ROLES means "any seat" (design (b): any active seat may CLAIM_VACANT_ROLE), so it
 * also admits a seat holding no role (a spectator of its nation).
 */
export function commandAllowed(type: string, roles: RoleMask): boolean {
  if (!Object.prototype.hasOwnProperty.call(COMMAND_ROLE_MASK, type)) return false;
  const mask = COMMAND_ROLE_MASK[type as CommandType];
  return mask === ALL_ROLES || (mask & roles) !== 0;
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
export function isSingleRole(v: unknown): v is RoleMask {
  return isRoleMask(v) && v !== 0 && (v & (v - 1)) === 0;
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
  | { type: 'SEAT_LEFT'; playerId: string; seat: string };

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
 */
export function reduceRoles<S extends RoleSeat>(seats: S[], cmd: RoleCommand, nationDefeated: boolean, tick: number): RoleReduction<S> {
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
    const heirs = seats.filter((s, i) => i !== ti && s.active && s.nation === left.nation).sort(byOrderThenId);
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

  if (cmd.playerId === RELAY_SEAT_ID || nationDefeated) return none;
  const ii = find(cmd.playerId);
  if (ii < 0 || !seats[ii].active) return none;
  const issuer = seats[ii];
  if (!isSingleRole(cmd.role)) return none;
  const role = cmd.role;
  const hi = seats.findIndex((s) => s.nation === issuer.nation && (s.roles & role) !== 0);

  if (cmd.type === 'ASSIGN_ROLE') {
    if (issuer.kind === 'ai' || (issuer.roles & ROLE_PRESIDENT) === 0) return none;
    const ti = find(cmd.seat);
    if (ti < 0 || !seats[ti].active || seats[ti].nation !== issuer.nation || (seats[ti].roles & role) !== 0) return none;
    const patch = new Map<number, Partial<RoleSeat>>([[ti, { roles: seats[ti].roles | role }]]);
    if (hi >= 0) patch.set(hi, { roles: seats[hi].roles & ~role });
    return replace(patch);
  }

  if (cmd.type === 'CLAIM_VACANT_ROLE') {
    if (hi === ii) return none;
    if (hi >= 0 && seats[hi].active && seats[hi].lastCommandTick > tick - VACANT_ROLE_IDLE) return none;
    const patch = new Map<number, Partial<RoleSeat>>([[ii, { roles: issuer.roles | role }]]);
    if (hi >= 0) patch.set(hi, { roles: seats[hi].roles & ~role });
    return replace(patch);
  }
  return none;
}
