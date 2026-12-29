/**
 * The units around the ridden one, and what they were told: follow, attack my target, hold here. Everything
 * goes out as the ordinary MOVE, ATTACK and STOP commands; following is an attack-move renewed as the leader
 * gets ahead. Pure TypeScript, no DOM and no three.
 */

import { MCV_UNIT_ID, SUBTILES_PER_TILE, type Entity, type LocalCommand, type Simulation } from '@/engine';
import { mayHit } from '@/config/reach';
import { MAX_UNITS_PER_COMMAND } from '@/engine/constants';
import type { EntityId } from '@/shared/types';

export type SquadOrder = 'follow' | 'attack' | 'hold';
export const SQUAD_ORDERS: readonly { order: SquadOrder; label: string; short: string }[] = [
  { order: 'follow', label: 'Follow me', short: 'Follow' },
  { order: 'attack', label: 'Attack my target', short: 'Attack' },
  { order: 'hold', label: 'Hold here', short: 'Hold' },
];

/** Tiles from the leader within which units belong to the squad; those already under orders stay in it for longer. */
export const SQUAD_REACH = 9;
const SQUAD_KEEP = 30;
/** Whoever comes from farther away than SQUAD_KEEP is told where the leader is only when he has moved this far: a long road is not found anew at every step. */
const FAR_RENEW_TILES = 8;
/** At most this many units follow one leader. */
export const CALL_ALL = 40;
/** How far behind and beside the leader the two halves of the squad walk, clear of the camera's place at its back, how far that place moves before it is told again, and how often at most. */
const BEHIND = 0.9;
const BESIDE = 1.9;
/** Most units of a wing sent to one place, and how much farther behind and to the side the next ones go. */
const RANK = { units: 7, behind: 1.8, beside: 0.9 } as const;
const RENEW_TILES = 1.4;
const RENEW_TICKS = 14;
/** Farther behind than this a unit catches up without stopping to fight. */
const STRAGGLER = 6;
/** Units this near stop where they are on "hold here"; the others come over first. */
const HOLD_NEAR = 4;
/** A target this far from the leader has got away: the squad lets it go. */
const CHASE = 16;
/** Whoever shot at the leader this lately (ticks) is answered by the squad that follows him. */
const ANSWER_TICKS = 60;
/** An order has reached every unit by then. */
const SETTLE_TICKS = 20;

export interface SquadHost {
  readonly sim: Simulation;
  /** Every own unit this seat may command, in id order. */
  driveable(): Entity[];
  /** Queue an order. `spoken` = given by the player just now, not a renewal. */
  order(cmd: LocalCommand, spoken: boolean): boolean;
  sees(e: Readonly<Entity>): boolean;
}

/** The ridden unit as it is shown: place in tiles, look and hull as world yaw. */
export interface Leader {
  readonly unitId: EntityId;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

const far = (e: Entity, x: number, z: number) => Math.hypot(e.x / SUBTILES_PER_TILE - x, e.y / SUBTILES_PER_TILE - z);

export class Squad {
  order: SquadOrder | null = null;
  readonly ids = new Set<EntityId>();
  /** Called from afar and still on the road: part of the squad at any distance. */
  private readonly coming = new Set<EntityId>();
  private farX = -99;
  private farZ = -99;
  private followAfter = false;
  /** The one the squad answers for its leader while it follows. */
  private answering: EntityId | null = null;
  private targetId: EntityId | null = null;
  private saidTick = 0;
  private goalX = 0;
  private goalZ = 0;

  constructor(private readonly host: SquadHost) {}

  /** Who would hear an order now: armed units near the leader, and those already under orders. */
  members(lead: Leader): Entity[] {
    return this.able(lead).filter((e) => this.coming.has(e.id) || far(e, lead.x, lead.z) <= (this.ids.has(e.id) ? SQUAD_KEEP : SQUAD_REACH));
  }

  /** Idle armed units of the leader's own kind (land, air or sea) that are too far away to hear an order but would come. */
  away(lead: Leader): Entity[] {
    const self = this.host.sim.getEntity(lead.unitId);
    if (!self) return [];
    return this.able(lead).filter((e) => e.order === 'idle' && e.layer === self.layer && e.naval === self.naval && !this.coming.has(e.id) && far(e, lead.x, lead.z) > (this.ids.has(e.id) ? SQUAD_KEEP : SQUAD_REACH));
  }

  /** Every other armed unit that could take an order, wherever it is. */
  private able(lead: Leader): Entity[] {
    const { sim } = this.host;
    return this.host.driveable().filter((e) => e.id !== lead.unitId && e.hp > 0 && e.transportId === null && !e.drive && e.typeId !== MCV_UNIT_ID && e.cargoCapacity <= 0 && !!sim.getUnitDef(e)?.weapon);
  }

