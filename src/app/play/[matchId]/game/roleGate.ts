/**
 * Client-side role gating (backlog M3.2, design (c) and (i) "Gating"). Pure TypeScript.
 *
 * The sim is the authority: it drops every command a seat's roles do not allow (applyCommand's coarse
 * gate, then the per-entity duty rules). These helpers mirror those rules on the client so the HUD can
 * dim what the local seat may not use ("Held by <name> (<title>)"), box selection can keep only units
 * the seat may command, and GameController.issue() can refuse a doomed command with a hint instead of
 * sending it.
 *
 * Roles are always read live from `sim.state.seats` (the seat's current roles after ASSIGN_ROLE /
 * SEAT_LEFT), never cached and never copied into React state: the HUD snapshot only carries derived
 * booleans and display strings.
 *
 * Skirmish and legacy rooms have one implicit all-role seat per nation, so every check passes and
 * play is unchanged.
 */

import type { Entity, LocalCommand, SeatState, Simulation } from '@/engine';
import type { ResolvedStructure, ResolvedUnit } from '@/config/countries';
import {
  NATION_ROLES,
  ROLE_MINING,
  ROLE_PREMIER,
  ROLE_PRESIDENT,
  commandAllowed,
  roleSetOf,
  type RoleMask,
  type RoleSet,
} from '@/shared/roles';
import { CHAIR_DEFENCE } from '@/config/theatre/chairs';
import { isMiningStructure, structureDuty, unitDuty } from '@/config/roles';
import type { EntityId, PlayerId } from '@/shared/types';

/** The local seat, or undefined (unknown seat id: e.g. a spectator). */
export function localSeat(sim: Simulation, seatId: PlayerId): SeatState | undefined {
  return sim.findSeat(seatId);
}

/** The roles the local seat holds right now (0 when unknown, inactive, or its nation is defeated). */
export function seatRoles(sim: Simulation, seatId: PlayerId): RoleMask {
  const seat = sim.findSeat(seatId);
  if (!seat || !seat.active) return 0;
  const nation = sim.state.players[seat.nationIndex];
  return nation && !nation.defeated ? seat.roles : 0;
}

/** Titles of the roles in `mask`, in the set's order ("President", "Premier", ...). */
export function roleTitles(mask: RoleMask, set: RoleSet = NATION_ROLES): string[] {
  return set.order.filter((bit) => (mask & bit) !== 0).map((bit) => set.titles[bit]);
}

/** The seats of the local seat's nation (id order, as in sim.state.seats). */
export function nationSeats(sim: Simulation, seatId: PlayerId): SeatState[] {
  const seat = sim.findSeat(seatId);
  if (!seat) return [];
  return sim.state.seats.filter((s) => s.nationIndex === seat.nationIndex);
}

/**
 * Who holds the roles in `mask` (any of which would allow the action), as "Held by Ana (Premier)",
 * "Held by Ana (Premier) or Ben (Mining Command)". An inactive holder (left the match) reads "vacant".
 * Returns null when the local seat itself holds one of them (nothing to explain).
 */
export function heldBy(sim: Simulation, seatId: PlayerId, mask: RoleMask): string | null {
  if ((seatRoles(sim, seatId) & mask) !== 0) return null;
  const seats = nationSeats(sim, seatId);
  const set = roleSetOf(sim.config);
  // One entry per holder, titles in the set's order: "Ben (Premier, Chief of Defence)".
  const byHolder = new Map<string, { who: string; titles: string[] }>();
  for (const bit of set.order) {
    if ((mask & bit) === 0) continue;
    const holder = seats.find((s) => (s.roles & bit) !== 0);
    if (!holder || holder.id === seatId) continue;
    const entry = byHolder.get(holder.id) ?? { who: holder.active ? holder.name : 'vacant', titles: [] };
    entry.titles.push(set.titles[bit]);
    byHolder.set(holder.id, entry);
  }
  const parts = [...byHolder.values()].map(({ who, titles }) => `${who} (${titles.join(', ')})`);
  if (parts.length) return `Held by ${parts.join(' or ')}`;
  return `Needs ${roleTitles(mask, set).join(' or ')}`;
}

// ---------------------------------------------------------------------------------------------
// Entity-level rules (mirror Simulation: ownUnits / cmdBuildUnit / cmdBuildStructure / mayRepair /
// cmdSell / cmdCancelQueueItem).
// ---------------------------------------------------------------------------------------------

