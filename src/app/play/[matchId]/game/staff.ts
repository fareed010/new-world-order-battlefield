/**
 * Command staff of the local nation (backlog M3.4, design (i) "TeammateList", "SpendLog"). Pure TS.
 *
 * - Role keys: the HUD names roles by stable string keys ('premier', ...) so no role bitmask ever
 *   reaches React state; the controller maps a key back to its bit when sending ASSIGN_ROLE /
 *   CLAIM_VACANT_ROLE.
 * - teammateRows / claimableRoles mirror reduceRoles (src/shared/roles.ts): Assign is offered only
 *   where the sim would apply it, Claim only for a role whose holder left or has been idle for
 *   VACANT_ROLE_IDLE ticks.
 * - spendEntries turns the commands a tick ran into SpendLog lines for the local nation's seats
 *   (only commands the sim dispatched: the seat's lastCommandTick is that tick).
 */

import type { SeatState, Simulation } from '@/engine';
import {
  ROLE_MILITARY,
  ROLE_MINING,
  ROLE_ORDER,
  ROLE_PREMIER,
  ROLE_PRESIDENT,
  ROLE_TITLES,
  VACANT_ROLE_IDLE,
  type RoleMask,
} from '@/shared/roles';
import type { GameCommand, PlayerId } from '@/shared/types';
import { secondsOf } from './diplomacy';
import { seatRoles } from './roleGate';

export type RoleKey = 'president' | 'premier' | 'mining' | 'military';

export const ROLE_KEY_BITS: Readonly<Record<RoleKey, RoleMask>> = {
  president: ROLE_PRESIDENT,
  premier: ROLE_PREMIER,
  mining: ROLE_MINING,
  military: ROLE_MILITARY,
};

const KEY_OF_BIT = new Map<RoleMask, RoleKey>(Object.entries(ROLE_KEY_BITS).map(([k, b]) => [b, k as RoleKey]));

export function isRoleKey(v: unknown): v is RoleKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(ROLE_KEY_BITS, v);
}

/** Roles in `mask` as keyed titles, in ROLE_ORDER. */
export function roleBadges(mask: RoleMask): { key: RoleKey; title: string }[] {
  return ROLE_ORDER.filter((b) => (mask & b) !== 0).map((b) => ({ key: KEY_OF_BIT.get(b)!, title: ROLE_TITLES[b] }));
}

export interface TeammateRow {
  id: PlayerId;
  name: string;
  /** Keyed role titles (never a mask). */
  badges: { key: RoleKey; title: string }[];
  active: boolean;
  isLocal: boolean;
  /** No command for VACANT_ROLE_IDLE ticks (its roles may be claimed). */
  idle: boolean;
  /** Roles the local President may hand to this seat (empty unless the local seat is President). */
  assignable: { key: RoleKey; title: string }[];
}

function nationSeatsOf(sim: Simulation, seat: SeatState): SeatState[] {
  return sim.state.seats.filter((s) => s.nationIndex === seat.nationIndex);
}

function isIdle(sim: Simulation, s: SeatState): boolean {
  return s.lastCommandTick <= sim.tick - VACANT_ROLE_IDLE;
}

/** The local nation's seats (sim seat order), with the Assign options the local President has. */
export function teammateRows(sim: Simulation, localSeatId: PlayerId): TeammateRow[] {
  const me = sim.findSeat(localSeatId);
  if (!me || sim.config.theatre) return []; // the cabinet strip shows the chairs
  const myRoles = seatRoles(sim, localSeatId);
  const president = (myRoles & ROLE_PRESIDENT) !== 0 && me.kind !== 'ai';
  return nationSeatsOf(sim, me).map((s) => ({
    id: s.id,
    name: s.name,
    badges: roleBadges(s.roles),
    active: s.active,
    isLocal: s.id === localSeatId,
    idle: s.active && isIdle(sim, s),
    assignable: president && s.active && s.id !== localSeatId ? roleBadges(15 & ~s.roles) : [],
  }));
}

export interface ClaimableRole {
  key: RoleKey;
  title: string;
  /** Who holds it now ("vacant" when its seat left). */
  holder: string;
  /** May be claimed now. */
  ready: boolean;
  /** When not ready: "Claimable in 2m 40s" (the holder's idle timer). */
  reason: string | null;
}

/**
 * Roles of the local nation the local seat does not hold, with whether CLAIM_VACANT_ROLE would
 * succeed (mirrors reduceRoles). Only roles held by an inactive or idle-ish seat are listed: an
 * active holder that is far from the idle threshold is simply not claimable.
 */
