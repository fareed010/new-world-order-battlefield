/**
 * Allied rendering helpers (backlog M3.3, design (i) "Allies"). Pure functions of the live sim, read
 * by the renderer, minimap, FogMemory and controller on every frame. Nothing here is cached across
 * ticks and nothing feeds back into the simulation.
 *
 * Relations are always seen from the local nation:
 * - 'self'    the local nation
 * - 'ally'    allied and sharing vision (neither side serving a leave notice)
 * - 'leaving' still allied, but one side is serving its leave notice (vision already dropped)
 * - 'enemy'   everyone else, the neutral owner included
 *
 * In the legacy free-for-all every other nation is 'enemy', so rendering is exactly as before.
 */

import { LEAVE_NOTICE, NEUTRAL_OWNER_ID, type Simulation } from '@/engine';
import { TICK_RATE_HZ, type PlayerId } from '@/shared/types';

export type Relation = 'self' | 'ally' | 'leaving' | 'enemy';

/** Own / ally / enemy palette for the relation colour toggle (C). Neutral keeps its grey. */
export const RELATION_COLORS: Readonly<Record<Relation, string>> = {
  self: '#22c55e',
  ally: '#38bdf8',
  leaving: '#f59e0b',
  enemy: '#ef4444',
};
/** Ring under allied entities and the legend pip. */
export const ALLY_RING_COLOR = '#7dd3fc';
/** Countdown ring around a leaving ally's entities. */
export const LEAVING_RING_COLOR = '#ef4444';

export function relationOf(sim: Simulation, localNationId: PlayerId, ownerId: PlayerId): Relation {
  if (ownerId === localNationId) return 'self';
  if (ownerId === NEUTRAL_OWNER_ID || !sim.isAllied(localNationId, ownerId)) return 'enemy';
  return sim.sharesVision(localNationId, ownerId) ? 'ally' : 'leaving';
}

/**
 * The pip drawn at the top-left of a structure (polish loop 58): allies and leaving allies as before,
 * and enemy nations too (an enemy outpost beside your base read as your own); none for own or neutral
 * structures.
 */
export function structurePip(sim: Simulation, localNationId: PlayerId, ownerId: PlayerId): 'ally' | 'leaving' | 'enemy' | null {
  const rel = relationOf(sim, localNationId, ownerId);
  if (rel === 'self' || (rel === 'enemy' && ownerId === NEUTRAL_OWNER_ID)) return null;
  return rel;
}

/**
 * Ticks left on the leave notice that splits the local nation from `ownerId` (the leaver's
 * leaveAtTick, whichever side is leaving), or null when neither is leaving / they are not allied.
 */
export function leavingTicksLeft(sim: Simulation, localNationId: PlayerId, ownerId: PlayerId): number | null {
  if (relationOf(sim, localNationId, ownerId) !== 'leaving') return null;
  const other = sim.findPlayer(ownerId);
  const me = sim.findPlayer(localNationId);
  const at = other && other.leaveAtTick >= 0 ? other.leaveAtTick : me && me.leaveAtTick >= 0 ? me.leaveAtTick : -1;
  return at < 0 ? null : Math.max(0, at - sim.tick);
}

/** Leave-notice countdown in whole seconds (HUD), or null. */
export function leavingSecondsLeft(sim: Simulation, localNationId: PlayerId, ownerId: PlayerId): number | null {
  const t = leavingTicksLeft(sim, localNationId, ownerId);
  return t === null ? null : Math.ceil(t / TICK_RATE_HZ);
}

/** Fraction (1 -> 0) of the leave notice still to run, for the countdown ring. */
export function leavingFraction(ticksLeft: number): number {
  return Math.max(0, Math.min(1, ticksLeft / LEAVE_NOTICE));
}

/**
 * Entities the local nation sees as its own for visibility: own and vision-sharing allies. They are
 * drawn live (never from FogMemory) on the map and the minimap.
 */
export function seesAsOwn(sim: Simulation, localNationId: PlayerId, ownerId: PlayerId): boolean {
  return ownerId === localNationId || (ownerId !== NEUTRAL_OWNER_ID && sim.sharesVision(localNationId, ownerId));
}

/**
 * Territory border matrix for this frame, indexed by territory code (players index + 1; 0 = nobody):
 * `friendly[a * stride + b]` is 1 when no border line is drawn between codes a and b. Borders are
 * drawn only between hostile nations: two vision-sharing allies show no line between their lands.
 * Edges against unowned ground (code 0) are always drawn (the outer edge of a territory).
 */
export function territoryFriendship(sim: Simulation): { friendly: Uint8Array; stride: number } {
  const players = sim.state.players;
  const stride = players.length + 1;
  const friendly = new Uint8Array(stride * stride);
  for (let a = 1; a < stride; a++) {
    for (let b = 1; b < stride; b++) {
      if (a === b || sim.sharesVision(players[a - 1].id, players[b - 1].id)) friendly[a * stride + b] = 1;
    }
  }
  return { friendly, stride };
}

/** Is a border line drawn on the edge between a tile of code `k` and a neighbour of code `other`? */
export function drawsBorder(f: { friendly: Uint8Array; stride: number }, k: number, other: number): boolean {
  return other === 0 || f.friendly[k * f.stride + other] === 0;
}

/** What a right-click on `targetOwner`'s entity orders: attack hostiles, move onto everyone else. */
export function rightClickOrder(sim: Simulation, localNationId: PlayerId, targetOwner: PlayerId): 'ATTACK' | 'MOVE' {
  return targetOwner !== localNationId && sim.isHostile(localNationId, targetOwner) ? 'ATTACK' : 'MOVE';
}
