/**
 * A match's special goal (MatchConfig.objective): one nation can win it before every rival is defeated.
 * Integer ticks only. Defeating every rival still wins, and losing everything still loses.
 */
import { BASE_STRUCTURES } from '@/config/structures';
import type { MatchObjective, PlayerId } from '@/shared/types';
import { HOLD_CONTEST_TILES } from './constants';
import { hashInt } from './math';
import { SUBTILES_PER_TILE as S, type Entity, type PlayerState, type SimState } from './types';

export interface ObjectiveStatus {
  goal: MatchObjective;
  /** survive and hold: ticks served so far, of goal.ticks. */
  ticks: number;
  /** hold: how many of the buildings the nation and its allies hold now, with no hostile unit beside them. destroy: how many targets still stand. */
  count: number;
  met: boolean;
}

interface ObjectiveWorld {
  state: SimState;
  isAllied: (a: PlayerId, b: PlayerId) => boolean;
  isHostile: (a: PlayerId, b: PlayerId) => boolean;
}

export class Objective {
  private ticks = 0;
  private count = 0;
  /** destroy: a target has stood, so none left means they fell. */
  private seen = false;
  private met = false;

  constructor(
    private readonly world: ObjectiveWorld,
    private readonly goal: MatchObjective,
  ) {}

  /** One tick; true once the goal is met by a nation still in the match. */
  update(nation: Readonly<PlayerState>): boolean {
    const { goal, world } = this;
    if (this.met || nation.defeated) return this.met;
    if (goal.kind === 'survive') {
      this.ticks++;
      this.met = this.ticks >= goal.ticks;
      return this.met;
    }
    let count = 0;
    for (const e of world.state.entities) {
      if (e.kind !== 'structure' || e.hp <= 0) continue;
      if (goal.kind === 'hold' ? e.typeId === goal.structureId && world.isAllied(e.ownerId, nation.id) && !this.contested(e, nation.id) : this.rival(e.ownerId, nation.id)?.techTree.structures[e.typeId]?.role === goal.role) count++;
    }
    this.count = count;
    if (goal.kind === 'hold') {
      if (count >= goal.count) this.ticks++;
      this.met = this.ticks >= goal.ticks;
    } else {
      if (count > 0) this.seen = true;
      this.met = this.seen && count === 0;
    }
    return this.met;
  }

  private contested(site: Entity, nation: PlayerId): boolean {
    const reach = HOLD_CONTEST_TILES * S;
    return this.world.state.entities.some(
      (u) => u.kind === 'unit' && u.hp > 0 && u.layer !== 'air' && u.transportId === null && u.x >= site.x - reach && u.x < site.x + site.tileW * S + reach && u.y >= site.y - reach && u.y < site.y + site.tileH * S + reach && this.rival(u.ownerId, nation),
    );
  }

  /** The buildings a defeated nation leaves behind are no target. */
  private rival(owner: PlayerId, nation: PlayerId): PlayerState | undefined {
    return this.world.state.players.find((p) => p.id === owner && !p.defeated && this.world.isHostile(owner, nation));
  }

  get status(): ObjectiveStatus {
    return { goal: this.goal, ticks: this.ticks, count: this.count, met: this.met };
  }

  hash(h: number): number {
    return hashInt(hashInt(hashInt(hashInt(h, 0x4f42), this.ticks), this.count), (this.seen ? 1 : 0) + (this.met ? 2 : 0));
  }
}

const isTicks = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;

/** `goal` if the simulation can judge it for a nation of this match, else null. */
export function validObjective(goal: MatchObjective | undefined, isNation: (id: PlayerId) => boolean): MatchObjective | null {
  if (!goal || !isNation(goal.nationId)) return null;
  if (goal.kind === 'survive') return isTicks(goal.ticks) ? goal : null;
  if (goal.kind === 'hold') return isTicks(goal.ticks) && isTicks(goal.count) && Object.hasOwn(BASE_STRUCTURES, goal.structureId) ? goal : null;
  return goal.kind === 'destroy' ? goal : null;
}