  /** Give an order; returns how many units took it (0 = nobody near, or nothing may be sent now). */
  give(order: SquadOrder, lead: Leader, target: Entity | null, aim: { x: number; z: number }): number {
    const { sim } = this.host;
    let units = this.members(lead);
    if (order === 'attack' && target) units = units.filter((e) => mayHit(sim.getUnitDef(e)!.weapon!, target));
    if (!units.length) return 0;
    let sent: boolean;
    if (order === 'follow') sent = this.march(units, lead, true);
    else if (order === 'hold') {
      const here = units.filter((e) => far(e, lead.x, lead.z) <= HOLD_NEAR);
      const away = units.filter((e) => !here.includes(e));
      sent = here.length > 0 && this.say({ type: 'STOP', unitIds: idsOf(here) }, true);
      if (away.length) sent = this.move(away, lead.x, lead.z, true, !sent) || sent;
    } else if (target) sent = this.say({ type: 'ATTACK', unitIds: idsOf(units), targetId: target.id }, true);
    else sent = this.move(units, aim.x, aim.z, true, true);
    if (!sent) return 0;
    this.followAfter = order === 'attack' && (this.order === 'follow' || (this.order === 'attack' && this.followAfter));
    this.order = order;
    this.answering = null;
    this.targetId = order === 'attack' ? (target?.id ?? null) : null;
    this.saidTick = sim.tick;
    this.ids.clear();
    for (const e of units) this.ids.add(e.id);
    return units.length;
  }

  /** Call idle armed units from farther away to follow, the nearest first; whoever already follows stays. Returns how many follow. */
  call(lead: Leader, reach: number, most: number): number {
    const { sim } = this.host;
    const near = this.members(lead);
    const here = near.filter((e) => this.ids.has(e.id) || e.order === 'idle');
    const more = this.away(lead)
      .filter((e) => far(e, lead.x, lead.z) <= reach)
      .sort((a, b) => far(a, lead.x, lead.z) - far(b, lead.x, lead.z) || a.id - b.id);
    const called = more.slice(0, Math.max(0, most - here.length));
    const units = [...here, ...called];
    this.farX = -99;
    if (!units.length || !this.march(units, lead, true)) return 0;
    for (const e of called) if (far(e, lead.x, lead.z) > SQUAD_KEEP) this.coming.add(e.id);
    this.order = 'follow';
    this.targetId = null;
    this.saidTick = sim.tick;
    this.ids.clear();
    for (const e of units) this.ids.add(e.id);
    return units.length;
  }

  /** These come too, wherever they are and whatever they do: the rest of an army whose larger part follows already. */
  enlist(units: readonly Entity[], lead: Leader): void {
    const able = new Set(this.able(lead));
    const more = units.filter((e) => able.has(e) && !this.ids.has(e.id));
    if (this.order !== 'follow' || !more.length) return;
    this.farX = -99;
    if (!this.march(more, lead, true)) return;
    for (const e of more) {
      this.ids.add(e.id);
      if (far(e, lead.x, lead.z) > SQUAD_KEEP) this.coming.add(e.id);
    }
  }

  /** After every tick: keep up with the leader, and fall in again once the attack is over. */
  afterStep(lead: Leader): void {
    const { sim } = this.host;
    for (const id of this.coming) {
      const e = sim.getEntity(id);
      if (!e || e.hp <= 0 || far(e, lead.x, lead.z) <= SQUAD_KEEP) this.coming.delete(id);
    }
    if (!this.order || this.order === 'hold') return;
    const since = sim.tick - this.saidTick;
    if (this.order === 'attack') {
      if (since < SETTLE_TICKS || !this.attackOver(lead)) return;
      this.order = null;
      if (this.followAfter) this.give('follow', lead, null, lead);
      return;
    }
    if (this.answer(lead)) return;
    if (since < RENEW_TICKS) return;
    const [x, z] = behind(lead);
    if (Math.hypot(x - this.goalX, z - this.goalZ) < RENEW_TILES) return;
    const units = this.members(lead).filter((e) => this.ids.has(e.id));
    if (!units.length) return this.dismiss();
    this.saidTick = sim.tick;
    // Whoever is shooting at something close by finishes that first.
    this.march(units.filter((e) => e.order !== 'attack' || far(e, lead.x, lead.z) > STRAGGLER), lead, false);
  }

  /** Whoever hits the leader is shot at by all of the squad that can hurt it, until it is gone; true while they do. */
  private answer(lead: Leader): boolean {
    const { sim } = this.host;
    const self = sim.getEntity(lead.unitId);
    if (!self) return false;
    const shooting = (e: Entity | undefined): e is Entity => !!e && e.hp > 0 && far(e, lead.x, lead.z) <= CHASE && this.host.sees(e) && sim.tick - e.lastFireTick <= ANSWER_TICKS;
    const now = this.answering === null ? undefined : sim.getEntity(this.answering);
    if (shooting(now)) return true;
    const was = this.answering !== null;
    this.answering = null;
    if (self.lastHitTick >= 0 && sim.tick - self.lastHitTick <= ANSWER_TICKS) {
      const able = this.members(lead).filter((e) => this.ids.has(e.id));
      const foe = sim.state.entities
        .filter((e) => e.lastFireTargetId === self.id && sim.isHostile(self.ownerId, e.ownerId) && shooting(e))
        .sort((a, b) => far(a, lead.x, lead.z) - far(b, lead.x, lead.z) || a.id - b.id)
        .find((e) => able.some((u) => sim.canEngage(u, e)));
      const units = foe ? able.filter((u) => sim.canEngage(u, foe)) : [];
      if (foe && this.say({ type: 'ATTACK', unitIds: idsOf(units), targetId: foe.id }, false)) {
        this.answering = foe.id;
        this.saidTick = sim.tick;
        return true;
      }
    }
    // Back to the leader, wherever he is by now.
    if (was) this.goalX = this.goalZ = -99;
    return false;
  }