/** Roles that may command this unit (its duty), or 0 for a non-unit / unknown type. */
export function unitDutyOf(sim: Simulation, e: Entity): RoleMask {
  if (e.kind !== 'unit') return 0;
  const def = sim.getUnitDef(e);
  return def ? unitDuty(def) : 0;
}

/** True when a seat holding `roles` may command this unit of `nationId` (MOVE, ATTACK, LOAD, UNLOAD). */
export function mayCommandUnit(sim: Simulation, roles: RoleMask, nationId: PlayerId, e: Entity): boolean {
  return e.kind === 'unit' && !e.flight && e.ownerId === nationId && e.hp > 0 && (unitDutyOf(sim, e) & roles) !== 0;
}

/** True when a seat holding `roles` may queue this unit (its duty). */
export function mayQueueUnit(roles: RoleMask, def: ResolvedUnit): boolean {
  return (unitDuty(def) & roles) !== 0;
}

/** True when a seat holding `roles` may place this structure (its duty). */
export function mayPlaceStructure(roles: RoleMask, def: ResolvedStructure): boolean {
  return (structureDuty(def) & roles) !== 0;
}

/** Roles that may repair this structure: PREM always; MINING on mining-duty and captured tech buildings. */
export function repairDuty(sim: Simulation, e: Entity): RoleMask {
  if (e.kind !== 'structure') return 0;
  if (sim.config.theatre) return CHAIR_DEFENCE;
  if (sim.isTechStructure(e)) return ROLE_PREMIER | ROLE_MINING;
  const def = sim.getStructureDef(e);
  return def && isMiningStructure(def) ? ROLE_PREMIER | ROLE_MINING : ROLE_PREMIER;
}

/** True when a seat holding `roles` may toggle repairs on this structure. */
export function mayRepair(sim: Simulation, roles: RoleMask, e: Entity): boolean {
  return (repairDuty(sim, e) & roles) !== 0;
}

/** The duties of a match: who may repair, sell, fire support powers and set rally points. */
export function dutiesOf(sim: Simulation): { repair: RoleMask; sell: RoleMask; power: RoleMask; rally: RoleMask } {
  const { commands } = roleSetOf(sim.config);
  return { repair: commands.REPAIR, sell: commands.SELL, power: commands.USE_POWER, rally: commands.SET_RALLY };
}

/** Roles that may cancel anyone's queued item (others: only their own). In a theatre: the chair whose unit it is. */
export function queueCancelDuty(sim: Simulation, producer: Entity, index: number): RoleMask {
  if (!sim.config.theatre) return ROLE_PREMIER | ROLE_PRESIDENT;
  const def = sim.findPlayer(producer.ownerId)?.techTree.units[producer.productionQueue[index]];
  return def ? unitDuty(def) : 0;
}

/** Index of the local seat in sim.state.seats (ProductionItem seat index), or -1. */
export function seatIndexOf(sim: Simulation, seatId: PlayerId): number {
  return sim.state.seats.findIndex((s) => s.id === seatId);
}

/** True when a seat may cancel item `index` of this producer: it queued it, or it holds queueCancelDuty. */
export function mayCancelQueueItem(sim: Simulation, seatId: PlayerId, producer: Entity, index: number): boolean {
  if ((seatRoles(sim, seatId) & queueCancelDuty(sim, producer, index)) !== 0) return true;
  const si = seatIndexOf(sim, seatId);
  return si >= 0 && producer.productionSeats[index] === si;
}

// ---------------------------------------------------------------------------------------------
// issue() pre-check
// ---------------------------------------------------------------------------------------------

function unitsOf(sim: Simulation, ids: readonly EntityId[]): Entity[] {
  const out: Entity[] = [];
  for (const id of ids) {
    const e = sim.getEntity(id);
    if (e) out.push(e);
  }
  return out;
}

