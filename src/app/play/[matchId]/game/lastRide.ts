/** What became of the ridden unit, for the player who has just lost it: what hit it, from where, and how the ride went. Pure TypeScript. */

import { SUBTILES_PER_TILE as S, entityCenter, sideHit, type Entity, type Simulation } from '@/engine';
import type { EntityId } from '@/shared/types';

/** Whoever fired this long (ticks) before the end may have done it: a rocket is as good as there when it is fired. */
const JUST_NOW = 3;

export interface LastRide {
  /** "Rocket Trooper, 7 tiles, into the rear. 6 were firing at you." */
  cause: string;
  /** "You lasted 1:24 and destroyed 3." */
  ride: string;
  /** The one that did it, only when the player's side saw it. */
  killerId: EntityId | null;
}

/** Follows one ride from tick to tick, because the unit is gone from the simulation when the question comes up. */
export class RideRecord {
  private x = 0;
  private y = 0;
  private heading = 0;
  private armoured = false;
  private kills = 0;
  private readonly from: { tick: number; kills: number };
  /** Enemies that fired at it a moment ago, and shells on their way to it: shooter and landing tick. */
  private firing = 0;
  private shells: { sourceId: EntityId; landTick: number }[] = [];

  constructor(private readonly sim: Simulation, readonly unitId: EntityId, private readonly sees: (e: Readonly<Entity>) => boolean) {
    this.from = { tick: sim.tick, kills: sim.getEntity(unitId)?.kills ?? 0 };
    this.afterStep();
  }

  /** After every tick in which the unit still stands. */
  afterStep(): void {
    const { sim, unitId } = this;
    const u = sim.getEntity(unitId);
    if (!u) return;
    this.x = u.x;
    this.y = u.y;
    this.heading = u.heading;
    this.kills = u.kills;
    this.armoured = u.category === 'vehicle';
    this.firing = this.shooters(sim.config.tickRateHz * 3).length;
    this.shells = sim.state.incoming.filter((s) => s.targetId === unitId).map(({ sourceId, landTick }) => ({ sourceId, landTick }));
  }

  private shooters(ticks: number): Entity[] {
    const { sim, unitId } = this;
    return sim.state.entities.filter((e) => e.lastFireTargetId === unitId && e.lastFireTick >= 0 && sim.tick - e.lastFireTick <= ticks && this.sees(e));
  }

  fell(): LastRide {
    const { sim } = this;
    const shell = this.shells.find((s) => s.landTick <= sim.tick && sim.tick - s.landTick <= JUST_NOW);
    const at = (e: Entity) => entityCenter(e);
    const away = (e: Entity) => Math.hypot(at(e).x - this.x, at(e).y - this.y) / S;
    const source = shell && sim.getEntity(shell.sourceId);
    const killer = (source && this.sees(source) ? source : null) ?? this.shooters(JUST_NOW).sort((a, b) => b.lastFireTick - a.lastFireTick || away(a) - away(b))[0] ?? null;
    const others = Math.max(this.firing, killer ? 1 : 0);
    const count = others > 1 ? ` ${others} were firing at you.` : '';
    const def = killer && (killer.kind === 'structure' ? sim.getStructureDef(killer) : sim.getUnitDef(killer));
    const side = killer && this.armoured && !shell ? def?.weapon?.topAttack ? ', from above' : { front: ', into the front', flank: ', into the side', rear: ', into the rear' }[sideHit(this.heading, this.x - at(killer).x, this.y - at(killer).y)] : '';
    const tiles = killer ? Math.max(1, Math.round(away(killer))) : 0;
    const cause = killer ? `${def?.name ?? 'Enemy'}, ${tiles} ${tiles === 1 ? 'tile' : 'tiles'}${side}.${count}` : `${shell ? 'A shell' : 'Hit'} from out of sight.${count}`;
    const seconds = Math.max(0, Math.round((sim.tick - this.from.tick) / sim.config.tickRateHz));
    const kills = this.kills - this.from.kills;
    return { cause, ride: `You lasted ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} and destroyed ${kills || 'nothing'}.`, killerId: killer?.id ?? null };
  }
}