  /** The player went to another unit: the one just left falls in, and the squad goes on with its new leader. */
  handOver(from: EntityId, to: EntityId): void {
    if (this.order) this.ids.add(from);
    this.ids.delete(to);
    if (this.order === 'follow') this.goalX = this.goalZ = -99;
  }

  dismiss(): void {
    this.order = null;
    this.followAfter = false;
    this.targetId = this.answering = null;
    this.ids.clear();
    this.coming.clear();
  }

  private attackOver(lead: Leader): boolean {
    const { sim } = this.host;
    if (this.targetId !== null) {
      const t = sim.getEntity(this.targetId);
      return !t || t.hp <= 0 || far(t, lead.x, lead.z) > CHASE;
    }
    for (const id of this.ids) {
      const e = sim.getEntity(id);
      if (e && e.hp > 0 && e.order !== 'idle') return false;
    }
    return true;
  }

  private march(units: Entity[], lead: Leader, spoken: boolean): boolean {
    const [x, z] = behind(lead);
    [this.goalX, this.goalZ] = [x, z];
    const near = units.filter((e) => far(e, lead.x, lead.z) <= STRAGGLER);
    const renewFar = spoken || Math.hypot(x - this.farX, z - this.farZ) >= FAR_RENEW_TILES;
    if (renewFar) [this.farX, this.farZ] = [x, z];
    const late = units.filter((e) => !near.includes(e) && (renewFar || !this.coming.has(e.id)));
    let sent = false;
    for (const [group, attackMove] of [[near, true], [late, false]] as const) {
      const wings = this.wings(group, lead);
      for (const side of [0, 1] as const) {
        if (!wings[side].length) continue;
        const [c, s] = [Math.cos(lead.yaw), Math.sin(lead.yaw)];
        for (const { units: rank, back, out } of ranks(wings[side], lead)) {
          const across = side === 0 ? -out : out;
          sent = this.move(rank, x - c * back - s * across, z - s * back + c * across, attackMove, spoken && !sent) || sent;
        }
      }
    }
    return sent;
  }

  /** Left and right halves: whoever is farther to one side takes it, so nobody crosses in front of the driver. */
  private wings(units: Entity[], lead: Leader): readonly [Entity[], Entity[]] {
    const across = (e: Entity) => (e.y / SUBTILES_PER_TILE - lead.z) * Math.cos(lead.yaw) - (e.x / SUBTILES_PER_TILE - lead.x) * Math.sin(lead.yaw);
    const sorted = [...units].sort((a, b) => across(a) - across(b) || a.id - b.id);
    const half = sorted.length === 1 ? (across(sorted[0]) < 0 ? 1 : 0) : Math.floor(sorted.length / 2);
    return [sorted.slice(0, half), sorted.slice(half)];
  }

  private move(units: Entity[], x: number, z: number, attackMove: boolean, spoken: boolean): boolean {
    const { width, height } = this.host.sim.state;
    const target = { x: Math.max(0, Math.min(width - 1, Math.floor(x))), y: Math.max(0, Math.min(height - 1, Math.floor(z))) };
    return this.say({ type: 'MOVE', unitIds: idsOf(units), target, attackMove }, spoken);
  }

  private say(cmd: LocalCommand, spoken: boolean): boolean {
    return this.host.order(cmd, spoken);
  }
}

/** A wing in groups with a place each, the foremost units in front: sent to one place, a large one would drive into itself. */
function ranks(wing: readonly Entity[], lead: Leader): { units: Entity[]; back: number; out: number }[] {
  const ahead = (e: Entity) => (e.x / SUBTILES_PER_TILE - lead.x) * Math.cos(lead.yaw) + (e.y / SUBTILES_PER_TILE - lead.z) * Math.sin(lead.yaw);
  const sorted = [...wing].sort((a, b) => ahead(b) - ahead(a) || a.id - b.id);
  const n = Math.ceil(sorted.length / RANK.units);
  return Array.from({ length: n }, (_, k) => ({
    units: sorted.slice(Math.floor((k * sorted.length) / n), Math.floor(((k + 1) * sorted.length) / n)),
    back: k * RANK.behind,
    out: BESIDE + k * RANK.beside,
  }));
}

function behind(lead: Leader): [number, number] {
  return [lead.x - Math.cos(lead.yaw) * BEHIND, lead.z - Math.sin(lead.yaw) * BEHIND];
}

function idsOf(units: readonly Entity[]): EntityId[] {
  return units.slice(0, MAX_UNITS_PER_COMMAND).map((e) => e.id);
}