/** The roles that would let a seat send this command (fine rule where one applies, else the coarse mask). */
export function requiredRoles(sim: Simulation, nationId: PlayerId, cmd: LocalCommand): RoleMask {
  const me = sim.findPlayer(nationId);
  const { commands } = roleSetOf(sim.config);
  switch (cmd.type) {
    case 'BUILD_UNIT': {
      const def = me && Object.prototype.hasOwnProperty.call(me.techTree.units, cmd.unitTypeId) ? me.techTree.units[cmd.unitTypeId] : undefined;
      return def ? unitDuty(def) : commands.BUILD_UNIT;
    }
    case 'BUILD_STRUCTURE': {
      const def =
        me && Object.prototype.hasOwnProperty.call(me.techTree.structures, cmd.structureTypeId) ? me.techTree.structures[cmd.structureTypeId] : undefined;
      return def ? structureDuty(def) : commands.BUILD_STRUCTURE;
    }
    case 'REPAIR': {
      let need = 0;
      for (const e of unitsOf(sim, cmd.structureIds)) need |= repairDuty(sim, e);
      return need || commands.REPAIR;
    }
    case 'MOVE':
    case 'ATTACK':
    case 'LOAD':
    case 'STOP': {
      let need = 0;
      for (const e of unitsOf(sim, cmd.unitIds)) need |= unitDutyOf(sim, e);
      return need || commands[cmd.type];
    }
    case 'UNLOAD': {
      let need = 0;
      for (const e of unitsOf(sim, cmd.transportIds)) need |= unitDutyOf(sim, e);
      return need || commands.UNLOAD;
    }
    case 'DRIVE':
    case 'FIRE_AT':
    case 'RELEASE_UNIT':
    case 'USE_ABILITY': {
      const e = sim.getEntity(cmd.unitId);
      return e ? unitDutyOf(sim, e) : commands[cmd.type];
    }
    default:
      return commands[cmd.type];
  }
}

/**
 * Why the local seat may not send `cmd` ("Held by ..."), or null when the sim would accept it on role
 * grounds. Mirrors the sim's coarse gate and its fine duty rules; unit commands pass when the seat may
 * command at least one of the listed units (the sim drops the others), and so does REPAIR for at least
 * one of its structures. Other validity (funds, placement, ownership) is left to the sim as before.
 */
export function gateCommand(sim: Simulation, seatId: PlayerId, nationId: PlayerId, cmd: LocalCommand): string | null {
  const roles = seatRoles(sim, seatId);
  if (!commandAllowed(cmd.type, roles, roleSetOf(sim.config))) return heldBy(sim, seatId, requiredRoles(sim, nationId, cmd)) ?? 'Not permitted';
  switch (cmd.type) {
    case 'MOVE':
    case 'ATTACK':
    case 'LOAD':
    case 'STOP':
    case 'UNLOAD': {
      const ids = cmd.type === 'UNLOAD' ? cmd.transportIds : cmd.unitIds;
      const units = unitsOf(sim, ids);
      if (cmd.type === 'LOAD') {
        const tr = sim.getEntity(cmd.transportId);
        if (tr && !mayCommandUnit(sim, roles, nationId, tr)) return heldBy(sim, seatId, unitDutyOf(sim, tr)) ?? 'Not permitted';
      }
      if (units.length && !units.some((u) => mayCommandUnit(sim, roles, nationId, u))) {
        return heldBy(sim, seatId, requiredRoles(sim, nationId, cmd)) ?? 'Not permitted';
      }
      return null;
    }
    case 'REPAIR': {
      const list = unitsOf(sim, cmd.structureIds);
      if (list.length && !list.some((e) => mayRepair(sim, roles, e))) return heldBy(sim, seatId, requiredRoles(sim, nationId, cmd)) ?? 'Not permitted';
      return null;
    }
    case 'CANCEL_QUEUE_ITEM': {
      const p = sim.getEntity(cmd.producerId);
      // With a unit type the sim resolves the item when the command runs: any item of that type
      // this seat may cancel is enough (mirrors cmdCancelQueueItem).
      const ok =
        p &&
        (typeof cmd.unitTypeId === 'string'
          ? p.productionQueue.some((id, i) => id === cmd.unitTypeId && mayCancelQueueItem(sim, seatId, p, i))
          : mayCancelQueueItem(sim, seatId, p, cmd.index));
      if (p && !ok) return heldBy(sim, seatId, queueCancelDuty(sim, p, typeof cmd.unitTypeId === 'string' ? p.productionQueue.indexOf(cmd.unitTypeId) : cmd.index)) ?? 'Not permitted';
      return null;
    }
    default: {
      const need = requiredRoles(sim, nationId, cmd);
      // For everybody of the nation, also for who holds nothing now.
      if (need === roleSetOf(sim.config).all) return null;
      return (need & roles) !== 0 ? null : (heldBy(sim, seatId, need) ?? 'Not permitted');
    }
  }
}