export function claimableRoles(sim: Simulation, localSeatId: PlayerId): ClaimableRole[] {
  const me = sim.findSeat(localSeatId);
  if (!me || !me.active || sim.config.theatre) return [];
  const nation = sim.state.players[me.nationIndex];
  if (!nation || nation.defeated) return [];
  const seats = nationSeatsOf(sim, me);
  if (seats.length < 2) return [];
  const out: ClaimableRole[] = [];
  for (const bit of ROLE_ORDER) {
    if ((me.roles & bit) !== 0) continue;
    const holder = seats.find((s) => (s.roles & bit) !== 0);
    const key = KEY_OF_BIT.get(bit)!;
    if (!holder || !holder.active) {
      out.push({ key, title: ROLE_TITLES[bit], holder: 'vacant', ready: true, reason: null });
      continue;
    }
    // The command runs at least one tick later; the reducer compares lastCommandTick > tick - IDLE.
    const waitTicks = holder.lastCommandTick + VACANT_ROLE_IDLE - (sim.tick + 1);
    if (waitTicks <= 0) out.push({ key, title: ROLE_TITLES[bit], holder: holder.name, ready: true, reason: null });
    else if (waitTicks <= VACANT_ROLE_IDLE / 2) {
      const s = secondsOf(waitTicks);
      out.push({ key, title: ROLE_TITLES[bit], holder: holder.name, ready: false, reason: `Claimable in ${s >= 60 ? `${Math.floor(s / 60)}m ` : ''}${s % 60}s if still idle` });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// SpendLog
// ---------------------------------------------------------------------------------------------

export interface SpendEntry {
  id: number;
  /** Match time in whole seconds. */
  atS: number;
  seatId: PlayerId;
  seatName: string;
  /** "queued 2× Rifle Squad", "placed Power Plant", ... */
  text: string;
  /** Credits committed (positive) or returned (negative); null when nothing changes hands. */
  amount: number | null;
}

/**
 * SpendLog lines for the commands a tick ran (call right after the step), for the seats of
 * `localNationId`. Commands the sim did not dispatch (gated out) are skipped.
 */
export function spendEntries(sim: Simulation, commands: readonly GameCommand[], localNationId: PlayerId, firstId: number): SpendEntry[] {
  const me = sim.findPlayer(localNationId);
  if (!me) return [];
  const tick = sim.tick;
  const atS = secondsOf(tick);
  const out: SpendEntry[] = [];
  const tree = me.techTree;
  for (const c of commands) {
    const seat = sim.findSeat(c.playerId);
    if (!seat || seat.nationIndex !== me.index || seat.lastCommandTick !== tick) continue;
    let text: string | null = null;
    let amount: number | null = null;
    switch (c.type) {
      case 'BUILD_UNIT': {
        const def = Object.prototype.hasOwnProperty.call(tree.units, c.unitTypeId) ? tree.units[c.unitTypeId] : undefined;
        if (!def) break;
        // Accepted: the producer now holds an item of this type queued by this seat.
        const producer = sim.getEntity(c.producerId);
        const si = sim.state.seats.indexOf(seat);
        if (!producer || producer.ownerId !== me.id || !producer.productionQueue.some((u, i) => u === c.unitTypeId && producer.productionSeats[i] === si)) break;
        const count = Number.isInteger(c.count) && (c.count as number) > 1 ? (c.count as number) : 1;
        text = `queued ${count > 1 ? `${count}× ` : ''}${def.name}`;
        amount = def.cost * count;
        break;
      }
      case 'BUILD_STRUCTURE': {
        const def = Object.prototype.hasOwnProperty.call(tree.structures, c.structureTypeId) ? tree.structures[c.structureTypeId] : undefined;
        if (!def || !c.position) break;
        // Accepted: a fresh foundation of this type now sits on the anchor tile.
        const st = sim.state;
        const { x, y } = c.position;
        if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= st.width || y >= st.height) break;
        const placed = sim.getEntity(st.structureGrid[y * st.width + x]);
        if (!placed || placed.ownerId !== me.id || placed.typeId !== c.structureTypeId) break;
        text = `placed ${def.name}`;
        amount = def.cost;
        break;
      }
      case 'CANCEL_QUEUE_ITEM': {
        const id = typeof c.unitTypeId === 'string' ? c.unitTypeId : null;
        const def = id && Object.prototype.hasOwnProperty.call(tree.units, id) ? tree.units[id] : undefined;
        text = `cancelled ${def ? def.name : 'a queued unit'}`;
        break;
      }
      case 'SELL': {
        if (me.lastSellTick !== tick) break; // refused (rate limit, last yard, not own)
        const e = sim.getEntity(c.structureId);
        const def = e ? sim.getStructureDef(e) : undefined;
        text = `sold ${def ? def.name : 'a structure'}`;
        break;
      }
      case 'REPAIR':
        if (c.enabled) text = `started repairs on ${c.structureIds.length === 1 ? 'a structure' : `${c.structureIds.length} structures`}`;
        break;
      case 'USE_POWER': {
        const sp = tree.supportPowers.find((p) => p.id === c.powerId);
        const name = sp ? sp.name : tree.superweapon?.id === c.powerId ? tree.superweapon.name : null;
        if (name) text = `fired ${name}`;
        break;
      }
      default:
        break;
    }
    if (text) out.push({ id: firstId + out.length, atS, seatId: seat.id, seatName: seat.name, text, amount });
  }
  return out;
}
